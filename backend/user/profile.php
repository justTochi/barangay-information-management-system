<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

if (!isset($_SESSION["user_id"]) || !isset($_SESSION["role"])) {
    http_response_code(401);
    echo json_encode(["success" => false, "message" => "Please log in first."]);
    exit;
}

if ($_SESSION["role"] !== "resident") {
    http_response_code(403);
    echo json_encode(["success" => false, "message" => "Only residents can access a profile."]);
    exit;
}

require_once dirname(__DIR__) . "/config/database.php";
require_once dirname(__DIR__) . "/helpers/resident_access.php";
require_once dirname(__DIR__) . "/helpers/profile_validation.php";
require_once dirname(__DIR__) . "/helpers/address.php";
require_once dirname(__DIR__) . "/helpers/residency.php";
require_once dirname(__DIR__) . "/services/emailNoti.php";

requireVerifiedResidentAccount($pdo);

const PROFILE_EDIT_LOCK_MESSAGE = "You cannot edit your information while you have a pending or In Process document request.";

$method = $_SERVER["REQUEST_METHOD"];
if ($method === "POST" && isset($_SERVER["HTTP_ORIGIN"])) {
    $originHost = parse_url($_SERVER["HTTP_ORIGIN"], PHP_URL_HOST);
    $serverHost = $_SERVER["SERVER_NAME"] ?? "localhost";
    if ($originHost && !in_array(strtolower($originHost), ["localhost", "127.0.0.1", strtolower($serverHost)], true)) {
        http_response_code(403);
        echo json_encode(["success" => false, "message" => "Security verification failed: unauthorized request origin."]);
        exit;
    }
}

$userId = (int)$_SESSION["user_id"];

function profileResponse(array $profile, bool $active, array $extra = []): void
{
    $publicFields = [
        "first_name", "middle_name", "last_name", "suffix", "birth_date", "birth_place",
        "gender", "civil_status", "phone_number", "email", "address", "resident_type",
        "residing_since", "account_status", "member_since", "full_name", "length_of_residency"
    ];
    $publicProfile = array_intersect_key($profile, array_flip($publicFields));
    $addressParts = splitResidentAddress((string)($publicProfile["address"] ?? ""));
    $publicProfile["address_parts"] = $addressParts;
    $publicProfile["address_is_legacy"] = $addressParts === null;
    echo json_encode(array_merge([
        "success" => true,
        "profile" => $publicProfile,
        "has_active_request" => $active,
        "editing_locked" => $active,
        "editing_locked_message" => $active ? PROFILE_EDIT_LOCK_MESSAGE : ""
    ], $extra));
    exit;
}

function readProfileBody(): array
{
    $raw = file_get_contents("php://input");
    $body = json_decode($raw ?: "", true);
    return is_array($body) ? $body : $_POST;
}

