<?php

use PHPMailer\PHPMailer\Exception;
use PHPMailer\PHPMailer\PHPMailer;

require_once __DIR__ . "/emailNoti.php";
require_once __DIR__ . "/../helpers/profile_validation.php";

const VERIFICATION_COOLDOWN_SECONDS = 300;
const VERIFICATION_EXPIRY_MINUTES = 10;
const VERIFICATION_MAX_ATTEMPTS = 5;

function generateVerificationCode(): string
{
    return (string) random_int(100000, 999999);
}

function verificationOwnerColumn(string $purpose): string
{
    return $purpose === "registration" ? "pending_id" : "user_id";
}

function lockVerificationOwner(PDO $pdo, string $purpose, int $ownerId): void
{
    if (!$pdo->inTransaction()) {
        throw new RuntimeException("Verification state must be locked inside a transaction.");
    }

    $table = $purpose === "registration" ? "tbl_pending_registration" : "tbl_users";
    $column = verificationOwnerColumn($purpose);
    $stmt = $pdo->prepare("SELECT {$column} FROM {$table} WHERE {$column} = :owner_id FOR UPDATE");
    $stmt->execute(["owner_id" => $ownerId]);
    if (!$stmt->fetchColumn()) {
        throw new RuntimeException("Verification owner not found.");
    }
}

function findLatestVerification(PDO $pdo, string $purpose, int $ownerId, bool $forUpdate = false): ?array
{
    $ownerColumn = verificationOwnerColumn($purpose);
    $stmt = $pdo->prepare(
        "SELECT ev.*,\n"
        . "       GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), ev.expires_at)) AS seconds_remaining,\n"
        . "       GREATEST(0, " . VERIFICATION_COOLDOWN_SECONDS . " - TIMESTAMPDIFF(SECOND, ev.last_sent_at, NOW())) AS cooldown_remaining\n"
        . "FROM tbl_email_verification ev\n"
        . "WHERE ev.{$ownerColumn} = :owner_id AND ev.purpose = :purpose\n"
        . "ORDER BY ev.verification_id DESC LIMIT 1"
        . ($forUpdate ? " FOR UPDATE" : "")
    );
    $stmt->execute(["owner_id" => $ownerId, "purpose" => $purpose]);
    $record = $stmt->fetch(PDO::FETCH_ASSOC);
    return $record ?: null;
}

function hasUsableVerificationCode(?array $record, string $email): bool
{
    return $record !== null
        && strcasecmp((string) $record["target_email"], $email) === 0
        && trim((string) $record["code_hash"]) !== ""
        && (int) $record["attempts"] < VERIFICATION_MAX_ATTEMPTS
        && (int) $record["seconds_remaining"] > 0;
}

function verificationCooldownResponse(int $seconds): array
{
    return [
        "success" => false,
        "status" => 429,
        "cooldown" => true,
        "remaining" => $seconds,
        "resend_after_seconds" => $seconds,
        "message" => "Please wait {$seconds} seconds before requesting a new code."
    ];
}

function deleteVerificationCodes(PDO $pdo, string $purpose, int $ownerId): void
{
    $ownerColumn = verificationOwnerColumn($purpose);
    $stmt = $pdo->prepare("DELETE FROM tbl_email_verification WHERE {$ownerColumn} = :owner_id AND purpose = :purpose");
    $stmt->execute(["owner_id" => $ownerId, "purpose" => $purpose]);
}

function storeVerificationCode(PDO $pdo, string $purpose, int $ownerId, string $email, string $code): void
{
    $ownerColumn = verificationOwnerColumn($purpose);
    deleteVerificationCodes($pdo, $purpose, $ownerId);

    $stmt = $pdo->prepare(
        "INSERT INTO tbl_email_verification\n"
        . "({$ownerColumn}, purpose, target_email, code_hash, attempts, expires_at, last_sent_at, send_window_started_at, send_count_hour)\n"
        . "VALUES (:owner_id, :purpose, :target_email, :code_hash, 0, DATE_ADD(NOW(), INTERVAL " . VERIFICATION_EXPIRY_MINUTES . " MINUTE), NOW(), NOW(), 1)"
    );
    $stmt->execute([
        "owner_id" => $ownerId,
        "purpose" => $purpose,
        "target_email" => $email,
        "code_hash" => password_hash($code, PASSWORD_DEFAULT)
    ]);
}

