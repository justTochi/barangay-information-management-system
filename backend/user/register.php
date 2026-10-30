<?php

/**
 * Resident Registration Backend API
 * Barangay Bonifacio Information Management System (BIMS)
 *
 * Handles:
 * - Real-time AJAX email uniqueness checking (action=check_email)
 * - Multi-step registration submission (action=register)
 * - Email OTP verification (action=verify)
 * - OTP resending (action=resend)
 *
 * Fully compatible with the updated database schema:
 * - Stores combined address into single `address` column
 * - Stores `birth_place`, `resident_type`, and calculated `residing_since`
 * - No references to removed address-part database columns
 */

header("Content-Type: application/json; charset=UTF-8");

session_start();

require_once dirname(__DIR__) . "/config/database.php";
require_once dirname(__DIR__) . "/services/emailVer.php";
require_once dirname(__DIR__) . "/services/emailNoti.php";
require_once dirname(__DIR__) . "/helpers/profile_validation.php";
require_once dirname(__DIR__) . "/helpers/address.php";

/* ==================================================
   1. ONLY ACCEPT POST REQUESTS
================================================== */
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
    $pendingId = (int)($_SESSION["pending_id"] ?? 0);
    if ($pendingId < 1) {
        http_response_code(400);
        echo json_encode(["success" => false, "message" => "No active registration verification session was found."]);
        exit;
    }

    echo json_encode(["success" => true, "message" => "Registration verification remains available until it expires."]);
    exit;
}

if ($action === "resubmission_load") {
    $pendingId = (int)($_SESSION["rejected_pending_id"] ?? 0);
    if ($pendingId < 1) {
        http_response_code(401);
        echo json_encode(["success" => false, "message" => "Your rejected application session has expired. Please log in again."]);
        exit;
    }

    $stmt = $pdo->prepare("SELECT pending_id, first_name, middle_name, last_name, suffix, birth_date, birth_place, gender, civil_status, email, phone_number, address, resident_type, residing_since, proof_file_name, id_file_name, admin_remarks, request_status FROM tbl_pending_registration WHERE pending_id = :pending_id LIMIT 1");
    $stmt->execute(["pending_id" => $pendingId]);
    $application = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$application || $application["request_status"] !== "rejected") {
        http_response_code(409);
        echo json_encode(["success" => false, "message" => "This application is no longer eligible for resubmission."]);
        exit;
    }

    $addressParts = splitResidentAddress((string)$application["address"]);
    $application["address_parts"] = $addressParts ?? [];
    $application["address_is_legacy"] = $addressParts === null;

    echo json_encode(["success" => true, "application" => $application]);
    exit;
}

