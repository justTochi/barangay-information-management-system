<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/access.php";
require_once __DIR__ . "/../helpers/profile_validation.php";
require_once __DIR__ . "/../helpers/address.php";

const RESIDENT_EDIT_LOCK_MESSAGE = "This resident cannot be edited while they have a pending or In Process document request.";
const RESIDENT_CONCURRENCY_MESSAGE = "This resident record changed. Reload and try again.";

function manageResidentError(int $status, string $message, ?string $field = null): never
{
    http_response_code($status);
    $response = ["success" => false, "message" => $message];
    if ($field !== null) $response["field"] = $field;
    echo json_encode($response);
    exit;
}

function manageResidentName(array $resident): string
{
    return trim(implode(" ", array_filter([
        trim((string)$resident["first_name"]), trim((string)$resident["middle_name"]),
        trim((string)$resident["last_name"]), trim((string)$resident["suffix"])
    ]))) ?: "Resident unavailable";
}

function recordVersion(array $resident): string
{
    $fields = ["first_name", "middle_name", "last_name", "suffix", "birth_date", "birth_place", "gender", "civil_status", "phone_number", "address", "residing_since", "email", "resident_type"];
    $values = [];
    foreach ($fields as $field) $values[$field] = (string)($resident[$field] ?? "");
    return hash("sha256", json_encode($values, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
}

function validDate(string $value, string $field, bool $minimumBirthDate = false): ?string
{
    $date = DateTimeImmutable::createFromFormat("!Y-m-d", $value);
    $errors = DateTimeImmutable::getLastErrors();
    $today = new DateTimeImmutable("today");
    if (!$date || ($errors !== false && ($errors["warning_count"] || $errors["error_count"])) || $date->format("Y-m-d") !== $value || $date > $today) {
        return "Please enter a valid " . str_replace("_", " ", $field) . ".";
    }
    if ($minimumBirthDate && $date < new DateTimeImmutable("1906-08-22")) return "Please enter a valid date of birth.";
    return null;
}

function normalizedResidentValue(string $field, $value): string
{
    $value = trim((string)$value);
    if (in_array($field, ["gender", "civil_status", "email", "resident_type"], true)) return strtolower($value);
    return in_array($field, ["middle_name", "suffix"], true) && $value === "" ? "" : $value;
}

function readResidentBody(): array
{
    $raw = file_get_contents("php://input");
    $json = json_decode($raw ?: "", true);
    return is_array($json) ? $json : $_POST;
}

function residentDetails(PDO $pdo, int $residentId): ?array
{
    $stmt = $pdo->prepare(
        "SELECT r.resident_id, r.first_name, r.middle_name, r.last_name, r.suffix,
                r.birth_date, r.birth_place, r.gender, r.civil_status, r.phone_number,
                r.address, r.residing_since, r.email, r.resident_type,
                r.id_file_path, r.proof_file_path, u.account_status
         FROM tbl_residents r
         LEFT JOIN tbl_users u ON u.resident_id = r.resident_id AND u.role = 'resident'
         WHERE r.resident_id = :resident_id LIMIT 1"
    );
    $stmt->execute(["resident_id" => $residentId]);
    return $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
}

function residentGetResponse(PDO $pdo, int $residentId): never
{
    $resident = residentDetails($pdo, $residentId);
    if (!$resident) manageResidentError(404, "Resident not found.");
    $addressParts = splitResidentAddress((string)$resident["address"]);
    $active = $pdo->prepare("SELECT 1 FROM tbl_document_requests WHERE resident_id = :resident_id AND status IN ('pending', 'approved') LIMIT 1");
    $active->execute(["resident_id" => $residentId]);
    $appointments = $pdo->prepare("SELECT 1 FROM tbl_admin_appointments WHERE resident_id = :resident_id AND status IN ('awaiting_proof', 'pending') LIMIT 1");
    $appointments->execute(["resident_id" => $residentId]);
    $resident["full_name"] = manageResidentName($resident);
    $resident["account_status"] = $resident["account_status"] ?: "No account";
    $resident["has_id_document"] = trim((string)$resident["id_file_path"]) !== "";
    $resident["has_proof_document"] = trim((string)$resident["proof_file_path"]) !== "";
    $resident["address_parts"] = $addressParts;
    $resident["address_is_legacy"] = $addressParts === null;
    $resident["editing_locked"] = (bool)$active->fetchColumn();
    $resident["editing_locked_message"] = $resident["editing_locked"] ? RESIDENT_EDIT_LOCK_MESSAGE : "";
    $resident["appointment_identity_locked"] = (bool)$appointments->fetchColumn();
    $resident["version"] = recordVersion($resident);
    unset($resident["id_file_path"], $resident["proof_file_path"]);
    echo json_encode(["success" => true, "resident" => $resident]);
    exit;
}

try {
    $superadmin = requireVerifiedSuperadminAccount($pdo);
    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        $residentId = filter_input(INPUT_GET, "resident_id", FILTER_VALIDATE_INT);
        if (!$residentId || $residentId < 1) manageResidentError(400, "A valid resident ID is required.");
        residentGetResponse($pdo, $residentId);
    }
    if ($_SERVER["REQUEST_METHOD"] !== "POST") manageResidentError(405, "Invalid request method.");

    $body = readResidentBody();
    $residentId = filter_var($body["resident_id"] ?? null, FILTER_VALIDATE_INT);
    $version = trim((string)($body["version"] ?? ""));
    if (!$residentId || $residentId < 1 || !preg_match('/^[a-f0-9]{64}$/', $version)) {
        manageResidentError(400, "Please reload the resident record and try again.");
    }

    $allowed = ["first_name", "middle_name", "last_name", "suffix", "birth_date", "gender", "civil_status", "phone_number", "purok", "house_number", "address", "residing_since", "email", "resident_type"];
    foreach ($body as $field => $value) {
        if (!in_array($field, array_merge($allowed, ["resident_id", "version"]), true)) {
            manageResidentError(400, "Unexpected field submitted.");
        }
        if (!is_scalar($value)) manageResidentError(400, "Please provide valid resident information.");
    }
    foreach ($allowed as $field) {
        if (!array_key_exists($field, $body)) manageResidentError(400, "Please provide all resident fields.", $field);
    }

    $values = [];
    foreach ($allowed as $field) $values[$field] = trim((string)$body[$field]);
    $values["email"] = strtolower($values["email"]);
    foreach (["first_name", "middle_name", "last_name", "suffix", "gender", "civil_status", "phone_number", "purok", "house_number"] as $field) {
        if (($error = validateProfileField($field, $values[$field])) !== null) manageResidentError(400, $error, $field);
    }
    if (strlen($values["address"]) > 255 || str_contains($values["address"], ",")) {
        manageResidentError(400, "Address details must be 255 characters or fewer and cannot contain a comma.", "address");
    }
    if (($error = validateProfileField("email", $values["email"])) !== null) manageResidentError(400, $error, "email");
    if (($error = validDate($values["birth_date"], "date of birth", true)) !== null) manageResidentError(400, $error, "birth_date");
    if (($error = validDate($values["residing_since"], "residing since")) !== null) manageResidentError(400, $error, "residing_since");
    if (new DateTimeImmutable($values["residing_since"]) < new DateTimeImmutable($values["birth_date"])) {
        manageResidentError(400, "Residing since cannot be before the resident's birth date.", "residing_since");
    }
    if (!in_array($values["resident_type"], ["new", "permanent", "temporary", "boarding"], true)) {
        manageResidentError(400, "Please select a valid resident type.", "resident_type");
    }

    $pdo->beginTransaction();
    try {
        $lock = $pdo->prepare("SELECT * FROM tbl_residents WHERE resident_id = :resident_id FOR UPDATE");
        $lock->execute(["resident_id" => $residentId]);
        $current = $lock->fetch(PDO::FETCH_ASSOC);
        if (!$current) throw new RuntimeException("Resident not found.");
        if (!hash_equals(recordVersion($current), $version)) throw new RuntimeException(RESIDENT_CONCURRENCY_MESSAGE);

        if (strcasecmp((string)$current["email"], $values["email"]) !== 0) {
            $residentEmail = $pdo->prepare(
                "SELECT resident_id FROM tbl_residents
                 WHERE LOWER(email) = LOWER(:email) AND resident_id <> :resident_id
                 LIMIT 1 FOR UPDATE"
            );
            $residentEmail->execute(["email" => $values["email"], "resident_id" => $residentId]);
            $pendingEmail = $pdo->prepare(
                "SELECT pending_id FROM tbl_pending_registration
                 WHERE LOWER(email) = LOWER(:email)
                 LIMIT 1 FOR UPDATE"
            );
            $pendingEmail->execute(["email" => $values["email"]]);
            if ($residentEmail->fetchColumn() || $pendingEmail->fetchColumn()) throw new RuntimeException("That email address is already in use.");
        }

        $requestLock = $pdo->prepare("SELECT request_id FROM tbl_document_requests WHERE resident_id = :resident_id AND status IN ('pending', 'approved') FOR UPDATE");
        $requestLock->execute(["resident_id" => $residentId]);
        if ($requestLock->fetchColumn()) throw new RuntimeException(RESIDENT_EDIT_LOCK_MESSAGE);

        $parts = splitResidentAddress((string)$current["address"]);
        if ($parts === null) throw new RuntimeException("The resident's current address format cannot be edited online.");
        $parts["purok"] = $values["purok"];
        $parts["house_number"] = $values["house_number"];
        $parts["_legacy_address_segment"] = $values["address"];
        if (($addressError = validateResidentAddressParts($parts, false)) !== null) {
            throw new RuntimeException($addressError === "The complete address is too long." ? "The complete address is too long. Please shorten the address details." : $addressError);
        }
        $combinedAddress = buildResidentAddress($parts);

        $changes = [];
        foreach (["first_name", "middle_name", "last_name", "suffix", "birth_date", "gender", "civil_status", "phone_number", "residing_since", "email", "resident_type"] as $field) {
            if (normalizedResidentValue($field, $current[$field] ?? "") !== normalizedResidentValue($field, $values[$field])) $changes[$field] = $values[$field];
        }
        $oldParts = splitResidentAddress((string)$current["address"]);
        if (normalizedResidentValue("purok", $oldParts["purok"] ?? "") !== $values["purok"]) $changes["purok"] = $values["purok"];
        if (normalizedResidentValue("house_number", $oldParts["house_number"] ?? "") !== $values["house_number"]) $changes["house_number"] = $values["house_number"];
        if (normalizedResidentValue("address", $oldParts["_legacy_address_segment"] ?? "") !== $values["address"]) $changes["address"] = $values["address"];
        if (!$changes) throw new RuntimeException("No changes were made to this resident record.");

        $appointmentLock = $pdo->prepare("SELECT appointment_id FROM tbl_admin_appointments WHERE resident_id = :resident_id AND status IN ('awaiting_proof', 'pending') FOR UPDATE");
        $appointmentLock->execute(["resident_id" => $residentId]);
        $identityFields = ["first_name", "middle_name", "last_name", "suffix", "birth_date", "residing_since"];
        if ($appointmentLock->fetchColumn() && array_intersect(array_keys($changes), $identityFields)) {
            throw new RuntimeException("Name, birth date, suffix, and residing since cannot be changed while this resident has an awaiting-proof or pending admin appointment.");
        }

        $set = [];
        $params = ["resident_id" => $residentId];
        foreach ($changes as $field => $value) {
            if (in_array($field, ["purok", "house_number", "address"], true)) continue;
            $set[] = "$field = :$field";
            $params[$field] = $value;
        }
        if (isset($changes["purok"]) || isset($changes["house_number"]) || isset($changes["address"])) {
            $set[] = "address = :address";
            $params["address"] = $combinedAddress;
        }
        $update = $pdo->prepare("UPDATE tbl_residents SET " . implode(", ", $set) . " WHERE resident_id = :resident_id");
        $update->execute($params);

        $activity = $pdo->prepare("INSERT INTO tbl_activity_log (user_id, action, target, remarks) VALUES (:user_id, 'resident_edited', :target, :remarks)");
        $activity->execute([
            "user_id" => $superadmin["user_id"],
            "target" => mb_substr(manageResidentName(array_merge($current, $changes)), 0, 100),
            "remarks" => implode(", ", array_keys($changes))
        ]);
        $pdo->commit();
        echo json_encode(["success" => true, "message" => "Resident information updated."]);
    } catch (RuntimeException $exception) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        manageResidentError(409, $exception->getMessage());
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $exception;
    }
} catch (PDOException $exception) {
    error_log("Manage resident error: " . $exception->getMessage());
    manageResidentError(500, "Unable to save resident information.");
} catch (Throwable $exception) {
    error_log("Manage resident error: " . $exception->getMessage());
    manageResidentError(500, "Unable to process resident information.");
}