function prepareVerificationCode(PDO $pdo, string $purpose, int $ownerId, string $email, bool $forceNew = false): array
{
    lockVerificationOwner($pdo, $purpose, $ownerId);
    $latest = findLatestVerification($pdo, $purpose, $ownerId, true);
    if (!$forceNew && hasUsableVerificationCode($latest, $email)) {
        return [
            "success" => true,
            "existing" => true,
            "message" => "A verification code is already active for this email.",
            "resend_after_seconds" => (int) $latest["cooldown_remaining"]
        ];
    }

    $cooldown = $latest ? (int) $latest["cooldown_remaining"] : 0;
    if ($cooldown > 0) {
        return verificationCooldownResponse($cooldown);
    }

    $code = generateVerificationCode();
    storeVerificationCode($pdo, $purpose, $ownerId, $email, $code);
    return [
        "success" => true,
        "existing" => false,
        "code" => $code,
        "resend_after_seconds" => VERIFICATION_COOLDOWN_SECONDS
    ];
}

function sendVerificationEmail(string $email, string $code): bool
{
    return sendVerificationCodeEmail(
        $email,
        "BIMS Email Verification",
        "Thank you for registering for BIMS.",
        $code,
        VERIFICATION_EXPIRY_MINUTES,
        "If you did not register for a BIMS account, you can ignore this email."
    );
}

function createVerificationCode(PDO $pdo, int $pendingId, string $email, bool $forceNew = false): array
{
    $result = prepareVerificationCode($pdo, "registration", $pendingId, $email, $forceNew);
    if (!$result["success"] || $result["existing"]) {
        return $result;
    }

    if (!sendVerificationEmail($email, $result["code"])) {
        throw new Exception("Unable to send verification email.");
    }

    unset($result["code"]);
    $result["message"] = "A verification code has been sent to your email.";
    return $result;
}

function verifyCode(PDO $pdo, int $pendingId, string $code): array
{
    $ownsTransaction = !$pdo->inTransaction();
    try {
        if ($ownsTransaction) {
            $pdo->beginTransaction();
        }
        lockVerificationOwner($pdo, "registration", $pendingId);
        $record = findLatestVerification($pdo, "registration", $pendingId, true);
        if (!$record || trim((string) $record["code_hash"]) === "") {
            if ($ownsTransaction) $pdo->commit();
            return ["success" => false, "message" => "No active verification code found. Please request a new code."];
        }
        if ((int) $record["seconds_remaining"] <= 0) {
            if ($ownsTransaction) $pdo->commit();
            return ["success" => false, "message" => "The verification code has expired. Please request a new code.", "resend_after_seconds" => 0];
        }
        if ((int) $record["attempts"] >= VERIFICATION_MAX_ATTEMPTS) {
            if ($ownsTransaction) $pdo->commit();
            return ["success" => false, "message" => "Too many incorrect attempts. Please request a new code.", "attempts_left" => 0];
        }
        if (!password_verify($code, (string) $record["code_hash"])) {
            $attempts = (int) $record["attempts"] + 1;
            $stmt = $pdo->prepare("UPDATE tbl_email_verification SET attempts = :attempts WHERE verification_id = :id");
            $stmt->execute(["attempts" => $attempts, "id" => $record["verification_id"]]);
            if ($ownsTransaction) $pdo->commit();
            if ($attempts >= VERIFICATION_MAX_ATTEMPTS) {
                return ["success" => false, "message" => "Incorrect code. You have reached the maximum number of attempts. Please request a new code.", "attempts_left" => 0];
            }
            $left = VERIFICATION_MAX_ATTEMPTS - $attempts;
            return ["success" => false, "message" => "Incorrect verification code. {$left} attempts remaining.", "attempts_left" => $left];
        }
        deleteVerificationCodes($pdo, "registration", $pendingId);
        $stmt = $pdo->prepare("UPDATE tbl_pending_registration SET email_verified = 1, email_verified_at = NOW() WHERE pending_id = :pending_id");
        $stmt->execute(["pending_id" => $pendingId]);
        if ($ownsTransaction) $pdo->commit();
        sendRegistrationPendingEmail((string) $record["target_email"]);
        return ["success" => true, "message" => "Your email has been verified successfully. Please wait for administrator approval."];
    } catch (Throwable $e) {
        if ($ownsTransaction && $pdo->inTransaction()) $pdo->rollBack();
        error_log($e->getMessage());
        return ["success" => false, "message" => "Unable to verify your email. Please try again."];
    }
}