/* ==================================================
   2. ACTION: CHECK EMAIL AVAILABILITY (AJAX)
================================================== */
if ($action === "check_email" || $action === "check-email") {
    $email = strtolower(trim($_POST["email"] ?? ""));

    if ($email === "" || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        echo json_encode([
            "success" => false,
            "available" => false,
            "message" => "Please enter a valid email address."
        ]);
        exit;
    }

    try {
        // Check existing residents
        $stmt = $pdo->prepare("SELECT resident_id FROM tbl_residents WHERE LOWER(email) = LOWER(:email) LIMIT 1");
        $stmt->execute(["email" => $email]);
        if ($stmt->fetch()) {
            echo json_encode([
                "success" => true,
                "available" => false,
                "message" => "This email is already registered."
            ]);
            exit;
        }

        // Check verified pending registrations
        $stmt = $pdo->prepare("
            SELECT pending_id, email_verified, request_status 
            FROM tbl_pending_registration 
            WHERE LOWER(email) = LOWER(:email) 
            ORDER BY pending_id DESC 
            LIMIT 1
        ");
        $stmt->execute(["email" => $email]);
        $pending = $stmt->fetch(PDO::FETCH_ASSOC);

        if ($pending && (int)$pending["email_verified"] === 1 && $pending["request_status"] === "pending") {
            echo json_encode([
                "success" => true,
                "available" => false,
                "message" => "An application for this email is currently pending administrator approval."
            ]);
            exit;
        }

        echo json_encode([
            "success" => true,
            "available" => true,
            "message" => "Email is available."
        ]);
        exit;
    } catch (PDOException $e) {
        error_log("Check Email Error: " . $e->getMessage());
        echo json_encode([
            "success" => false,
            "available" => true,
            "message" => "Unable to check email at this moment."
        ]);
        exit;
    }
}

/* ==================================================
   3. ACTION: VERIFY OTP
================================================== */
if ($action === "verification_status") {
    $pendingId = (int)($_SESSION["pending_id"] ?? 0);
    if ($pendingId < 1) {
        echo json_encode(["success" => false, "active" => false]);
        exit;
    }

    $pending = $pdo->prepare("SELECT email, email_verified, request_status FROM tbl_pending_registration WHERE pending_id = :pending_id LIMIT 1");
    $pending->execute(["pending_id" => $pendingId]);
    $registration = $pending->fetch(PDO::FETCH_ASSOC);
    $record = $registration ? findLatestVerification($pdo, "registration", $pendingId) : null;
    $active = $registration
        && (int)$registration["email_verified"] === 0
        && $registration["request_status"] === "pending"
        && hasUsableVerificationCode($record, (string)$registration["email"]);
    echo json_encode([
        "success" => true,
        "active" => $active,
        "resend_after_seconds" => $active ? (int)$record["cooldown_remaining"] : 0
    ]);
    exit;
}

if ($action === "verify") {
    $pendingId = $_SESSION["pending_id"] ?? null;
    $code = trim($_POST["code"] ?? "");

    if (!$pendingId) {
        echo json_encode([
            "success" => false,
            "message" => "Registration session not found. Please submit your registration again."
        ]);
        exit;
    }

    if (!preg_match("/^[0-9]{6}$/", $code)) {
        echo json_encode([
            "success" => false,
            "message" => "Please enter the 6-digit verification code."
        ]);
        exit;
    }

    $result = verifyCode($pdo, $pendingId, $code);
    echo json_encode($result);
    exit;
}

/* ==================================================
   4. ACTION: RESEND OTP
================================================== */
if ($action === "resend") {
    $pendingId = $_SESSION["pending_id"] ?? null;

    if (!$pendingId) {
        echo json_encode([
            "success" => false,
            "message" => "Registration session not found. Please submit your registration again."
        ]);
        exit;
    }

    $result = resendVerificationCode($pdo, $pendingId);
    if (!$result["success"] && isset($result["status"])) {
        http_response_code((int) $result["status"]);
    }
    echo json_encode($result);
    exit;
}

/* ==================================================
   5. ACTION: REGISTER (FINAL SUBMISSION)
================================================== */
if ($action !== "register" && $action !== "resubmit") {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Invalid registration action."
    ]);
    exit;
}

$isResubmission = $action === "resubmit";
$resubmissionPending = null;

if ($isResubmission) {
    $pendingId = (int)($_SESSION["rejected_pending_id"] ?? 0);
    if ($pendingId < 1) {
        http_response_code(401);
        echo json_encode(["success" => false, "message" => "Your rejected application session has expired. Please log in again."]);
        exit;
    }

    $stmt = $pdo->prepare("SELECT * FROM tbl_pending_registration WHERE pending_id = :pending_id FOR UPDATE");
    $stmt->execute(["pending_id" => $pendingId]);
    $resubmissionPending = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$resubmissionPending || $resubmissionPending["request_status"] !== "rejected") {
        http_response_code(409);
        echo json_encode(["success" => false, "message" => "This application is no longer eligible for resubmission."]);
        exit;
    }
}

// 5.1 Extract and normalize input fields (supports snake_case and kebab-case)
$firstName   = trim($_POST["first_name"] ?? $_POST["first-name"] ?? "");
$middleName  = trim($_POST["middle_name"] ?? $_POST["middle-name"] ?? "");
$lastName    = trim($_POST["last_name"] ?? $_POST["last-name"] ?? "");
$suffix      = trim($_POST["suffix"] ?? "");