function getResidentProfile(PDO $pdo, int $userId): ?array
{
    $stmt = $pdo->prepare(
        "SELECT r.resident_id, r.first_name, r.middle_name, r.last_name, r.suffix,
                r.birth_date, r.birth_place, r.gender, r.civil_status, r.email, r.phone_number,
                r.address, r.proof_file_name, r.id_file_name, r.created_at, r.resident_type,
                r.residing_since, u.account_status, u.created_at AS member_since
         FROM tbl_residents r
         INNER JOIN tbl_users u ON u.resident_id = r.resident_id AND u.role = 'resident'
         WHERE u.user_id = :user_id LIMIT 1"
    );
    $stmt->execute(["user_id" => $userId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$row) return null;

    $row["full_name"] = trim(implode(" ", array_filter([
        $row["first_name"], $row["middle_name"], $row["last_name"], $row["suffix"]
    ], static fn($value) => trim((string)$value) !== "")));
    $row["length_of_residency"] = calculateLengthOfResidency($row["residing_since"]);
    return $row;
}

function hasActiveRequest(PDO $pdo, int $residentId): bool
{
    $stmt = $pdo->prepare("SELECT 1 FROM tbl_document_requests WHERE resident_id = :resident_id AND status IN ('pending', 'approved') LIMIT 1");
    $stmt->execute(["resident_id" => $residentId]);
    return (bool)$stmt->fetchColumn();
}

function sendProfileSecurityNotice(string $email, string $subject, string $detail): bool
{
    $safeDetail = htmlspecialchars($detail, ENT_QUOTES, "UTF-8");
    return sendEmail(
        $email,
        $subject,
        "<h2>BIMS Security Notice</h2><p>$safeDetail</p><p>If you did not make this change, please contact the barangay office.</p>",
        $detail . " If you did not make this change, please contact the barangay office."
    );
}

function lockPasswordUser(PDO $pdo, int $userId): array
{
    $stmt = $pdo->prepare(
        "SELECT password, password_attempt_count,
                CASE
                    WHEN password_attempt_window_started_at IS NULL
                      OR TIMESTAMPDIFF(SECOND, password_attempt_window_started_at, NOW()) >= 900
                    THEN 0
                    ELSE GREATEST(0, 900 - TIMESTAMPDIFF(SECOND, password_attempt_window_started_at, NOW()))
                END AS attempts_seconds_remaining
         FROM tbl_users
         WHERE user_id = :user_id
         FOR UPDATE"
    );
    $stmt->execute(["user_id" => $userId]);
    $user = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$user) {
        throw new RuntimeException("Authenticated user record not found.");
    }

    if ((int)$user["attempts_seconds_remaining"] === 0 && (int)$user["password_attempt_count"] > 0) {
        $reset = $pdo->prepare(
            "UPDATE tbl_users
             SET password_attempt_window_started_at = NULL,
                 password_attempt_count = 0
             WHERE user_id = :user_id"
        );
        $reset->execute(["user_id" => $userId]);
        $user["password_attempt_count"] = 0;
    }
    return $user;
}

function recordPasswordFailure(PDO $pdo, int $userId): int
{
    $stmt = $pdo->prepare(
        "UPDATE tbl_users
         SET password_attempt_window_started_at = COALESCE(password_attempt_window_started_at, NOW()),
             password_attempt_count = password_attempt_count + 1
         WHERE user_id = :user_id"
    );
    $stmt->execute(["user_id" => $userId]);
    $count = $pdo->prepare("SELECT password_attempt_count FROM tbl_users WHERE user_id = :user_id");
    $count->execute(["user_id" => $userId]);
    return (int)$count->fetchColumn();
}

function clearPasswordFailures(PDO $pdo, int $userId): void
{
    $stmt = $pdo->prepare(
        "UPDATE tbl_users
         SET password_attempt_window_started_at = NULL,
             password_attempt_count = 0
         WHERE user_id = :user_id"
    );
    $stmt->execute(["user_id" => $userId]);
}

function normalizedProfileValue(string $field, $value): string
{
    $normalized = trim((string)$value);
    return in_array($field, ["middle_name", "suffix"], true) && $normalized === "" ? "" : $normalized;
}

function profileValueChanged(string $field, $oldValue, $newValue): bool
{
    return normalizedProfileValue($field, $oldValue) !== normalizedProfileValue($field, $newValue);
}