function resendVerificationCode(PDO $pdo, int $pendingId): array
{
    $stmt = $pdo->prepare("SELECT email, email_verified, request_status FROM tbl_pending_registration WHERE pending_id = :pending_id LIMIT 1");
    $stmt->execute(["pending_id" => $pendingId]);
    $pending = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$pending) return ["success" => false, "message" => "Registration record not found."];
    if ((int) $pending["email_verified"] === 1) return ["success" => false, "message" => "Your email has already been verified."];
    if ($pending["request_status"] !== "pending") return ["success" => false, "message" => "This registration is no longer pending."];

    try {
        $pdo->beginTransaction();
        $result = createVerificationCode($pdo, $pendingId, (string) $pending["email"], true);
        if (!$result["success"]) {
            $pdo->rollBack();
            return $result;
        }
        $pdo->commit();
        $result["message"] = "A new verification code has been sent to your email.";
        return $result;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log($e->getMessage());
        return ["success" => false, "message" => "Unable to send a new verification code. Please try again."];
    }
}

function sendPasswordResetEmail(string $email, string $code): bool
{
    return sendVerificationCodeEmail(
        $email,
        "BIMS Password Reset Verification Code",
        "A password reset request was received for your BIMS account.",
        $code,
        VERIFICATION_EXPIRY_MINUTES,
        "If you did not request a password reset, please ignore this email. Your password will remain unchanged."
    );
}

