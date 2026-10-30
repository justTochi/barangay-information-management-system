<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    http_response_code(405);
    echo json_encode(["success" => false, "message" => "Invalid request method."]);
    exit;
}

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/access.php";
require_once __DIR__ . "/../services/emailNoti.php";

function appointmentNamePart(string $value): string
{
    return strtolower((string)preg_replace("/[^a-z0-9]/i", "", $value));
}

try {
    $superadmin = requireVerifiedSuperadminAccount($pdo);
    $residentId = filter_input(INPUT_POST, "resident_id", FILTER_VALIDATE_INT);
    $storedPosition = "Barangay Official";

    if (!$residentId || $residentId < 1) {
        sendSuperadminError(400, "Choose a valid resident.");
    }

    $residentStmt = $pdo->prepare(
        "SELECT resident_id, first_name, last_name, birth_date, email,
                COALESCE(YEAR(residing_since), YEAR(created_at)) AS appointment_year
         FROM tbl_residents
         WHERE resident_id = :resident_id
         LIMIT 1"
    );
    $residentStmt->execute(["resident_id" => $residentId]);
    $resident = $residentStmt->fetch(PDO::FETCH_ASSOC);

    if (!$resident) {
        sendSuperadminError(404, "Resident not found.");
    }

    if ((int)$resident["resident_id"] === $superadmin["resident_id"]) {
        sendSuperadminError(403, "You cannot appoint your own resident record.");
    }

    $nameBase = appointmentNamePart((string)$resident["first_name"]) . appointmentNamePart((string)$resident["last_name"]);
    if ($nameBase === "" || empty($resident["appointment_year"])) {
        sendSuperadminError(400, "This resident cannot receive generated official credentials.");
    }

    $birthDate = DateTimeImmutable::createFromFormat("!Y-m-d", (string)$resident["birth_date"]);
    if (!$birthDate) {
        sendSuperadminError(400, "This resident has an invalid birth date.");
    }

    $pdo->beginTransaction();
    try {
        $lockResidentStmt = $pdo->prepare("SELECT resident_id FROM tbl_residents WHERE resident_id = :resident_id FOR UPDATE");
        $lockResidentStmt->execute(["resident_id" => $residentId]);

        $latestAppointmentStmt = $pdo->prepare(
            "SELECT appointment_id, admin_user_id, status
             FROM tbl_admin_appointments
             WHERE resident_id = :resident_id
              ORDER BY appointment_id DESC
              LIMIT 1
              FOR UPDATE"
        );
        $latestAppointmentStmt->execute(["resident_id" => $residentId]);
        $latestAppointment = $latestAppointmentStmt->fetch(PDO::FETCH_ASSOC);
        if ($latestAppointment && in_array($latestAppointment["status"], ["awaiting_proof", "pending", "approved"], true)) {
            throw new RuntimeException("This resident already has an awaiting-proof, pending, or approved appointment.");
        }

        $reusableAppointment = $latestAppointment
            && in_array($latestAppointment["status"], ["rejected", "removed"], true)
            ? $latestAppointment
            : null;

        $year = (string)$resident["appointment_year"];
        $domain = "@bonifacio.official.ph";
        $loginEmail = $nameBase . $year . $domain;
        $emailNumber = 2;
        $emailStmt = $pdo->prepare("SELECT 1 FROM tbl_admin_appointments WHERE login_email = :login_email LIMIT 1");
        while (true) {
            $emailStmt->execute(["login_email" => $loginEmail]);
            if (!$emailStmt->fetchColumn()) {
                break;
            }
            $loginEmail = $nameBase . $year . "-" . $emailNumber . $domain;
            $emailNumber++;
        }

        $plainPassword = $nameBase . $birthDate->format("d-m-Y") . "bonifacio";
        $passwordHash = password_hash($plainPassword, PASSWORD_DEFAULT);

        if ($reusableAppointment) {
            $adminUserId = (int)$reusableAppointment["admin_user_id"];
            $reuseStmt = $pdo->prepare(
                "UPDATE tbl_users
                 SET password = :password,
                     account_status = 'pending',
                     must_change_password = 1,
                     password_attempt_window_started_at = NULL,
                     password_attempt_count = 0
                 WHERE user_id = :user_id
                   AND resident_id = :resident_id
                   AND role = 'admin'"
            );
            $reuseStmt->execute([
                "password" => $passwordHash,
                "user_id" => $adminUserId,
                "resident_id" => $residentId
            ]);
            if ($reuseStmt->rowCount() !== 1) {
                throw new RuntimeException("The prior admin account could not be reused.");
            }
        } else {
            $userStmt = $pdo->prepare(
                "INSERT INTO tbl_users (resident_id, password, role, account_status, must_change_password)
                 VALUES (:resident_id, :password, 'admin', 'pending', 1)"
            );
            $userStmt->execute(["resident_id" => $residentId, "password" => $passwordHash]);
            $adminUserId = (int)$pdo->lastInsertId();
        }

        $appointmentStmt = $pdo->prepare(
            "INSERT INTO tbl_admin_appointments
                (resident_id, admin_user_id, login_email, position, proof_path, proof_original_name, status, submitted_by)
             VALUES
                (:resident_id, :admin_user_id, :login_email, :position, NULL, NULL, 'awaiting_proof', :submitted_by)"
        );
        $appointmentStmt->execute([
            "resident_id" => $residentId,
            "admin_user_id" => $adminUserId,
            "login_email" => $loginEmail,
            "position" => $storedPosition,
            "submitted_by" => $superadmin["user_id"]
        ]);

        $activityStmt = $pdo->prepare(
            "INSERT INTO tbl_activity_log (user_id, action, target, remarks)
             VALUES (:user_id, 'appoint_submitted', :target, :remarks)"
        );
        $activityStmt->execute([
            "user_id" => $superadmin["user_id"],
            "target" => "Resident #" . $residentId,
            "remarks" => "Awaiting resident appointment proof"
        ]);

        $pdo->commit();
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }

    $emailSent = sendAppointmentProofRequestEmail((string)$resident["email"]);
    if (!$emailSent) {
        error_log("Appointment proof request email failed for resident #" . $residentId);
    }

    echo json_encode([
        "success" => true,
        "emailSent" => $emailSent,
        "message" => $emailSent
            ? "Appointment created. The resident was emailed to upload an appointment proof."
            : "Appointment created, but the resident email could not be sent."
    ]);
} catch (RuntimeException $exception) {
    error_log("Submit Appointment Error: " . $exception->getMessage());
    sendSuperadminError(400, $exception->getMessage());
} catch (Throwable $exception) {
    error_log("Submit Appointment Error: " . $exception->getMessage());
    sendSuperadminError(500, "Unable to submit the admin appointment.");
}
