<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/../helpers/resident_access.php";

function appointmentProofUploadError(int $statusCode, string $message): never
{
    http_response_code($statusCode);
    echo json_encode(["success" => false, "message" => $message]);
    exit;
}

try {
    requireVerifiedResidentAccount($pdo);

    $residentStmt = $pdo->prepare(
        "SELECT resident_id
         FROM tbl_users
         WHERE user_id = :user_id
           AND role = 'resident'
         LIMIT 1"
    );
    $residentStmt->execute(["user_id" => (int)$_SESSION["user_id"]]);
    $residentId = (int)$residentStmt->fetchColumn();
    if ($residentId < 1) {
        appointmentProofUploadError(403, "Resident record not found.");
    }

    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        $statusStmt = $pdo->prepare(
            "SELECT appointment_id
             FROM tbl_admin_appointments
             WHERE resident_id = :resident_id
               AND status = 'awaiting_proof'
             ORDER BY appointment_id DESC
             LIMIT 1"
        );
        $statusStmt->execute(["resident_id" => $residentId]);
        echo json_encode(["success" => true, "appointment" => $statusStmt->fetch(PDO::FETCH_ASSOC) ?: null]);
        exit;
    }

    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        appointmentProofUploadError(405, "Invalid request method.");
    }

    $action = (string)($_POST["action"] ?? "upload");
    if ($action === "decline") {
        $pdo->beginTransaction();
        try {
            $appointmentStmt = $pdo->prepare(
                "SELECT a.appointment_id,
                        a.admin_user_id,
                        COALESCE(NULLIF(TRIM(CONCAT_WS(' ', r.first_name, r.middle_name, r.last_name, r.suffix)), ''), 'Resident unavailable') AS resident_name
                 FROM tbl_admin_appointments a
                 INNER JOIN tbl_residents r ON r.resident_id = a.resident_id
                 WHERE a.resident_id = :resident_id
                   AND a.status = 'awaiting_proof'
                 ORDER BY a.appointment_id DESC
                 LIMIT 1
                 FOR UPDATE"
            );
            $appointmentStmt->execute(["resident_id" => $residentId]);
            $appointment = $appointmentStmt->fetch(PDO::FETCH_ASSOC);
            if (!$appointment) {
                throw new RuntimeException("There is no appointment awaiting your response.");
            }

            $accountStmt = $pdo->prepare(
                "UPDATE tbl_users
                 SET account_status = 'disabled'
                 WHERE user_id = :admin_user_id
                   AND resident_id = :resident_id
                   AND role = 'admin'
                   AND account_status = 'pending'"
            );
            $accountStmt->execute([
                "admin_user_id" => (int)$appointment["admin_user_id"],
                "resident_id" => $residentId
            ]);
            if ($accountStmt->rowCount() !== 1) {
                throw new RuntimeException("The linked admin account cannot be declined.");
            }

            $updateStmt = $pdo->prepare(
                "UPDATE tbl_admin_appointments
                 SET status = 'rejected',
                     remarks = 'Declined by resident',
                     reviewed_at = NOW()
                 WHERE appointment_id = :appointment_id
                   AND resident_id = :resident_id
                   AND admin_user_id = :admin_user_id
                   AND status = 'awaiting_proof'"
            );
            $updateStmt->execute([
                "appointment_id" => (int)$appointment["appointment_id"],
                "resident_id" => $residentId,
                "admin_user_id" => (int)$appointment["admin_user_id"]
            ]);
            if ($updateStmt->rowCount() !== 1) {
                throw new RuntimeException("This appointment is no longer awaiting your response.");
            }

            $activityStmt = $pdo->prepare(
                "INSERT INTO tbl_activity_log (user_id, action, target, remarks)
                 VALUES (:user_id, 'appointment_declined', :target, 'Declined by resident')"
            );
            $activityStmt->execute([
                "user_id" => (int)$_SESSION["user_id"],
                "target" => (string)$appointment["resident_name"]
            ]);

            $pdo->commit();
        } catch (Throwable $exception) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $exception;
        }

        echo json_encode(["success" => true, "message" => "Appointment declined."]);
        exit;
    }

    if ($action !== "upload") {
        appointmentProofUploadError(400, "Invalid appointment action.");
    }

    $proof = $_FILES["proof"] ?? null;
    if (!is_array($proof)) {
        appointmentProofUploadError(400, "No appointment proof file was received.");
    }

    $uploadError = (int)($proof["error"] ?? UPLOAD_ERR_NO_FILE);
    if ($uploadError !== UPLOAD_ERR_OK) {
        $uploadErrorMessage = match ($uploadError) {
            UPLOAD_ERR_INI_SIZE => "The appointment proof exceeds the server upload limit.",
            UPLOAD_ERR_FORM_SIZE => "The appointment proof exceeds the allowed upload size.",
            UPLOAD_ERR_PARTIAL => "The appointment proof was only partially uploaded. Please try again.",
            UPLOAD_ERR_NO_FILE => "No appointment proof file was received.",
            UPLOAD_ERR_NO_TMP_DIR => "The server could not prepare the appointment proof upload.",
            UPLOAD_ERR_CANT_WRITE => "The server could not save the appointment proof. Please try again.",
            UPLOAD_ERR_EXTENSION => "The appointment proof upload was stopped by the server.",
            default => "The appointment proof upload failed (error code {$uploadError})."
        };
        appointmentProofUploadError(400, $uploadErrorMessage);
    }

    if ((int)$proof["size"] > 5 * 1024 * 1024) {
        appointmentProofUploadError(400, "The appointment proof must not exceed 5MB.");
    }

    $mimeType = (new finfo(FILEINFO_MIME_TYPE))->file($proof["tmp_name"]);
    $allowedTypes = ["image/jpeg" => "jpg", "image/png" => "png", "application/pdf" => "pdf"];
    if (!isset($allowedTypes[$mimeType])) {
        appointmentProofUploadError(400, "Only JPG, PNG, and PDF appointment proofs are allowed.");
    }

    $uploadDirectory = dirname(__DIR__) . "/uploads/appointments/";
    if (!is_dir($uploadDirectory) && !mkdir($uploadDirectory, 0755, true) && !is_dir($uploadDirectory)) {
        throw new RuntimeException("Unable to create the appointment upload directory.");
    }

    $proofFileName = bin2hex(random_bytes(16)) . "." . $allowedTypes[$mimeType];
    $proofPath = $uploadDirectory . $proofFileName;
    $originalName = mb_substr(basename((string)$proof["name"]), 0, 255);

    $pdo->beginTransaction();
    try {
        $appointmentStmt = $pdo->prepare(
            "SELECT appointment_id
             FROM tbl_admin_appointments
             WHERE resident_id = :resident_id
               AND status = 'awaiting_proof'
             ORDER BY appointment_id DESC
             LIMIT 1
             FOR UPDATE"
        );
        $appointmentStmt->execute(["resident_id" => $residentId]);
        $appointment = $appointmentStmt->fetch(PDO::FETCH_ASSOC);
        if (!$appointment) {
            throw new RuntimeException("There is no appointment awaiting your proof upload.");
        }

        if (!move_uploaded_file($proof["tmp_name"], $proofPath)) {
            throw new RuntimeException("Unable to save the appointment proof.");
        }

        $updateStmt = $pdo->prepare(
            "UPDATE tbl_admin_appointments
             SET proof_path = :proof_path,
                 proof_original_name = :proof_original_name,
                 status = 'pending'
             WHERE appointment_id = :appointment_id
               AND resident_id = :resident_id
               AND status = 'awaiting_proof'"
        );
        $updateStmt->execute([
            "proof_path" => $proofFileName,
            "proof_original_name" => $originalName,
            "appointment_id" => (int)$appointment["appointment_id"],
            "resident_id" => $residentId
        ]);
        if ($updateStmt->rowCount() !== 1) {
            throw new RuntimeException("This appointment is no longer awaiting proof.");
        }

        $activityStmt = $pdo->prepare(
            "INSERT INTO tbl_activity_log (user_id, action, target, remarks)
             VALUES (:user_id, 'proof_uploaded', :target, 'Appointment proof uploaded by resident')"
        );
        $activityStmt->execute([
            "user_id" => (int)$_SESSION["user_id"],
            "target" => "Appointment #" . (int)$appointment["appointment_id"]
        ]);

        $pdo->commit();
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        if (is_file($proofPath)) {
            unlink($proofPath);
        }
        throw $exception;
    }

    echo json_encode(["success" => true, "message" => "Appointment proof uploaded for review."]);
} catch (RuntimeException $exception) {
    error_log("Appointment Proof Upload Error: " . $exception->getMessage());
    appointmentProofUploadError(409, $exception->getMessage());
} catch (PDOException $exception) {
    error_log("Appointment Proof Upload Error: " . $exception->getMessage());
    appointmentProofUploadError(500, "Unable to upload the appointment proof.");
} catch (Throwable $exception) {
    error_log("Appointment Proof Upload Error: " . $exception->getMessage());
    appointmentProofUploadError(500, "Unable to upload the appointment proof.");
}