function createPasswordResetVerification(PDO $pdo, int $userId, string $email, bool $forceNew = false): array
{
    $ownsTransaction = !$pdo->inTransaction();
    try {
        if ($ownsTransaction) $pdo->beginTransaction();
        $result = prepareVerificationCode($pdo, "password_reset", $userId, $email, $forceNew);
        if (!$result["success"] || $result["existing"]) {
            if ($ownsTransaction) $pdo->commit();
            return $result;
        }
        if (!sendPasswordResetEmail($email, $result["code"])) {
            throw new Exception("Unable to send verification email.");
        }
        if ($ownsTransaction) $pdo->commit();
    } catch (Throwable $e) {
        if ($ownsTransaction && $pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
    unset($result["code"]);
    $result["message"] = "If an account matches that email, a verification code will be sent.";
    return $result;
}

function verifyPasswordResetCode(PDO $pdo, int $userId, string $code): array
{
    $ownsTransaction = !$pdo->inTransaction();
    try {
        if ($ownsTransaction) {
            $pdo->beginTransaction();
        }
        lockVerificationOwner($pdo, "password_reset", $userId);
        $record = findLatestVerification($pdo, "password_reset", $userId, true);
        if (!$record || trim((string) $record["code_hash"]) === "") {
            if ($ownsTransaction) $pdo->commit();
            return ["success" => false, "message" => "No active verification request found. Please request a new code."];
        }
        if ((int) $record["seconds_remaining"] <= 0) {
            if ($ownsTransaction) $pdo->commit();
            return ["success" => false, "message" => "The verification code has expired. Please request a new code.", "resend_after_seconds" => 0];
        }
        if ((int) $record["attempts"] >= VERIFICATION_MAX_ATTEMPTS) {
            if ($ownsTransaction) $pdo->commit();
            return ["success" => false, "message" => "Too many incorrect attempts. Please request a new verification code.", "attempts_left" => 0];
        }
        if (!password_verify($code, (string) $record["code_hash"])) {
            $attempts = (int) $record["attempts"] + 1;
            $stmt = $pdo->prepare("UPDATE tbl_email_verification SET attempts = :attempts WHERE verification_id = :id");
            $stmt->execute(["attempts" => $attempts, "id" => $record["verification_id"]]);
            if ($ownsTransaction) $pdo->commit();
            if ($attempts >= VERIFICATION_MAX_ATTEMPTS) return ["success" => false, "message" => "Incorrect code. Maximum attempts reached. Please request a new verification code.", "attempts_left" => 0];
            $left = VERIFICATION_MAX_ATTEMPTS - $attempts;
            return ["success" => false, "message" => "Incorrect verification code. {$left} attempts remaining.", "attempts_left" => $left];
        }
        $token = bin2hex(random_bytes(32));
        $stmt = $pdo->prepare("UPDATE tbl_email_verification SET reset_token_hash = :token_hash, code_hash = '', expires_at = DATE_ADD(NOW(), INTERVAL 15 MINUTE) WHERE verification_id = :id");
        $stmt->execute(["token_hash" => password_hash($token, PASSWORD_DEFAULT), "id" => $record["verification_id"]]);
        if ($ownsTransaction) $pdo->commit();
        return ["success" => true, "reset_token" => $token, "message" => "Code verified successfully."];
    } catch (Throwable $e) {
        if ($ownsTransaction && $pdo->inTransaction()) $pdo->rollBack();
        error_log("Verify Password Reset Code Error: " . $e->getMessage());
        return ["success" => false, "message" => "Unable to process verification. Please try again."];
    }
}

function resendPasswordResetVerification(PDO $pdo, int $userId, string $email): array
{
    return createPasswordResetVerification($pdo, $userId, $email, true);
}

function consumePasswordResetToken(PDO $pdo, string $resetToken, string $newPassword, string $confirmPassword): array
{
    if ($resetToken === "") return ["success" => false, "message" => "Invalid reset token. Please request a new verification code."];
    $passwordError = validatePasswordRules($newPassword);
    if ($passwordError !== null) return ["success" => false, "message" => $passwordError];
    if ($newPassword !== $confirmPassword) return ["success" => false, "message" => "Passwords do not match."];

    $stmt = $pdo->prepare("SELECT * FROM tbl_email_verification WHERE purpose = 'password_reset' AND reset_token_hash IS NOT NULL AND reset_token_hash != '' AND expires_at > NOW()");
    $stmt->execute();
    $record = null;
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $candidate) {
        if (password_verify($resetToken, (string) $candidate["reset_token_hash"])) {
            $record = $candidate;
            break;
        }
    }
    if (!$record) return ["success" => false, "message" => "Reset session expired or invalid. Please request a new verification code."];

    try {
        $pdo->beginTransaction();
        $stmt = $pdo->prepare("UPDATE tbl_users SET password = :password WHERE user_id = :user_id AND role = 'resident'");
        $stmt->execute(["password" => password_hash($newPassword, PASSWORD_DEFAULT), "user_id" => $record["user_id"]]);
        deleteVerificationCodes($pdo, "password_reset", (int) $record["user_id"]);
        $pdo->commit();
        return ["success" => true, "message" => "Password has been successfully updated. You can now log in."];
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log("Consume Password Reset Token Error: " . $e->getMessage());
        return ["success" => false, "message" => "Unable to update password. Please try again."];
    }
}
