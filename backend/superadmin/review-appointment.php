<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/access.php";
require_once __DIR__ . "/../services/emailNoti.php";

function appointmentCredentialNamePart(string $value): string
{
    return strtolower((string)preg_replace("/[^a-z0-9]/i", "", $value));
}

try {
    $superadmin = requireVerifiedSuperadminAccount($pdo);

    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        $page = max(1, (int)($_GET["page"] ?? 1));
        $perPage = min(50, max(5, (int)($_GET["per_page"] ?? 10)));
        $statusFilter = (string)($_GET["status"] ?? "all");
        if (!in_array($statusFilter, ["all", "awaiting_proof", "pending"], true)) {
            sendSuperadminError(400, "Invalid appointment status filter.");
        }

        $whereClause = $statusFilter === "all"
            ? "a.status IN ('awaiting_proof', 'pending')"
            : "a.status = :status";

        $countStmt = $pdo->prepare("SELECT COUNT(*) FROM tbl_admin_appointments a WHERE " . $whereClause);
        if ($statusFilter !== "all") {
            $countStmt->bindValue(":status", $statusFilter, PDO::PARAM_STR);
        }
        $countStmt->execute();
        $total = (int)$countStmt->fetchColumn();
        $totalPages = max(1, (int)ceil($total / $perPage));
        $page = min($page, $totalPages);
        $offset = ($page - 1) * $perPage;

        $appointmentsStmt = $pdo->prepare(
            "SELECT a.appointment_id,
                    COALESCE(NULLIF(TRIM(CONCAT_WS(' ', r.first_name, r.middle_name, r.last_name, r.suffix)), ''), 'Resident unavailable') AS resident_name,
                    a.created_at,
                    a.status
             FROM tbl_admin_appointments a
             INNER JOIN tbl_residents r ON r.resident_id = a.resident_id
             WHERE " . $whereClause . "
             ORDER BY a.created_at ASC, a.appointment_id ASC
             LIMIT :limit OFFSET :offset"
        );
        if ($statusFilter !== "all") {
            $appointmentsStmt->bindValue(":status", $statusFilter, PDO::PARAM_STR);
        }
        $appointmentsStmt->bindValue(":limit", $perPage, PDO::PARAM_INT);
        $appointmentsStmt->bindValue(":offset", $offset, PDO::PARAM_INT);
        $appointmentsStmt->execute();

        echo json_encode([
            "success" => true,
            "appointments" => $appointmentsStmt->fetchAll(PDO::FETCH_ASSOC),
            "total" => $total,
            "page" => $page,
            "per_page" => $perPage,
            "total_pages" => $totalPages
        ]);
        exit;
    }

    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendSuperadminError(405, "Invalid request method.");
    }

    $appointmentId = filter_input(INPUT_POST, "appointment_id", FILTER_VALIDATE_INT);
    $action = (string)($_POST["action"] ?? "");
    $remarks = trim((string)($_POST["remarks"] ?? ""));
    if (!$appointmentId || $appointmentId < 1 || !in_array($action, ["accept", "reject"], true) || $remarks === "" || mb_strlen($remarks) > 500) {
        sendSuperadminError(400, "Provide a valid appointment, decision, and remarks of up to 500 characters.");
    }

    $appointment = null;
    try {
        $pdo->beginTransaction();
        $appointmentStmt = $pdo->prepare(
            "SELECT a.appointment_id, a.resident_id, a.admin_user_id, a.login_email, a.status,
                    r.first_name, r.last_name, r.birth_date, r.email,
                    u.role, u.account_status, u.must_change_password
             FROM tbl_admin_appointments a
             INNER JOIN tbl_residents r ON r.resident_id = a.resident_id
             INNER JOIN tbl_users u ON u.user_id = a.admin_user_id
             WHERE a.appointment_id = :appointment_id
             LIMIT 1
             FOR UPDATE"
        );
        $appointmentStmt->execute(["appointment_id" => $appointmentId]);
        $appointment = $appointmentStmt->fetch(PDO::FETCH_ASSOC);
        if (!$appointment || $appointment["status"] !== "pending") {
            throw new RuntimeException("This appointment is no longer pending review.");
        }
        if ((int)$appointment["resident_id"] === $superadmin["resident_id"]) {
            $pdo->rollBack();
            sendSuperadminError(403, "You cannot review an appointment for your own resident record.");
        }
        if ($appointment["role"] !== "admin" || $appointment["account_status"] !== "pending") {
            throw new RuntimeException("The linked admin account is not awaiting review.");
        }

        $appointmentStatus = $action === "accept" ? "approved" : "rejected";
        $accountStatus = $action === "accept" ? "verified" : "disabled";
        $updateAppointmentStmt = $pdo->prepare(
            "UPDATE tbl_admin_appointments
             SET status = :status,
                 remarks = :remarks,
                 reviewed_by = :reviewed_by,
                 reviewed_at = NOW()
             WHERE appointment_id = :appointment_id
               AND resident_id = :resident_id
               AND admin_user_id = :admin_user_id
               AND status = 'pending'"
        );
        $updateAppointmentStmt->execute([
            "status" => $appointmentStatus,
            "remarks" => $remarks,
            "reviewed_by" => $superadmin["user_id"],
            "appointment_id" => (int)$appointment["appointment_id"],
            "resident_id" => (int)$appointment["resident_id"],
            "admin_user_id" => (int)$appointment["admin_user_id"]
        ]);
        if ($updateAppointmentStmt->rowCount() !== 1) {
            throw new RuntimeException("This appointment is no longer pending review.");
        }

        $updateAccountStmt = $pdo->prepare(
            "UPDATE tbl_users
             SET account_status = :account_status
             WHERE user_id = :admin_user_id
               AND resident_id = :resident_id
               AND role = 'admin'
               AND account_status = 'pending'"
        );
        $updateAccountStmt->execute([
            "account_status" => $accountStatus,
            "admin_user_id" => (int)$appointment["admin_user_id"],
            "resident_id" => (int)$appointment["resident_id"]
        ]);
        if ($updateAccountStmt->rowCount() !== 1) {
            throw new RuntimeException("The linked admin account is no longer awaiting review.");
        }

        $activityStmt = $pdo->prepare(
            "INSERT INTO tbl_activity_log (user_id, action, target, remarks)
             VALUES (:user_id, :action, :target, :remarks)"
        );
        $activityStmt->execute([
            "user_id" => $superadmin["user_id"],
            "action" => $action === "accept" ? "appointment_accepted" : "appointment_rejected",
            "target" => "Appointment #" . (int)$appointment["appointment_id"],
            "remarks" => $remarks
        ]);
        $pdo->commit();
    } catch (RuntimeException $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendSuperadminError(409, $exception->getMessage());
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }

    $emailSent = false;
    $emailMessage = $action === "accept"
        ? "Appointment approved."
        : "Appointment rejected.";
    try {
        if ($action === "accept") {
            if ((int)$appointment["must_change_password"] !== 1) {
                error_log("Appointment approval email withheld for appointment #" . (int)$appointment["appointment_id"] . ": password change is not required.");
                $emailMessage .= " The decision was saved, but credentials were not emailed because the account is not set to require a password change.";
            } else {
                $temporaryPassword = appointmentCredentialNamePart((string)$appointment["first_name"])
                    . appointmentCredentialNamePart((string)$appointment["last_name"])
                    . (new DateTimeImmutable((string)$appointment["birth_date"]))->format("d-m-Y")
                    . "bonifacio";
                $emailSent = sendAppointmentApprovalEmail(
                    (string)$appointment["email"],
                    (string)$appointment["login_email"],
                    $temporaryPassword
                );
                if (!$emailSent) {
                    error_log("Appointment approval email failed for appointment #" . (int)$appointment["appointment_id"]);
                    $emailMessage .= " The decision was saved, but the resident email could not be sent.";
                }
            }
        } else {
            $emailSent = sendAppointmentRejectionEmail((string)$appointment["email"], $remarks);
            if (!$emailSent) {
                error_log("Appointment rejection email failed for appointment #" . (int)$appointment["appointment_id"]);
                $emailMessage .= " The decision was saved, but the resident email could not be sent.";
            }
        }
    } catch (Throwable $exception) {
        error_log("Appointment review email failed for appointment #" . (int)$appointment["appointment_id"] . ": " . $exception->getMessage());
        $emailMessage .= " The decision was saved, but the resident email could not be sent.";
    }

    echo json_encode([
        "success" => true,
        "emailSent" => $emailSent,
        "message" => $emailMessage
    ]);
} catch (PDOException $exception) {
    error_log("Review Appointment Error: " . $exception->getMessage());
    sendSuperadminError(500, "Unable to review the appointment.");
} catch (Throwable $exception) {
    error_log("Review Appointment Error: " . $exception->getMessage());
    sendSuperadminError(500, "Unable to review the appointment.");
}
