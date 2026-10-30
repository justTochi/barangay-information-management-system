<?php

/**
 * Stops resident-only API requests unless the current account is verified.
 * The session remains a convenience for identity; the database is authoritative.
 */
function requireVerifiedResidentAccount(PDO $pdo): void
{
    if (!isset($_SESSION["user_id"], $_SESSION["role"])) {
        http_response_code(401);
        echo json_encode(["success" => false, "message" => "Please log in first."]);
        exit;
    }

    if ($_SESSION["role"] !== "resident") {
        http_response_code(403);
        echo json_encode(["success" => false, "message" => "Access restricted to residents."]);
        exit;
    }

    $statusStmt = $pdo->prepare("SELECT role, account_status FROM tbl_users WHERE user_id = :user_id LIMIT 1");
    $statusStmt->execute(["user_id" => (int) $_SESSION["user_id"]]);
    $account = $statusStmt->fetch(PDO::FETCH_ASSOC);

    if (!$account) {
        unset($_SESSION["user_id"], $_SESSION["username"], $_SESSION["email"], $_SESSION["role"]);
        http_response_code(401);
        echo json_encode(["success" => false, "message" => "Your session is no longer valid. Please log in again."]);
        exit;
    }

    if ($account["role"] !== "resident") {
        unset($_SESSION["user_id"], $_SESSION["username"], $_SESSION["email"], $_SESSION["role"]);
        http_response_code(403);
        echo json_encode(["success" => false, "message" => "Your session role is no longer valid. Please log in again."]);
        exit;
    }

    if ($account["account_status"] !== "verified") {
        unset($_SESSION["user_id"], $_SESSION["username"], $_SESSION["email"], $_SESSION["role"]);
        http_response_code(403);
        echo json_encode([
            "success" => false,
            "code" => "account_not_verified",
            "message" => "Your account is not verified. Please wait for administrator approval."
        ]);
        exit;
    }
}

/**
 * Stops administrator-only JSON API requests unless the database role and
 * verified status match the current session.
 */
function requireVerifiedAdminAccount(PDO $pdo): void
{
    if (!isset($_SESSION["user_id"], $_SESSION["role"])) {
        http_response_code(401);
        echo json_encode(["success" => false, "message" => "Please log in first."]);
        exit;
    }

    if (!in_array($_SESSION["role"], ["admin", "superadmin"], true)) {
        http_response_code(403);
        echo json_encode(["success" => false, "message" => "Administrator access required."]);
        exit;
    }

    $accountStmt = $pdo->prepare("SELECT role, account_status FROM tbl_users WHERE user_id = :user_id LIMIT 1");
    $accountStmt->execute(["user_id" => (int) $_SESSION["user_id"]]);
    $account = $accountStmt->fetch(PDO::FETCH_ASSOC);

    if (!$account) {
        unset($_SESSION["user_id"], $_SESSION["username"], $_SESSION["email"], $_SESSION["role"]);
        http_response_code(401);
        echo json_encode(["success" => false, "message" => "Your session is no longer valid. Please log in again."]);
        exit;
    }

    if ($account["role"] !== $_SESSION["role"]) {
        unset($_SESSION["user_id"], $_SESSION["username"], $_SESSION["email"], $_SESSION["role"]);
        http_response_code(403);
        echo json_encode(["success" => false, "message" => "Your session role is no longer valid. Please log in again."]);
        exit;
    }

    if ($account["account_status"] !== "verified") {
        unset($_SESSION["user_id"], $_SESSION["username"], $_SESSION["email"], $_SESSION["role"]);
        http_response_code(403);
        echo json_encode(["success" => false, "message" => "Your account is not verified. Please log in again."]);
        exit;
    }
}