$birthDate   = trim($_POST["birth_date"] ?? $_POST["birth-date"] ?? "");
$birthProvince = trim($_POST["birth_province"] ?? $_POST["birth-province"] ?? "");
$birthCity     = trim($_POST["birth_city"] ?? $_POST["birth-city"] ?? "");
$birthPlace    = trim($_POST["birth_place"] ?? $_POST["birth-place"] ?? "");

if ($birthCity !== "" && $birthProvince !== "") {
    // Validate that city belongs to province using local PSGC datasets
    $dataDir = dirname(__DIR__) . "/data/psgc";
    $provFile = "$dataDir/provinces_by_region.json";
    $cityFile = "$dataDir/cities_by_province.json";

    $resolvedProvCode = $birthProvince;
    $resolvedProvName = $birthProvince;

    if (file_exists($provFile)) {
        $provsByReg = json_decode(file_get_contents($provFile), true) ?: [];
        foreach ($provsByReg as $regCode => $pList) {
            foreach ($pList as $p) {
                if (strcasecmp($p["code"], $birthProvince) === 0) {
                    $resolvedProvName = $p["name"];
                    $resolvedProvCode = $p["code"];
                    break 2;
                }
                if (strcasecmp($p["name"], $birthProvince) === 0) {
                    $resolvedProvName = $p["name"];
                    $resolvedProvCode = $p["code"];
                    break 2;
                }
            }
        }
    }

    $isValidBirthCity = false;
    $resolvedCityName = $birthCity;
    if (file_exists($cityFile)) {
        $citiesByProv = json_decode(file_get_contents($cityFile), true) ?: [];
        $cityList = $citiesByProv[$resolvedProvCode] ?? [];
        foreach ($cityList as $c) {
            if (strcasecmp($c["code"], $birthCity) === 0 || strcasecmp($c["name"], $birthCity) === 0) {
                $isValidBirthCity = true;
                $resolvedCityName = $c["name"];
                break;
            }
        }
    }

    if (!$isValidBirthCity) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Selected birthplace city does not belong to the selected province."
        ]);
        exit;
    }

    $birthPlace = $resolvedCityName . ", " . $resolvedProvName;
}

$gender      = trim($_POST["gender"] ?? "");

$civilStatus = trim($_POST["civil_status"] ?? $_POST["civil-status"] ?? "");
$phoneNumber = trim($_POST["phone_number"] ?? $_POST["phone"] ?? $_POST["phone-number"] ?? "");

$country     = trim($_POST["country"] ?? "Philippines");
$region      = trim($_POST["region"] ?? "");
$province    = trim($_POST["province"] ?? "");
$cityMun     = trim($_POST["city_municipality"] ?? $_POST["city-municipality"] ?? "");
$zipCode     = trim($_POST["zip_code"] ?? $_POST["zip-code"] ?? "");

$barangay    = trim($_POST["barangay"] ?? "");
$purok       = trim($_POST["purok"] ?? "");
$houseNumber = trim($_POST["house_number"] ?? $_POST["house-number"] ?? "");

$residentType   = strtolower(trim($_POST["resident_type"] ?? $_POST["resident-type"] ?? ""));
$rawYearsLived  = isset($_POST["years_lived"]) ? trim((string)$_POST["years_lived"]) : (isset($_POST["years-lived"]) ? trim((string)$_POST["years-lived"]) : null);
$rawMonthsLived = isset($_POST["months_lived"]) ? trim((string)$_POST["months_lived"]) : (isset($_POST["months-lived"]) ? trim((string)$_POST["months-lived"]) : null);

if ($rawYearsLived === null || $rawYearsLived === "") {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Please enter the number of years lived in the barangay."
    ]);
    exit;
}

if (!preg_match("/^\d+$/", $rawYearsLived)) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Years lived must be a non-negative whole number."
    ]);
    exit;
}

$yearsLived = (int)$rawYearsLived;
if ($yearsLived < 0 || $yearsLived > 120) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Years lived must be between 0 and 120."
    ]);
    exit;
}

if ($rawMonthsLived === null || $rawMonthsLived === "") {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Please select additional months lived in the barangay."
    ]);
    exit;
}

