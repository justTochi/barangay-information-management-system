<?php

function sendSuperadminError(int $statusCode, string $message): never
{
    http_response_code($statusCode);
    echo json_encode(["success" => false, "message" => $message]);
    exit;
}

/**
 * Returns the verified superadmin account tied to the current session.
 * @return array{user_id: int, resident_id: int}
 */
function requireVerifiedSuperadminAccount(PDO $pdo): array
{
    if (!isset($_SESSION["user_id"], $_SESSION["role"])) {
        sendSuperadminError(401, "Please log in to access this page.");
    }

    if ($_SESSION["role"] !== "superadmin") {
        sendSuperadminError(403, "Superadmin access required.");
    }

    $accountStmt = $pdo->prepare(
        "SELECT user_id, resident_id, role, account_status
         FROM tbl_users
         WHERE user_id = :user_id
         LIMIT 1"
    );
    $accountStmt->execute(["user_id" => (int)$_SESSION["user_id"]]);
    $account = $accountStmt->fetch(PDO::FETCH_ASSOC);

    if (!$account) {
        unset($_SESSION["user_id"], $_SESSION["username"], $_SESSION["email"], $_SESSION["role"]);
        sendSuperadminError(401, "Your session is no longer valid. Please log in again.");
    }

    if ($account["role"] !== "superadmin" || $account["account_status"] !== "verified") {
        unset($_SESSION["user_id"], $_SESSION["username"], $_SESSION["email"], $_SESSION["role"]);
        sendSuperadminError(403, "Your session is no longer authorized. Please log in again.");
    }

    return [
        "user_id" => (int)$account["user_id"],
        "resident_id" => (int)$account["resident_id"]
    ];
}