try {
    $profile = getResidentProfile($pdo, $userId);
    if (!$profile) {
        http_response_code(403);
        echo json_encode(["success" => false, "message" => "Resident record not found."]);
        exit;
    }
    $residentId = (int)$profile["resident_id"];

    if ($method === "GET") {
        profileResponse($profile, hasActiveRequest($pdo, $residentId));
    }

    if ($method !== "POST") {
        http_response_code(405);
        echo json_encode(["success" => false, "message" => "Invalid request method."]);
        exit;
    }

    $body = readProfileBody();
    $action = trim((string)($body["action"] ?? "update_profile"));

    if ($action === "cancel_email_change") {
        echo json_encode(["success" => true, "message" => "Email-change verification remains available until it expires."]);
        exit;
    }

    if ($action === "email_change_status") {
        $email = strtolower(trim((string)($_SESSION["email_change_verification_email"] ?? "")));
        if ($email === "") {
            echo json_encode(["success" => true, "active" => false]);
            exit;
        }

        $status = $pdo->prepare(
            "SELECT new_email, code_hash, attempts,
                    GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), expires_at)) AS seconds_remaining,
                    GREATEST(0, 300 - TIMESTAMPDIFF(SECOND, last_sent_at, NOW())) AS cooldown_remaining
             FROM tbl_email_change_requests
             WHERE user_id = :user_id
             LIMIT 1"
        );
        $status->execute(["user_id" => $userId]);
        $request = $status->fetch(PDO::FETCH_ASSOC);
        $active = $request
            && strcasecmp((string)$request["new_email"], $email) === 0
            && trim((string)$request["code_hash"]) !== ""
            && (int)$request["attempts"] < 5
            && (int)$request["seconds_remaining"] > 0;
        echo json_encode([
            "success" => true,
            "active" => $active,
            "resend_after_seconds" => $active ? (int)$request["cooldown_remaining"] : 0
        ]);
        exit;
    }

    if ($action === "update_profile") {
        if (hasActiveRequest($pdo, $residentId)) {
            http_response_code(409);
            echo json_encode([
                "success" => false,
                "code" => "edit_locked",
                "message" => PROFILE_EDIT_LOCK_MESSAGE
            ]);
            exit;
        }

        $section = trim((string)($body["section"] ?? ""));
        $sectionFields = [
            "personal" => ["civil_status"],
            "contact" => ["phone_number"],
            "address" => ["purok", "house_number"]
        ];
        if (!array_key_exists($section, $sectionFields)) {
            http_response_code(400);
            echo json_encode(["success" => false, "message" => "Please provide a valid profile section.", "field" => "section"]);
            exit;
        }

        $allowed = $sectionFields[$section];
        foreach ($body as $field => $_value) {
            if (!in_array($field, ["action", "section"], true) && !in_array($field, $allowed, true)) {
                http_response_code(400);
                echo json_encode([
                    "success" => false,
                    "message" => "This field cannot be changed through the selected profile section.",
                    "field" => $field
                ]);
                exit;
            }
        }

        $changes = [];
        foreach ($allowed as $field) {
            if (!array_key_exists($field, $body)) continue;
            if (!is_string($body[$field])) {
                http_response_code(400);
                echo json_encode(["success" => false, "message" => "Please provide a valid value.", "field" => $field]);
                exit;
            }
            $value = trim($body[$field]);
            $error = validateProfileField($field, $value);
            if ($error) {
                http_response_code(400);
                echo json_encode(["success" => false, "message" => $error, "field" => $field]);
                exit;
            }
            $changes[$field] = $value;
        }

        $pdo->beginTransaction();
        $lock = $pdo->prepare("SELECT * FROM tbl_residents WHERE resident_id = :resident_id FOR UPDATE");
        $lock->execute(["resident_id" => $residentId]);
        $old = $lock->fetch(PDO::FETCH_ASSOC);

        $addressParts = null;
        $oldAddressParts = null;
        if ($section === "address") {
            $addressParts = splitResidentAddress((string)($old["address"] ?? ""));
            if ($addressParts === null) {
                $pdo->rollBack();
                http_response_code(400);
                echo json_encode([
                    "success" => false,
                    "message" => "Your current address format cannot be edited online. Please visit the barangay hall to update it.",
                    "field" => "purok"
                ]);
                exit;
            }
            $oldAddressParts = $addressParts;
        }

        $actualChanges = [];
        $addressChanged = false;
        foreach ($changes as $field => $value) {
            if ($section === "address") {
                $oldValue = $oldAddressParts[$field] ?? "";
                if (profileValueChanged($field, $oldValue, $value)) {
                    $actualChanges[$field] = $value;
                    $addressParts[$field] = $value;
                    $addressChanged = true;
                }
                continue;
            }
            $oldValue = $old[$field] ?? null;
            if (profileValueChanged($field, $oldValue, $value)) {
                $actualChanges[$field] = $value;
            }
        }
        if (!$actualChanges) {
            $pdo->rollBack();
            profileResponse(getResidentProfile($pdo, $userId), hasActiveRequest($pdo, $residentId), [
                "code" => "no_changes",
                "message" => "No changes were made to your profile."
            ]);
        }

        $newCombinedAddress = null;
        if ($addressChanged) {
            $addressError = validateResidentAddressParts($addressParts, false);
            if ($addressError !== null) {
                $pdo->rollBack();
                http_response_code(400);
                echo json_encode([
                    "success" => false,
                    "message" => $addressError === "The complete address is too long."
                        ? "The complete address is too long. Please shorten your purok or house number."
                        : $addressError,
                    "field" => array_key_exists("purok", $actualChanges) ? "purok" : "house_number"
                ]);
                exit;
            }
            $newCombinedAddress = buildResidentAddress($addressParts);
        }

        $set = [];
        $params = ["resident_id" => $residentId];
        $audit = [];
        foreach ($actualChanges as $field => $value) {
            if ($field === "purok" || $field === "house_number") {
                $audit[$field] = [$oldAddressParts[$field] ?? "", $value];
                continue;
            }
            $oldValue = $old[$field] ?? null;
            $set[] = "`$field` = :$field";
            $params[$field] = $value;
            $audit[$field] = [$oldValue, $value];
        }
        if ($addressChanged) {
            $set[] = "`address` = :address";
            $params["address"] = $newCombinedAddress;
        }
        $stmt = $pdo->prepare("UPDATE tbl_residents SET " . implode(", ", $set) . " WHERE resident_id = :resident_id");
        $stmt->execute($params);
        $auditStmt = $pdo->prepare("INSERT INTO tbl_profile_changes (resident_id, user_id, changes_json, is_identity) VALUES (:resident_id, :user_id, :changes_json, :is_identity)");
        $auditStmt->execute(["resident_id" => $residentId, "user_id" => $userId, "changes_json" => json_encode($audit), "is_identity" => 0]);
        $pdo->commit();
        $_SESSION["username"] = trim(($actualChanges["first_name"] ?? $old["first_name"]) . " " . ($actualChanges["last_name"] ?? $old["last_name"]));
        profileResponse(getResidentProfile($pdo, $userId), hasActiveRequest($pdo, $residentId));
    }

    if ($action === "request_email_change" || $action === "resend_email_change") {
        $isEmailChangeResend = $action === "resend_email_change";
        $newEmail = $isEmailChangeResend
            ? strtolower(trim((string)($_SESSION["email_change_verification_email"] ?? "")))
            : strtolower(trim((string)($body["new_email"] ?? "")));
        $currentPassword = (string)($body["current_password"] ?? "");
        if ($isEmailChangeResend && $newEmail === "") {
            http_response_code(400);
            echo json_encode(["success" => false, "message" => "No active email-change verification session was found."]);
            exit;
        }
        $error = validateProfileField("email", $newEmail);
        if ($error) {
            http_response_code(400);
            echo json_encode(["success" => false, "message" => $error]);
            exit;
        }
        if (strcasecmp($newEmail, $profile["email"]) === 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "message" => "The new email must be different from your current email."]);
            exit;
        }
        $pdo->beginTransaction();
        if (!$isEmailChangeResend) {
            $passwordUser = lockPasswordUser($pdo, $userId);
            if ((int)$passwordUser["password_attempt_count"] >= 5 && (int)$passwordUser["attempts_seconds_remaining"] > 0) {
                $pdo->rollBack();
                http_response_code(429);
                echo json_encode(["success" => false, "message" => "Too many incorrect password attempts. Please try again later."]);
                exit;
            }
            if (!password_verify($currentPassword, (string)$passwordUser["password"])) {
                $failedAttempts = recordPasswordFailure($pdo, $userId);
                $pdo->commit();
                if ($failedAttempts >= 5) {
                    http_response_code(429);
                    echo json_encode(["success" => false, "message" => "Too many incorrect password attempts. Please try again later."]);
                    exit;
                }
                http_response_code(401);
                echo json_encode(["success" => false, "message" => "Current password is incorrect."]);
                exit;
            }
            clearPasswordFailures($pdo, $userId);
        }
        $exists = $pdo->prepare("SELECT 1 FROM tbl_residents WHERE LOWER(email) = LOWER(:resident_email) UNION ALL SELECT 1 FROM tbl_pending_registration WHERE LOWER(email) = LOWER(:pending_email) LIMIT 1");
        $exists->execute(["resident_email" => $newEmail, "pending_email" => $newEmail]);
        if ($exists->fetchColumn()) {
            $pdo->rollBack();
            http_response_code(409);
            echo json_encode(["success" => false, "message" => "That email address is already in use."]);
            exit;
        }

        $lock = $pdo->prepare("SELECT * FROM tbl_email_change_requests WHERE user_id = :user_id FOR UPDATE");
        $lock->execute(["user_id" => $userId]);
        $request = $lock->fetch(PDO::FETCH_ASSOC);
        if ($isEmailChangeResend && (!$request || strcasecmp($request["new_email"], $newEmail) !== 0)) {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(["success" => false, "message" => "No active email-change verification session was found."]);
            exit;
        }
        if ($request) {
            $cooldownStmt = $pdo->prepare("SELECT GREATEST(0, 300 - TIMESTAMPDIFF(SECOND, last_sent_at, NOW())), GREATEST(0, 3600 - TIMESTAMPDIFF(SECOND, created_at, NOW())), GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), expires_at)) FROM tbl_email_change_requests WHERE user_id = :user_id");
            $cooldownStmt->execute(["user_id" => $userId]);
            [$cooldown, $window, $secondsRemaining] = array_map("intval", $cooldownStmt->fetch(PDO::FETCH_NUM));
            if (
                !$isEmailChangeResend
                && strcasecmp($request["new_email"], $newEmail) === 0
                && trim((string)$request["code_hash"]) !== ""
                && (int)$request["attempts"] < 5
                && $secondsRemaining > 0
            ) {
                $pdo->commit();
                $_SESSION["email_change_verification_email"] = $newEmail;
                echo json_encode([
                    "success" => true,
                    "existing" => true,
                    "message" => "A verification code is already active for this email.",
                    "resend_after_seconds" => $cooldown
                ]);
                exit;
            }
            if ($cooldown > 0) {
                $pdo->rollBack();
                http_response_code(429);
                echo json_encode(["success" => false, "message" => "Please wait {$cooldown} seconds before requesting another code.", "resend_after_seconds" => $cooldown]);
                exit;
            }
            if ($window > 0 && (int)$request["send_count_hour"] >= 5) {
                $pdo->rollBack();
                http_response_code(429);
                echo json_encode(["success" => false, "message" => "You have reached the hourly email-change limit. Please try again later.", "resend_after_seconds" => $window]);
                exit;
            }
            $count = $window > 0 ? (int)$request["send_count_hour"] + 1 : 1;
        } else {
            $count = 1;
        }
        $code = (string)random_int(100000, 999999);
        $codeHash = password_hash($code, PASSWORD_DEFAULT);
        if ($request) {
            $stmt = $pdo->prepare("UPDATE tbl_email_change_requests SET new_email = :new_email, code_hash = :code_hash, expires_at = DATE_ADD(NOW(), INTERVAL 10 MINUTE), attempts = 0, last_sent_at = NOW(), send_count_hour = :send_count_hour, created_at = NOW() WHERE user_id = :user_id");
        } else {
            $stmt = $pdo->prepare("INSERT INTO tbl_email_change_requests (user_id, new_email, code_hash, expires_at, attempts, last_sent_at, send_count_hour) VALUES (:user_id, :new_email, :code_hash, DATE_ADD(NOW(), INTERVAL 10 MINUTE), 0, NOW(), :send_count_hour)");
        }
        $stmt->execute(["user_id" => $userId, "new_email" => $newEmail, "code_hash" => $codeHash, "send_count_hour" => $count]);
        if (!sendVerificationCodeEmail(
            $newEmail,
            "BIMS Email Change Verification Code",
            "You requested to change the email address on your BIMS account.",
            $code,
            10,
            "If you did not request this change, please ignore this email and contact the barangay office."
        )) {
            $pdo->rollBack();
            http_response_code(500);
            echo json_encode(["success" => false, "message" => "Unable to send the verification email. Please try again later."]);
            exit;
        }
        $pdo->commit();
        $_SESSION["email_change_verification_email"] = $newEmail;
        echo json_encode(["success" => true, "message" => "A verification code was sent to the new email address.", "resend_after_seconds" => 300]);
        exit;
    }

    if ($action === "verify_email_change") {
        $code = trim((string)($body["code"] ?? ""));
        if (empty($_SESSION["email_change_verification_email"])) {
            http_response_code(400);
            echo json_encode(["success" => false, "message" => "No active email-change verification session was found."]);
            exit;
        }
        if (!preg_match("/^\d{6}$/", $code)) {
            http_response_code(400);
            echo json_encode(["success" => false, "message" => "Please enter the 6-digit verification code."]);
            exit;
        }
        $pdo->beginTransaction();
        $stmt = $pdo->prepare("SELECT e.*, TIMESTAMPDIFF(SECOND, NOW(), e.expires_at) AS seconds_remaining, r.email AS old_email FROM tbl_email_change_requests e INNER JOIN tbl_users u ON u.user_id = e.user_id INNER JOIN tbl_residents r ON r.resident_id = u.resident_id AND u.role = 'resident' WHERE e.user_id = :user_id FOR UPDATE");
        $stmt->execute(["user_id" => $userId]);
        $request = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$request) {
            $pdo->rollBack();
            http_response_code(400);
            echo json_encode(["success" => false, "message" => "No active email-change request was found."]);
            exit;
        }
        if ((int)$request["seconds_remaining"] <= 0) {
            $pdo->commit();
            http_response_code(400);
            echo json_encode(["success" => false, "message" => "The verification code has expired. Please request a new one."]);
            exit;
        }
        if ((int)$request["attempts"] >= 5) {
            $pdo->commit();
            http_response_code(429);
            echo json_encode(["success" => false, "message" => "Too many incorrect attempts. Please request a new code."]);
            exit;
        }
        if (!password_verify($code, (string)$request["code_hash"])) {
            $attempts = (int)$request["attempts"] + 1;
            if ($attempts >= 5) {
                $pdo->prepare("UPDATE tbl_email_change_requests SET attempts = :attempts WHERE id = :id")->execute(["attempts" => $attempts, "id" => $request["id"]]);
                $pdo->commit();
                http_response_code(429);
                echo json_encode(["success" => false, "message" => "Too many incorrect attempts. Please request a new code."]);
                exit;
            }
            $pdo->prepare("UPDATE tbl_email_change_requests SET attempts = :attempts WHERE id = :id")->execute(["attempts" => $attempts, "id" => $request["id"]]);
            $pdo->commit();
            http_response_code(400);
            echo json_encode(["success" => false, "message" => "The verification code is incorrect.", "attempts_left" => 5 - $attempts]);
            exit;
        }
        $exists = $pdo->prepare("SELECT 1 FROM tbl_residents WHERE LOWER(email) = LOWER(:resident_email) AND resident_id <> (SELECT resident_id FROM tbl_users WHERE user_id = :user_id) UNION ALL SELECT 1 FROM tbl_pending_registration WHERE LOWER(email) = LOWER(:pending_email) LIMIT 1");
        $exists->execute(["resident_email" => $request["new_email"], "pending_email" => $request["new_email"], "user_id" => $userId]);
        if ($exists->fetchColumn()) {
            $pdo->rollBack();
            http_response_code(409);
            echo json_encode(["success" => false, "message" => "That email address is already in use."]);
            exit;
        }
        $pdo->prepare("UPDATE tbl_residents SET email = :email WHERE resident_id = :resident_id")->execute(["email" => $request["new_email"], "resident_id" => $residentId]);
        $audit = $pdo->prepare("INSERT INTO tbl_profile_changes (resident_id, user_id, changes_json, is_identity) VALUES (:resident_id, :user_id, :changes_json, 0)");
        $audit->execute(["resident_id" => $residentId, "user_id" => $userId, "changes_json" => json_encode(["email" => [$request["old_email"], $request["new_email"]]])]);
        $pdo->prepare("DELETE FROM tbl_email_change_requests WHERE id = :id")->execute(["id" => $request["id"]]);
        $pdo->commit();
        unset($_SESSION["email_change_verification_email"]);
        $_SESSION["email"] = $request["new_email"];
        $notificationSent = sendProfileSecurityNotice($request["old_email"], "BIMS Email Address Changed", "Your BIMS email address was changed successfully.");
        if (!$notificationSent) {
            error_log("Profile email-change security notification failed after commit for user " . $userId);
        }
        profileResponse(getResidentProfile($pdo, $userId), hasActiveRequest($pdo, $residentId), ["notification_sent" => $notificationSent]);
    }

    if ($action === "change_password") {
        $currentPassword = (string)($body["current_password"] ?? "");
        $newPassword = (string)($body["new_password"] ?? "");
        $confirmPassword = (string)($body["confirm_password"] ?? "");
        $error = validateProfileField("password", $newPassword);
        if ($error) {
            http_response_code(400);
            echo json_encode(["success" => false, "message" => $error]);
            exit;
        }
        if ($newPassword !== $confirmPassword) {
            http_response_code(400);
            echo json_encode(["success" => false, "message" => "Passwords do not match."]);
            exit;
        }
        $pdo->beginTransaction();
        $passwordUser = lockPasswordUser($pdo, $userId);
        if ((int)$passwordUser["password_attempt_count"] >= 5 && (int)$passwordUser["attempts_seconds_remaining"] > 0) {
            $pdo->rollBack();
            http_response_code(429);
            echo json_encode(["success" => false, "message" => "Too many incorrect password attempts. Please try again later."]);
            exit;
        }
        if (!password_verify($currentPassword, (string)$passwordUser["password"])) {
            $failedAttempts = recordPasswordFailure($pdo, $userId);
            $pdo->commit();
            if ($failedAttempts >= 5) {
                http_response_code(429);
                echo json_encode(["success" => false, "message" => "Too many incorrect password attempts. Please try again later."]);
                exit;
            }
            http_response_code(401);
            echo json_encode(["success" => false, "message" => "Current password is incorrect."]);
            exit;
        }
        if (password_verify($newPassword, (string)$passwordUser["password"])) {
            clearPasswordFailures($pdo, $userId);
            $pdo->commit();
            echo json_encode([
                "success" => false,
                "code" => "same_password",
                "message" => "No changes were made. Your new password is the same as your current password."
            ]);
            exit;
        }
        clearPasswordFailures($pdo, $userId);
        $pdo->prepare("UPDATE tbl_users SET password = :password WHERE user_id = :user_id")->execute(["password" => password_hash($newPassword, PASSWORD_DEFAULT), "user_id" => $userId]);
        $pdo->prepare("INSERT INTO tbl_profile_changes (resident_id, user_id, changes_json, is_identity) VALUES (:resident_id, :user_id, :changes_json, 0)")->execute(["resident_id" => $residentId, "user_id" => $userId, "changes_json" => json_encode(["password" => "changed"])]);
        $pdo->commit();
        session_regenerate_id(true);
        $notificationSent = sendProfileSecurityNotice($profile["email"], "BIMS Password Changed", "Your BIMS password was changed successfully.");
        if (!$notificationSent) {
            error_log("Profile password-change security notification failed after commit for user " . $userId);
        }
        echo json_encode(["success" => true, "message" => "Your password has been changed.", "notification_sent" => $notificationSent]);
        exit;
    }

    http_response_code(400);
    echo json_encode(["success" => false, "message" => "Invalid profile action."]);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log("Profile API Error: " . $e->getMessage());
    http_response_code(500);
    echo json_encode(["success" => false, "message" => "Unable to process the profile request."]);
}
