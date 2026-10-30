<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

require_once dirname(__DIR__) . "/config/database.php";

function sendOfficialsPasswordError(int $statusCode, string $message): never
{
    http_response_code($statusCode);
    echo json_encode([
        "success" => false,
        "message" => $message
    ]);
    exit;
}

if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    sendOfficialsPasswordError(405, "Invalid request method.");
}

$pendingUserId = (int)($_SESSION["official_pending_user_id"] ?? 0);
if ($pendingUserId <= 0 || isset($_SESSION["user_id"], $_SESSION["role"])) {
    sendOfficialsPasswordError(401, "Please log in through the officials page.");
}

$newPassword = (string)($_POST["new_password"] ?? "");
$confirmPassword = (string)($_POST["confirm_password"] ?? "");
$passwordPattern = "/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,20}$/";

if (!preg_match($passwordPattern, $newPassword)) {
    sendOfficialsPasswordError(400, "Password must be 8-20 characters and include an uppercase letter, lowercase letter, number, and special character.");
}

if ($newPassword !== $confirmPassword) {
    sendOfficialsPasswordError(400, "Passwords do not match.");
}

try {
    $pdo->beginTransaction();

    $userStmt = $pdo->prepare(
        "SELECT u.user_id, u.role, u.account_status, u.must_change_password,
                r.first_name, r.last_name, r.email
         FROM tbl_users u
         INNER JOIN tbl_residents r ON r.resident_id = u.resident_id
         WHERE u.user_id = :user_id
           AND u.role IN ('admin', 'superadmin')
         LIMIT 1
         FOR UPDATE"
    );
    $userStmt->execute(["user_id" => $pendingUserId]);
    $user = $userStmt->fetch(PDO::FETCH_ASSOC);

    if (!$user || $user["account_status"] !== "verified" || (int)$user["must_change_password"] !== 1) {
        $pdo->rollBack();
        unset($_SESSION["official_pending_user_id"]);
        sendOfficialsPasswordError(403, "This password-change session is no longer valid. Please log in again.");
    }

    $updatePassword = $pdo->prepare(
        "UPDATE tbl_users
         SET password = :password,
             must_change_password = 0,
             password_attempt_window_started_at = NULL,
             password_attempt_count = 0
         WHERE user_id = :user_id"
    );
    $updatePassword->execute([
        "password" => password_hash($newPassword, PASSWORD_DEFAULT),
        "user_id" => $pendingUserId
    ]);
    $pdo->commit();

    session_regenerate_id(true);
    $_SESSION = [];

    $displayName = trim((string)$user["first_name"] . " " . (string)$user["last_name"]);
    $_SESSION["user_id"] = (int)$user["user_id"];
    $_SESSION["username"] = $displayName !== "" ? $displayName : "Official";
    $_SESSION["email"] = (string)$user["email"];
    $_SESSION["role"] = (string)$user["role"];

    $redirect = $user["role"] === "superadmin"
        ? "../../frontend/s-admin/s-admin-dashboard.html"
        : "../../frontend/admin/admin-dashboard.html";

    echo json_encode([
        "success" => true,
        "message" => "Password changed successfully.",
        "redirect" => $redirect
    ]);
} catch (Throwable $exception) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    error_log("Officials password change error: " . $exception->getMessage());
    sendOfficialsPasswordError(500, "Unable to change the password. Please try again.");
}
