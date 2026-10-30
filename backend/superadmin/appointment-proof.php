<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

if ($_SERVER["REQUEST_METHOD"] !== "GET") {
    http_response_code(405);
    exit;
}

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/access.php";
require_once __DIR__ . "/../data/documents/config/document-fields.php";

try {
    requireVerifiedSuperadminAccount($pdo);
    $appointmentId = filter_input(INPUT_GET, "appointment_id", FILTER_VALIDATE_INT);
    if (!$appointmentId || $appointmentId < 1) {
        sendSuperadminError(400, "A valid appointment ID is required.");
    }

    $documentType = (string)($_GET["document"] ?? "proof");
    if (!in_array($documentType, ["proof", "id"], true)) {
        sendSuperadminError(400, "Invalid appointment document type.");
    }

    $documentStmt = $pdo->prepare(
        "SELECT a.proof_path, r.id_file_path
         FROM tbl_admin_appointments a
         INNER JOIN tbl_residents r ON r.resident_id = a.resident_id
         WHERE a.appointment_id = :appointment_id
         LIMIT 1"
    );
    $documentStmt->execute(["appointment_id" => $appointmentId]);
    $appointment = $documentStmt->fetch(PDO::FETCH_ASSOC);
    if (!$appointment) {
        sendSuperadminError(404, "Appointment not found.");
    }

    if ($documentType === "proof") {
        $proofFileName = (string)$appointment["proof_path"];
        if ($proofFileName === "") {
            sendSuperadminError(404, "No appointment proof has been uploaded yet.");
        }
        if (!preg_match("/^[a-f0-9]{32}\.(jpg|png|pdf)$/", $proofFileName)) {
            sendSuperadminError(404, "Appointment proof not found.");
        }
        $documentPath = dirname(__DIR__) . "/uploads/appointments/" . $proofFileName;
        $allowedMimeTypes = ["image/jpeg", "image/png", "application/pdf"];
    } else {
        $relativePath = (string)$appointment["id_file_path"];
        if ($relativePath === "") {
            sendSuperadminError(404, "No valid ID on file.");
        }
        $backendRoot = realpath(dirname(__DIR__));
        $uploadRoot = realpath(dirname(__DIR__) . DIRECTORY_SEPARATOR . "uploads");
        $documentPath = $backendRoot
            ? realpath($backendRoot . DIRECTORY_SEPARATOR . ltrim($relativePath, "\\/"))
            : false;
        if (!$documentPath || !$uploadRoot || strncmp($documentPath, $uploadRoot . DIRECTORY_SEPARATOR, strlen($uploadRoot . DIRECTORY_SEPARATOR)) !== 0) {
            sendSuperadminError(404, "No valid ID on file.");
        }
        $allowedMimeTypes = ["image/jpeg", "image/png", "image/webp"];
    }

    if (!is_file($documentPath)) {
        sendSuperadminError(404, $documentType === "id" ? "No valid ID on file." : "Appointment proof not found.");
    }

    $mimeType = (new finfo(FILEINFO_MIME_TYPE))->file($documentPath);
    if (!in_array($mimeType, $allowedMimeTypes, true)) {
        sendSuperadminError(415, $documentType === "id" ? "Valid ID has an unsupported file type." : "Appointment proof has an unsupported file type.");
    }

    $previewMode = (string)($_GET["preview"] ?? "");
    if ($previewMode === "png" && $mimeType === "application/pdf") {
        $page = max(1, (int)($_GET["page"] ?? 1));
        if (!is_file(BIMS_GHOSTSCRIPT_PATH)) {
            sendSuperadminError(500, "Document preview service is unavailable because Ghostscript is not configured.");
        }
        $temporaryBase = tempnam(sys_get_temp_dir(), "bims-appointment-preview-");
        if ($temporaryBase === false) {
            sendSuperadminError(500, "Unable to prepare the document preview.");
        }
        $pngPath = $temporaryBase . ".png";
        @unlink($temporaryBase);
        try {
            $command = escapeshellarg(BIMS_GHOSTSCRIPT_PATH)
                . " -dSAFER -dBATCH -dNOPAUSE -sDEVICE=png16m -r150"
                . " -dFirstPage=" . $page . " -dLastPage=" . $page
                . " -sOutputFile=" . escapeshellarg($pngPath)
                . " " . escapeshellarg($documentPath)
                . " 2>&1";
            $output = [];
            $exitCode = 0;
            exec($command, $output, $exitCode);
            if ($exitCode !== 0 || !is_file($pngPath)) {
                throw new RuntimeException("Ghostscript preview conversion failed.");
            }
            $pngContent = file_get_contents($pngPath);
            if ($pngContent === false) {
                throw new RuntimeException("Unable to read generated PNG.");
            }
            header("Content-Type: image/png");
            header("Content-Length: " . strlen($pngContent));
            header("Cache-Control: private, no-store");
            header("X-Content-Type-Options: nosniff");
            echo $pngContent;
            exit;
        } catch (Throwable $exception) {
            error_log("Appointment proof preview error: " . $exception->getMessage());
            sendSuperadminError(500, "Unable to generate the document preview.");
        } finally {
            if (is_file($pngPath)) {
                unlink($pngPath);
            }
        }
    }

    header("Content-Type: " . $mimeType);
    header("Content-Length: " . filesize($documentPath));
    header("X-Content-Type-Options: nosniff");
    header("Cache-Control: private, no-store");
    readfile($documentPath);
} catch (PDOException $exception) {
    error_log("Appointment Proof Error: " . $exception->getMessage());
    sendSuperadminError(500, "Unable to load the appointment proof.");
}