if (!preg_match("/^\d+$/", $rawMonthsLived)) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Additional months lived must be a non-negative whole number between 0 and 11."
    ]);
    exit;
}

$monthsLived = (int)$rawMonthsLived;
if ($monthsLived < 0 || $monthsLived > 11) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Additional months lived must be between 0 and 11."
    ]);
    exit;
}

$email           = strtolower(trim($_POST["email"] ?? ""));
$password        = $_POST["password"] ?? "";
$confirmPassword = $_POST["confirm_password"] ?? $_POST["confirm-password"] ?? "";

if ($isResubmission) {
    $email = strtolower($resubmissionPending["email"]);
    $password = "";
    $confirmPassword = "";
}

// Map resident type labels to schema enum ('new', 'permanent', 'temporary', 'boarding')
$residentTypeMissing = $residentType === "";
$validResidentTypes = [
    "permanent" => "permanent",
    "permanent resident" => "permanent",
    "temporary" => "temporary",
    "temporary resident" => "temporary",
    "boarding" => "boarding",
    "boarding / renter" => "boarding",
    "renter" => "boarding",
    "other" => "new",
    "new" => "new",
    "new resident" => "new"
];
$residentType = $validResidentTypes[$residentType] ?? "permanent";

// 5.2 Server-side validation
if (
    $firstName === "" ||
    $lastName === "" ||
    $birthDate === "" ||
    $birthPlace === "" ||
    $gender === "" ||
    $civilStatus === "" ||
    $phoneNumber === "" ||
    $province === "" ||
    $cityMun === "" ||
    $zipCode === "" ||
    $barangay === "" ||
    $residentTypeMissing ||
    $purok === "" ||
    $houseNumber === "" ||
    $email === "" ||
    (!$isResubmission && $password === "")
) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Please complete all required fields."
    ]);
    exit;
}

if (!in_array(strtolower($gender), array_map("strtolower", residentGenderOptions()), true)) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Please select a valid gender."
    ]);
    exit;
}

$addressError = validateResidentAddressParts([
    "country" => $country,
    "region" => $region,
    "province" => $province,
    "city_municipality" => $cityMun,
    "barangay" => $barangay,
    "zip_code" => $zipCode,
    "purok" => $purok,
    "house_number" => $houseNumber
]);
if ($addressError !== null) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => $addressError
    ]);
    exit;
}

if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Please provide a valid email address."
    ]);
    exit;
}

if (!preg_match("/^09[0-9]{9}$/", $phoneNumber)) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Please provide a valid 11-digit Philippine mobile number starting with 09."
    ]);
    exit;
}

if (!$isResubmission && ($passwordError = validatePasswordRules($password)) !== null) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => $passwordError
    ]);
    exit;
}

if (!$isResubmission && $password !== $confirmPassword) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Passwords do not match."
    ]);
    exit;
}

// Validate birth date
$birthDateObj = DateTime::createFromFormat("Y-m-d", $birthDate);
$today = new DateTime();
$minBirthDate = new DateTime("1906-08-22");

if (!$birthDateObj || $birthDateObj->format("Y-m-d") !== $birthDate || $birthDateObj > $today || $birthDateObj < $minBirthDate) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Please enter a valid date of birth."
    ]);
    exit;
}

// 5.3 Calculate `residing_since` date from years and months lived
$residingDateObj = clone $today;
if ($yearsLived > 0) {
    $residingDateObj->modify("-{$yearsLived} years");
}
if ($monthsLived > 0) {
    $residingDateObj->modify("-{$monthsLived} months");
}
if ($residingDateObj < $birthDateObj) {
    $residingDateObj = clone $birthDateObj;
}
$residingSince = $residingDateObj->format("Y-m-d");

// 5.4 Combine address parts into the shared readable address format.
$combinedAddress = buildResidentAddress([
    "country" => $country,
    "region" => $region,
    "province" => $province,
    "city_municipality" => $cityMun,
    "barangay" => $barangay,
    "zip_code" => $zipCode,
    "purok" => $purok,
    "house_number" => $houseNumber
]);

