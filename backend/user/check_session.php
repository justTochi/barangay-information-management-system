<?php

/**
 * Session Status Verification Endpoint
 * Returns current authentication state and user role.
 */

header("Content-Type: application/json");

session_start();

if (
    isset($_SESSION["official_pending_user_id"]) &&
    !isset($_SESSION["user_id"], $_SESSION["role"])
) {
    echo json_encode([
        "authenticated" => false,
        "password_change_required" => true
    ]);
    exit;
}

if (!isset($_SESSION["user_id"]) || !isset($_SESSION["role"])) {
    echo json_encode([
        "authenticated" => false,
        "message" => "No active session."
    ]);
    exit;
}

require_once dirname(__DIR__) . "/config/database.php";

$statusStmt = $pdo->prepare("SELECT role, account_status FROM tbl_users WHERE user_id = :user_id LIMIT 1");
$statusStmt->execute(["user_id" => (int) $_SESSION["user_id"]]);
$account = $statusStmt->fetch(PDO::FETCH_ASSOC);

if (!$account) {
    unset($_SESSION["user_id"], $_SESSION["username"], $_SESSION["email"], $_SESSION["role"]);
    http_response_code(401);
    echo json_encode([
        "authenticated" => false,
        "message" => "Your session is no longer valid. Please log in again."
    ]);
    exit;
}

if ($account["role"] !== $_SESSION["role"]) {
    unset($_SESSION["user_id"], $_SESSION["username"], $_SESSION["email"], $_SESSION["role"]);
    http_response_code(403);
    echo json_encode([
        "authenticated" => false,
        "message" => "Your session role is no longer valid. Please log in again."
    ]);
    exit;
}

if ($account["account_status"] !== "verified") {
    unset($_SESSION["user_id"], $_SESSION["username"], $_SESSION["email"], $_SESSION["role"]);
    echo json_encode([
        "authenticated" => false,
        "message" => "Your account is not verified. Please wait for administrator approval."
    ]);
    exit;
}

echo json_encode([
    "authenticated" => true,
    "user_id" => $_SESSION["user_id"],
    "username" => $_SESSION["username"] ?? "",
    "role" => $_SESSION["role"]
]);
exit;
