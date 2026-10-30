<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

if ($_SERVER["REQUEST_METHOD"] !== "GET") {
    http_response_code(405);
    exit;
}

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/access.php";

try {
    requireVerifiedSuperadminAccount($pdo);
    $residentId = filter_input(INPUT_GET, "resident_id", FILTER_VALIDATE_INT);
    $documentType = (string)($_GET["document"] ?? "");
    $columns = ["id" => "id_file_path", "proof" => "proof_file_path"];
    if (!$residentId || $residentId < 1 || !isset($columns[$documentType])) {
        sendSuperadminError(400, "Invalid resident document request.");
    }

    $column = $columns[$documentType];
    $document = $pdo->prepare("SELECT $column FROM tbl_residents WHERE resident_id = :resident_id LIMIT 1");
    $document->execute(["resident_id" => $residentId]);
    $relativePath = (string)$document->fetchColumn();
    $missingMessage = $documentType === "id" ? "No valid ID on file." : "No proof of residency on file.";
    if ($relativePath === "") {
        sendSuperadminError(404, $missingMessage);
    }

    // Older approved records may retain the equivalent backend/uploads prefix.
    // Normalize only that known legacy form before the existing upload-root check.
    $relativePath = str_replace("\\", "/", ltrim($relativePath, "\\/"));
    $relativePath = preg_replace('#^backend/uploads/#i', 'uploads/', $relativePath) ?? $relativePath;
    $backendRoot = realpath(dirname(__DIR__));
    $uploadRoot = realpath(dirname(__DIR__) . DIRECTORY_SEPARATOR . "uploads");
    $documentPath = $backendRoot
        ? realpath($backendRoot . DIRECTORY_SEPARATOR . ltrim($relativePath, "\\/"))
        : false;
    if (!$documentPath || !$uploadRoot || !is_file($documentPath) || strncmp($documentPath, $uploadRoot . DIRECTORY_SEPARATOR, strlen($uploadRoot . DIRECTORY_SEPARATOR)) !== 0) {
        sendSuperadminError(404, $missingMessage);
    }

    $mimeType = (new finfo(FILEINFO_MIME_TYPE))->file($documentPath);
    if (!in_array($mimeType, ["image/jpeg", "image/png", "image/webp"], true)) {
        sendSuperadminError(415, "Resident document has an unsupported file type.");
    }

    header("Content-Type: " . $mimeType);
    header("Content-Length: " . filesize($documentPath));
    header("Cache-Control: private, no-store");
    header("X-Content-Type-Options: nosniff");
    readfile($documentPath);
} catch (PDOException $exception) {
    error_log("Superadmin resident document error: " . $exception->getMessage());
    sendSuperadminError(500, "Unable to load the resident document.");
} catch (Throwable $exception) {
    error_log("Superadmin resident document error: " . $exception->getMessage());
    sendSuperadminError(500, "Unable to load the resident document.");
}