// 5.5 File upload helpers
const ALLOWED_FILE_TYPES = [
    "image/jpeg"      => "jpg",
    "image/png"       => "png",
    "image/webp"      => "webp"
];

function hasUpload($file) {
    return is_array($file) && isset($file["error"]) && $file["error"] !== UPLOAD_ERR_NO_FILE;
}

function detectMimeType($file) {
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    if (!$finfo) return false;
    $mime = finfo_file($finfo, $file["tmp_name"]);
    finfo_close($finfo);
    return $mime;
}

function validateUploadedFile($file, $docName) {
    if ($file["error"] !== UPLOAD_ERR_OK) {
        return "$docName could not be uploaded.";
    }
    if ($file["size"] > 5 * 1024 * 1024) {
        return "$docName must not exceed 5MB.";
    }
    $mime = detectMimeType($file);
    if ($mime === false || !array_key_exists($mime, ALLOWED_FILE_TYPES)) {
        return "$docName must be a valid PNG, JPG, JPEG, or WEBP image file.";
    }
    return null;
}

function generateFileName($file) {
    $mime = detectMimeType($file);
    $ext = ALLOWED_FILE_TYPES[$mime] ?? "bin";
    return bin2hex(random_bytes(16)) . "." . $ext;
}

// 5.6 Authoritative duplicate email checks
$stmt = $pdo->prepare("SELECT resident_id FROM tbl_residents WHERE LOWER(email) = LOWER(:email) LIMIT 1");
$stmt->execute(["email" => $email]);
if ($stmt->fetch()) {
    http_response_code(409);
    echo json_encode([
        "success" => false,
        "message" => "This email is already registered."
    ]);
    exit;
}

$stmt = $pdo->prepare("
    SELECT * FROM tbl_pending_registration 
    WHERE LOWER(email) = LOWER(:email) 
    ORDER BY pending_id DESC 
    LIMIT 1
");
$stmt->execute(["email" => $email]);
$existingPending = $stmt->fetch(PDO::FETCH_ASSOC);

if ($isResubmission && (!$existingPending || (int)$existingPending["pending_id"] !== (int)$resubmissionPending["pending_id"] || $existingPending["request_status"] !== "rejected")) {
    http_response_code(409);
    echo json_encode(["success" => false, "message" => "This application is no longer eligible for resubmission."]);
    exit;
}

if ($existingPending && (int)$existingPending["email_verified"] === 1 && $existingPending["request_status"] === "pending") {
    http_response_code(409);
    echo json_encode([
        "success" => false,
        "message" => "Your email has already been verified. Please wait for administrator approval."
    ]);
    exit;
}

// 5.7 Document upload checks
$proofFile = $_FILES["proof_of_residency"] ?? $_FILES["proof-of-residency"] ?? null;
$idFile    = $_FILES["valid_id"] ?? $_FILES["identification-card"] ?? null;

$hasProof = hasUpload($proofFile);
$hasId    = hasUpload($idFile);

$hasEffectiveProof = $hasProof || (!empty($existingPending["proof_file_path"]));
$hasEffectiveId    = $hasId || (!empty($existingPending["id_file_path"]));

if (!$hasEffectiveProof) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Please upload your Proof of Residency."
    ]);
    exit;
}

if (!$hasEffectiveId) {
    http_response_code(400);
    echo json_encode([
        "success" => false,
        "message" => "Please upload your Valid ID."
    ]);
    exit;
}

if ($hasProof) {
    $proofErr = validateUploadedFile($proofFile, "Proof of Residency");
    if ($proofErr !== null) {
        http_response_code(400);
        echo json_encode(["success" => false, "message" => $proofErr]);
        exit;
    }
}

if ($hasId) {
    $idErr = validateUploadedFile($idFile, "Valid ID");
    if ($idErr !== null) {
        http_response_code(400);
        echo json_encode(["success" => false, "message" => $idErr]);
        exit;
    }
}

// 5.7 Prepare storage & filenames
$uploadDir = dirname(__DIR__) . "/uploads/pending/";
if (!is_dir($uploadDir)) {
    if (!mkdir($uploadDir, 0755, true)) {
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Server storage error: unable to create upload directory."
        ]);
        exit;
    }
}

