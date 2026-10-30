<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/access.php";
require_once __DIR__ . "/../services/emailNoti.php";

try {
    $superadmin = requireVerifiedSuperadminAccount($pdo);

    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        $appointmentsStmt = $pdo->prepare(
            "SELECT a.appointment_id,
                    COALESCE(NULLIF(TRIM(CONCAT_WS(' ', r.first_name, r.middle_name, r.last_name, r.suffix)), ''), 'Resident unavailable') AS resident_name,
                    a.created_at
             FROM tbl_admin_appointments a
             INNER JOIN tbl_residents r ON r.resident_id = a.resident_id
             WHERE a.status = 'awaiting_proof'
             ORDER BY a.created_at DESC, a.appointment_id DESC"
        );
        $appointmentsStmt->execute();
        echo json_encode(["success" => true, "appointments" => $appointmentsStmt->fetchAll(PDO::FETCH_ASSOC)]);
        exit;
    }

    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendSuperadminError(405, "Invalid request method.");
    }

    $appointmentId = filter_input(INPUT_POST, "appointment_id", FILTER_VALIDATE_INT);
    $remarks = trim((string)($_POST["remarks"] ?? ""));
    if (!$appointmentId || $appointmentId < 1 || $remarks === "" || mb_strlen($remarks) > 500) {
        sendSuperadminError(400, "Provide a valid appointment and cancellation remarks of up to 500 characters.");
    }

    $residentId = 0;
    try {
        $pdo->beginTransaction();

        $appointmentStmt = $pdo->prepare(
            "SELECT appointment_id, resident_id, admin_user_id, status
             FROM tbl_admin_appointments
             WHERE appointment_id = :appointment_id
             LIMIT 1
             FOR UPDATE"
        );
        $appointmentStmt->execute(["appointment_id" => $appointmentId]);
        $appointment = $appointmentStmt->fetch(PDO::FETCH_ASSOC);
        if (!$appointment || $appointment["status"] !== "awaiting_proof") {
            throw new RuntimeException("This appointment is no longer awaiting proof.");
        }

        $residentId = (int)$appointment["resident_id"];
        $adminUserId = (int)$appointment["admin_user_id"];

        $accountStmt = $pdo->prepare(
            "UPDATE tbl_users
             SET account_status = 'disabled'
             WHERE user_id = :admin_user_id
               AND resident_id = :resident_id
               AND role = 'admin'
               AND account_status = 'pending'"
        );
        $accountStmt->execute([
            "admin_user_id" => $adminUserId,
            "resident_id" => $residentId
        ]);
        if ($accountStmt->rowCount() !== 1) {
            throw new RuntimeException("The linked admin account cannot be cancelled.");
        }

        $updateStmt = $pdo->prepare(
            "UPDATE tbl_admin_appointments
             SET status = 'rejected',
                 remarks = :remarks,
                 reviewed_by = :reviewed_by,
                 reviewed_at = NOW()
             WHERE appointment_id = :appointment_id
               AND resident_id = :resident_id
               AND admin_user_id = :admin_user_id
               AND status = 'awaiting_proof'"
        );
        $updateStmt->execute([
            "remarks" => $remarks,
            "reviewed_by" => $superadmin["user_id"],
            "appointment_id" => (int)$appointment["appointment_id"],
            "resident_id" => $residentId,
            "admin_user_id" => $adminUserId
        ]);
        if ($updateStmt->rowCount() !== 1) {
            throw new RuntimeException("This appointment is no longer awaiting proof.");
        }

        $activityStmt = $pdo->prepare(
            "INSERT INTO tbl_activity_log (user_id, action, target, remarks)
             VALUES (:user_id, 'appointment_cancelled', :target, :remarks)"
        );
        $activityStmt->execute([
            "user_id" => $superadmin["user_id"],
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
    try {
        $emailStmt = $pdo->prepare("SELECT email FROM tbl_residents WHERE resident_id = :resident_id LIMIT 1");
        $emailStmt->execute(["resident_id" => $residentId]);
        $email = (string)$emailStmt->fetchColumn();
        if ($email !== "") {
            $emailSent = sendAppointmentCancellationEmail($email);
        }
    } catch (Throwable $exception) {
        error_log("Appointment cancellation email failed for resident #" . $residentId);
    }

    echo json_encode([
        "success" => true,
        "emailSent" => $emailSent,
        "message" => $emailSent
            ? "Appointment cancelled. The resident was notified."
            : "Appointment cancelled, but the resident notification could not be sent."
    ]);
} catch (PDOException $exception) {
    error_log("Cancel Appointment Error: " . $exception->getMessage());
    sendSuperadminError(500, "Unable to cancel the appointment.");
} catch (Throwable $exception) {
    error_log("Cancel Appointment Error: " . $exception->getMessage());
    sendSuperadminError(500, "Unable to cancel the appointment.");
}
