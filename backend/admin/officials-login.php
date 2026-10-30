<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

require_once dirname(__DIR__) . "/config/database.php";

function sendOfficialsLoginFailure(): never
{
    http_response_code(401);
    echo json_encode([
        "success" => false,
        "message" => "Invalid email or password."
    ]);
    exit;
}

function clearCurrentSession(): void
{
    $_SESSION = [];
}

if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    http_response_code(405);
    echo json_encode([
        "success" => false,
        "message" => "Invalid request method."
    ]);
    exit;
}

$loginEmail = trim((string)($_POST["login_email"] ?? ""));
$password = (string)($_POST["password"] ?? "");

if ($loginEmail === "" || $password === "") {
    sendOfficialsLoginFailure();
}

try {
    $pdo->beginTransaction();

    $userStmt = $pdo->prepare(
        "SELECT u.user_id, u.resident_id, u.password, u.role, u.account_status,
                u.must_change_password, u.password_attempt_window_started_at,
                u.password_attempt_count, r.first_name, r.last_name, r.email,
                CASE
                    WHEN u.password_attempt_window_started_at IS NULL
                      OR TIMESTAMPDIFF(SECOND, u.password_attempt_window_started_at, NOW()) >= 900
                    THEN 0
                    ELSE GREATEST(0, 900 - TIMESTAMPDIFF(SECOND, u.password_attempt_window_started_at, NOW()))
                END AS attempts_seconds_remaining
         FROM tbl_admin_appointments a
         INNER JOIN tbl_users u ON u.user_id = a.admin_user_id
         INNER JOIN tbl_residents r ON r.resident_id = u.resident_id
         WHERE LOWER(a.login_email) = LOWER(:login_email)
           AND a.status = 'approved'
           AND u.role IN ('admin', 'superadmin')
         ORDER BY a.appointment_id DESC
         LIMIT 1
         FOR UPDATE"
    );
    $userStmt->execute(["login_email" => $loginEmail]);
    $user = $userStmt->fetch(PDO::FETCH_ASSOC);

    if (!$user) {
        $pdo->rollBack();
        sendOfficialsLoginFailure();
    }

    if ((int)$user["attempts_seconds_remaining"] === 0 && (int)$user["password_attempt_count"] > 0) {
        $resetAttempts = $pdo->prepare(
            "UPDATE tbl_users
             SET password_attempt_window_started_at = NULL,
                 password_attempt_count = 0
             WHERE user_id = :user_id"
        );
        $resetAttempts->execute(["user_id" => (int)$user["user_id"]]);
        $user["password_attempt_count"] = 0;
    }

    if ((int)$user["password_attempt_count"] >= 5 && (int)$user["attempts_seconds_remaining"] > 0) {
        $pdo->rollBack();
        sendOfficialsLoginFailure();
    }

    if ($user["account_status"] !== "verified" || !password_verify($password, $user["password"])) {
        if ($user["account_status"] === "verified") {
            $recordFailure = $pdo->prepare(
                "UPDATE tbl_users
                 SET password_attempt_window_started_at = COALESCE(password_attempt_window_started_at, NOW()),
                     password_attempt_count = password_attempt_count + 1
                 WHERE user_id = :user_id"
            );
            $recordFailure->execute(["user_id" => (int)$user["user_id"]]);
        }

        $pdo->commit();
        sendOfficialsLoginFailure();
    }

    $clearAttempts = $pdo->prepare(
        "UPDATE tbl_users
         SET password_attempt_window_started_at = NULL,
             password_attempt_count = 0
         WHERE user_id = :user_id"
    );
    $clearAttempts->execute(["user_id" => (int)$user["user_id"]]);
    $pdo->commit();

    session_regenerate_id(true);
    clearCurrentSession();

    if ((int)$user["must_change_password"] === 1) {
        $_SESSION["official_pending_user_id"] = (int)$user["user_id"];
        echo json_encode([
            "success" => true,
            "redirect" => "../../frontend/officials/change-password.html"
        ]);
        exit;
    }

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
        "redirect" => $redirect
    ]);
} catch (Throwable $exception) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    error_log("Officials login error: " . $exception->getMessage());
    http_response_code(500);
    echo json_encode([
        "success" => false,
        "message" => "Unable to log in. Please try again."
    ]);
}