$proofFileName = null;
$proofFilePath = null;
$idFileName    = null;
$idFilePath    = null;

if ($hasProof) {
    $proofFileName = generateFileName($proofFile);
    $proofFilePath = $uploadDir . $proofFileName;
}

if ($hasId) {
    $idFileName = generateFileName($idFile);
    $idFilePath = $uploadDir . $idFileName;
}

$hashedPassword = $isResubmission ? $existingPending["password"] : password_hash($password, PASSWORD_DEFAULT);
$oldFilesToDelete = [];

// 5.8 Database transaction
try {
    $pdo->beginTransaction();

    if ($existingPending) {
        // Update existing unverified registration
        if ($hasProof && !empty($existingPending["proof_file_path"])) {
            $oldFilesToDelete[] = dirname(__DIR__) . "/" . ltrim($existingPending["proof_file_path"], "/\\");
        }
        if ($hasId && !empty($existingPending["id_file_path"])) {
            $oldFilesToDelete[] = dirname(__DIR__) . "/" . ltrim($existingPending["id_file_path"], "/\\");
        }

        $newProofName = $hasProof ? ($proofFile["name"] ?? "proof_of_residency") : $existingPending["proof_file_name"];
        $newProofPath = $hasProof ? "uploads/pending/" . $proofFileName : $existingPending["proof_file_path"];
        $newIdName    = $hasId ? ($idFile["name"] ?? "valid_id") : $existingPending["id_file_name"];
        $newIdPath    = $hasId ? "uploads/pending/" . $idFileName : $existingPending["id_file_path"];

        $updateStmt = $pdo->prepare("
            UPDATE tbl_pending_registration
            SET
                first_name = :first_name,
                middle_name = :middle_name,
                last_name = :last_name,
                suffix = :suffix,
                birth_date = :birth_date,
                birth_place = :birth_place,
                gender = :gender,
                civil_status = :civil_status,
                phone_number = :phone_number,
                address = :address,
                password = :password,
                resident_type = :resident_type,
                residing_since = :residing_since,
                proof_file_name = :proof_file_name,
                proof_file_path = :proof_file_path,
                id_file_name = :id_file_name,
                id_file_path = :id_file_path,
                email_verified = :email_verified,
                email_verified_at = :email_verified_at,
                request_status = 'pending',
                admin_remarks = NULL,
                resubmitted_at = NOW()
            WHERE pending_id = :pending_id
              AND request_status = 'rejected'
        ");

        $updateStmt->execute([
            "first_name"      => $firstName,
            "middle_name"     => $middleName !== "" ? $middleName : null,
            "last_name"       => $lastName,
            "suffix"          => $suffix !== "" ? $suffix : null,
            "birth_date"      => $birthDate,
            "birth_place"     => $birthPlace,
            "gender"          => $gender,
            "civil_status"    => $civilStatus,
            "phone_number"    => $phoneNumber,
            "address"         => $combinedAddress,
            "password"        => $hashedPassword,
            "resident_type"   => $residentType,
            "residing_since"  => $residingSince,
            "proof_file_name" => $newProofName,
            "proof_file_path" => $newProofPath,
            "id_file_name"    => $newIdName,
            "id_file_path"    => $newIdPath,
            "pending_id"      => $existingPending["pending_id"],
            "email_verified"  => $isResubmission ? $existingPending["email_verified"] : 0,
            "email_verified_at" => $isResubmission ? $existingPending["email_verified_at"] : null
        ]);

        if ($isResubmission && $updateStmt->rowCount() !== 1) {
            throw new Exception("This application was already resubmitted or reviewed.");
        }

        $pendingId = (int)$existingPending["pending_id"];
    } else {
        // Insert brand new pending registration
        $insertStmt = $pdo->prepare("
            INSERT INTO tbl_pending_registration (
                first_name, middle_name, last_name, suffix,
                birth_date, birth_place, gender, civil_status,
                email, phone_number, address, password,
                resident_type, residing_since,
                proof_file_name, proof_file_path,
                id_file_name, id_file_path,
                email_verified, request_status
            ) VALUES (
                :first_name, :middle_name, :last_name, :suffix,
                :birth_date, :birth_place, :gender, :civil_status,
                :email, :phone_number, :address, :password,
                :resident_type, :residing_since,
                :proof_file_name, :proof_file_path,
                :id_file_name, :id_file_path,
                0, 'pending'
            )
        ");

        $insertStmt->execute([
            "first_name"      => $firstName,
            "middle_name"     => $middleName !== "" ? $middleName : null,
            "last_name"       => $lastName,
            "suffix"          => $suffix !== "" ? $suffix : null,
            "birth_date"      => $birthDate,
            "birth_place"     => $birthPlace,
            "gender"          => $gender,
            "civil_status"    => $civilStatus,
            "email"           => $email,
            "phone_number"    => $phoneNumber,
            "address"         => $combinedAddress,
            "password"        => $hashedPassword,
            "resident_type"   => $residentType,
            "residing_since"  => $residingSince,
            "proof_file_name" => $hasProof ? ($proofFile["name"] ?? "proof_of_residency") : null,
            "proof_file_path" => $hasProof ? "uploads/pending/" . $proofFileName : null,
            "id_file_name"    => $hasId ? ($idFile["name"] ?? "valid_id") : null,
            "id_file_path"    => $hasId ? "uploads/pending/" . $idFileName : null
        ]);

        $pendingId = (int)$pdo->lastInsertId();
    }

    // Move uploaded files to destination
    if ($hasProof) {
        if (!move_uploaded_file($proofFile["tmp_name"], $proofFilePath)) {
            throw new Exception("Failed to save proof of residency file.");
        }
    }

    if ($hasId) {
        if (!move_uploaded_file($idFile["tmp_name"], $idFilePath)) {
            throw new Exception("Failed to save valid identification card file.");
        }
    }

    if (!$isResubmission) {
        $_SESSION["pending_id"] = $pendingId;
        $otpResult = createVerificationCode($pdo, $pendingId, $email);
        if (!$otpResult["success"]) {
            if (isset($otpResult["status"])) {
                http_response_code((int)$otpResult["status"]);
            }
            throw new Exception("Unable to send verification code. Please check email service configuration.");
        }
    }

    $pdo->commit();

    // Clean up replaced files after successful commit
    foreach ($oldFilesToDelete as $oldFile) {
        if (file_exists($oldFile)) {
            unlink($oldFile);
        }
    }

    $_SESSION["pending_id"] = $pendingId;
    if ($isResubmission) {
        unset($_SESSION["rejected_pending_id"], $_SESSION["rejected_email"]);
        $notificationSent = sendRegistrationResubmittedEmail($email, $firstName);
        echo json_encode([
            "success" => true,
            "message" => $notificationSent
                ? "Your corrected application was resubmitted successfully and is pending review."
                : "Your corrected application was resubmitted successfully and is pending review. Email notification could not be delivered."
        ]);
        exit;
    }

    echo json_encode([
        "success" => true,
        "message" => !empty($otpResult["existing"])
            ? "Registration submitted successfully. Enter the verification code already sent to your email."
            : "Registration submitted successfully. A 6-digit verification code has been sent to your email.",
        "resend_after_seconds" => $otpResult["resend_after_seconds"] ?? VERIFICATION_COOLDOWN_SECONDS,
        "verification_existing" => !empty($otpResult["existing"])
    ]);
    exit;

} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    // Clean up newly uploaded files on failure
    if ($proofFilePath && file_exists($proofFilePath)) {
        unlink($proofFilePath);
    }
    if ($idFilePath && file_exists($idFilePath)) {
        unlink($idFilePath);
    }
    if (!$isResubmission) {
        unset($_SESSION["pending_id"]);
    }

    error_log("Registration Submission Error: " . $e->getMessage());

    http_response_code(500);
    echo json_encode([
        "success" => false,
        "message" => "Registration submission failed. Please try again later."
    ]);
    exit;
}
