<?php

header("Content-Type: application/json; charset=UTF-8");

session_start();

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/../services/emailVer.php";

/* =========================
   ONLY ACCEPT POST REQUESTS
========================= */

if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    http_response_code(405);
    echo json_encode([
        "success" => false,
        "message" => "Invalid request method."
    ]);
    exit;
}

$action = trim($_POST["action"] ?? "");

if ($action === "cancel_verification") {
    echo json_encode(["success" => true, "message" => "Password-reset verification remains available until it expires."]);
    exit;
}

if ($action === "verification_status") {
    $userId = (int)($_SESSION["forgot_password_user_id"] ?? 0);
    $email = strtolower(trim((string)($_SESSION["forgot_password_email"] ?? "")));
    if ($userId < 1 || $email === "") {
        echo json_encode(["success" => true, "active" => false]);
        exit;
    }

    $record = findLatestVerification($pdo, "password_reset", $userId);
    $active = hasUsableVerificationCode($record, $email);
    echo json_encode([
        "success" => true,
        "active" => $active,
        "email" => $active ? $email : "",
        "resend_after_seconds" => $active ? (int)$record["cooldown_remaining"] : 0
    ]);
    exit;
}

/* ==================================================
   HELPER: FIND ELIGIBLE VERIFIED USER BY EMAIL
================================================== */
function findEligibleUserByEmail($pdo, $email)
{
    $stmt = $pdo->prepare(
        "SELECT u.user_id, u.account_status, r.email, r.first_name
         FROM tbl_users u
         JOIN tbl_residents r ON r.resident_id = u.resident_id
         WHERE LOWER(r.email) = LOWER(:email)
           AND u.account_status = 'verified'
           AND u.role = 'resident'
         LIMIT 1"
    );
    $stmt->execute(["email" => $email]);
    return $stmt->fetch(PDO::FETCH_ASSOC);
}


/* ==================================================
   ACTION 1: REQUEST CODE (STAGE 1)
================================================== */
if ($action === "request_code") {
    $email = strtolower(trim($_POST["email"] ?? ""));

    if ($email === "" || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Please enter a valid email address."
        ]);
        exit;
    }

    try {
        $user = findEligibleUserByEmail($pdo, $email);
        $cooldownSeconds = VERIFICATION_COOLDOWN_SECONDS;

        if ($user) {
            $_SESSION["forgot_password_user_id"] = (int)$user["user_id"];
            $_SESSION["forgot_password_email"] = $user["email"];

            $result = createPasswordResetVerification($pdo, (int)$user["user_id"], $user["email"]);
            
            if (!$result["success"] && !empty($result["cooldown"])) {
                if (isset($result["status"])) {
                    http_response_code((int) $result["status"]);
                }
                echo json_encode($result);
                exit;
            }
            $cooldownSeconds = (int)($result["resend_after_seconds"] ?? $cooldownSeconds);
        } else {
            // Anti-enumeration: clear any old session reset data
            unset($_SESSION["forgot_password_user_id"], $_SESSION["forgot_password_email"]);
        }

        // Generic response to prevent email enumeration
        echo json_encode([
            "success" => true,
            "message" => "If an account matches that email, a verification code will be sent.",
            "resend_after_seconds" => $cooldownSeconds
        ]);
        exit;
    } catch (Throwable $e) {
        error_log("Forgot Password Request Code Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "An error occurred while processing your request. Please try again."
        ]);
        exit;
    }
}


/* ==================================================
   ACTION 2: RESEND CODE (STAGE 2)
================================================== */
if ($action === "resend_code") {
    $userId = (int)($_SESSION["forgot_password_user_id"] ?? 0);
    $email = strtolower(trim((string)($_SESSION["forgot_password_email"] ?? "")));

    if ($userId < 1 || $email === "" || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "No active password-reset verification session was found."
        ]);
        exit;
    }

    try {
        $user = findEligibleUserByEmail($pdo, $email);

        if ($user && (int)$user["user_id"] === $userId) {

            $result = resendPasswordResetVerification($pdo, (int)$user["user_id"], $user["email"]);
            if (!$result["success"] && isset($result["status"])) {
                http_response_code((int) $result["status"]);
            }
            echo json_encode($result);
            exit;
        }

        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "No active password-reset verification session was found."
        ]);
        exit;
    } catch (Throwable $e) {
        error_log("Forgot Password Resend Code Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to resend verification code. Please try again."
        ]);
        exit;
    }
}


/* ==================================================
   ACTION 3: VERIFY CODE (STAGE 2)
================================================== */
if ($action === "verify_code") {
    $code = trim($_POST["code"] ?? "");
    $email = strtolower(trim($_POST["email"] ?? ""));

    if (!preg_match("/^[0-9]{6}$/", $code)) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Please enter the 6-digit verification code."
        ]);
        exit;
    }

    $userId = (int)($_SESSION["forgot_password_user_id"] ?? 0);
    $sessionEmail = strtolower(trim((string)($_SESSION["forgot_password_email"] ?? "")));

    if ($userId < 1 || $sessionEmail === "" || ($email !== "" && !hash_equals($sessionEmail, $email))) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Invalid or expired verification session. Please request a new code."
        ]);
        exit;
    }

    try {
        $result = verifyPasswordResetCode($pdo, $userId, $code);

        if ($result["success"]) {
            $_SESSION["forgot_password_reset_token"] = $result["reset_token"];
        }

        echo json_encode($result);
        exit;
    } catch (Throwable $e) {
        error_log("Forgot Password Verify Code Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to verify code. Please try again."
        ]);
        exit;
    }
}


/* ==================================================
   ACTION 4: RESET PASSWORD (STAGE 3)
================================================== */
if ($action === "reset_password") {
    $resetToken = trim($_POST["reset_token"] ?? "");
    if ($resetToken === "" && !empty($_SESSION["forgot_password_reset_token"])) {
        $resetToken = $_SESSION["forgot_password_reset_token"];
    }

    $newPassword = $_POST["new_password"] ?? "";
    $confirmPassword = $_POST["confirm_password"] ?? "";

    if ($resetToken === "") {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Verification session expired or missing. Please request a new code."
        ]);
        exit;
    }

    $passwordError = validatePasswordRules($newPassword);
    if ($passwordError !== null) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => $passwordError
        ]);
        exit;
    }

    if ($newPassword !== $confirmPassword) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Passwords do not match."
        ]);
        exit;
    }

    try {
        $result = consumePasswordResetToken($pdo, $resetToken, $newPassword, $confirmPassword);

        if ($result["success"]) {
            // Clear all forgot-password session variables
            unset(
                $_SESSION["forgot_password_user_id"],
                $_SESSION["forgot_password_email"],
                $_SESSION["forgot_password_reset_token"]
            );
        }

        echo json_encode($result);
        exit;
    } catch (Throwable $e) {
        error_log("Forgot Password Reset Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to reset password. Please try again."
        ]);
        exit;
    }
}


/* ==================================================
   UNKNOWN ACTION
================================================== */
http_response_code(400);
echo json_encode([
    "success" => false,
    "message" => "Invalid action requested."
]);
exit;
