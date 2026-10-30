<?php

/**
 * Admin Resident Verification API
 * Barangay Bonifacio Information Management System (BIMS)
 *
 * Handles:
 * - Listing pending resident registrations (action=list)
 * - Viewing detailed applicant information (action=view)
 * - Secure inline document preview (action=document)
 * - Approving registrations with two-table transactional insert (action=approve)
 * - Rejecting registrations with reason recording (action=reject)
 *
 * Security & Integrity:
 * - Strictly checks administrator session
 * - Prevents administrators from approving or rejecting their own registration
 * - Implements atomic transactions for user and resident creation
 * - Tracks `reviewed_by` and `reviewed_at`
 * - Uses updated database schema without references to removed columns
 */

header("Content-Type: application/json; charset=UTF-8");

session_start();

require_once dirname(__DIR__) . "/config/database.php";
require_once dirname(__DIR__) . "/helpers/resident_access.php";
require_once dirname(__DIR__) . "/services/emailNoti.php";

/* ==================================================
   1. ADMINISTRATOR ACCESS CONTROL GUARD
================================================== */
if (
    !isset($_SESSION["user_id"]) ||
    !isset($_SESSION["role"]) ||
    !in_array($_SESSION["role"], ["admin", "superadmin"], true)
) {
    http_response_code(403);
    echo json_encode([
        "success" => false,
        "message" => "Administrator access required."
    ]);
    exit;
}

$adminId = (int)$_SESSION["user_id"];
requireVerifiedAdminAccount($pdo);
$action  = $_GET["action"] ?? $_POST["action"] ?? "";

/* ==================================================
   2. ACTION: LIST PENDING APPLICATIONS
================================================== */
if ($action === "list") {
    try {
        $stmt = $pdo->prepare(
            "SELECT
                pending_id,
                first_name,
                middle_name,
                last_name,
                suffix,
                email,
                created_at,
                request_status,
                resubmitted_at
             FROM tbl_pending_registration
             WHERE request_status = 'pending'
             ORDER BY created_at DESC"
        );
        $stmt->execute();

        echo json_encode([
            "success" => true,
            "applications" => $stmt->fetchAll(PDO::FETCH_ASSOC)
        ]);
        exit;
    } catch (PDOException $e) {
        error_log("Pending Application List Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to load resident applications."
        ]);
        exit;
    }
}

/* ==================================================
   3. ACTION: VIEW RESIDENT APPLICATION DETAILS
================================================== */
if ($action === "view") {
    $pendingId = filter_input(INPUT_GET, "pending_id", FILTER_VALIDATE_INT)
        ?: filter_var($_GET["pending_id"] ?? null, FILTER_VALIDATE_INT);

    if (!$pendingId) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Invalid application ID."
        ]);
        exit;
    }

    try {
        $stmt = $pdo->prepare(
            "SELECT
                pending_id,
                first_name,
                middle_name,
                last_name,
                suffix,
                birth_date,
                birth_place,
                gender,
                civil_status,
                email,
                phone_number,
                address,
                resident_type,
                residing_since,
                proof_file_name,
                proof_file_path,
                id_file_name,
                id_file_path,
                email_verified,
                email_verified_at,
                request_status,
                created_at,
                resubmitted_at,
                admin_remarks,
                reviewed_by,
                reviewed_at
             FROM tbl_pending_registration
             WHERE pending_id = :pending_id
             LIMIT 1"
        );
        $stmt->execute(["pending_id" => $pendingId]);
        $application = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$application) {
            http_response_code(404);
            echo json_encode([
                "success" => false,
                "message" => "Resident application not found."
            ]);
            exit;
        }

        if ($application["request_status"] !== "pending") {
            http_response_code(403);
            echo json_encode([
                "success" => false,
                "message" => "This application is no longer pending."
            ]);
            exit;
        }

        $historyStmt = $pdo->prepare(
            "SELECT h.status, h.remarks, h.reviewed_at, r.first_name, r.last_name
             FROM tbl_registration_review_history h
             LEFT JOIN tbl_users u ON u.user_id = h.reviewed_by LEFT JOIN tbl_residents r ON r.resident_id = u.resident_id
             WHERE h.pending_id = :pending_id
             ORDER BY h.reviewed_at DESC"
        );
        $historyStmt->execute(["pending_id" => $pendingId]);
        $application["review_history"] = $historyStmt->fetchAll(PDO::FETCH_ASSOC);

        echo json_encode([
            "success" => true,
            "application" => $application
        ]);
        exit;
    } catch (PDOException $e) {
        error_log("Resident View Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to load resident information."
        ]);
        exit;
    }
}

/* ==================================================
   4. ACTION: STREAM UPLOADED DOCUMENT
================================================== */
if ($action === "document") {
    $pendingId = filter_input(INPUT_GET, "pending_id", FILTER_VALIDATE_INT);
    $type = $_GET["type"] ?? "";

    if (!$pendingId || ($type !== "proof" && $type !== "id")) {
        http_response_code(400);
        exit;
    }

    try {
        $stmt = $pdo->prepare(
            "SELECT proof_file_name, proof_file_path, id_file_name, id_file_path, request_status
             FROM tbl_pending_registration
             WHERE pending_id = :pending_id
             LIMIT 1"
        );
        $stmt->execute(["pending_id" => $pendingId]);
        $application = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$application) {
            http_response_code(404);
            exit;
        }

        $filePath = $type === "proof" ? $application["proof_file_path"] : $application["id_file_path"];

        if (!$filePath || trim($filePath) === "") {
            http_response_code(404);
            exit;
        }

        $uploadRoot = realpath(__DIR__ . "/../uploads");
        $fullPath = realpath(__DIR__ . "/../" . ltrim($filePath, "/\\"));

        if (
            !$uploadRoot ||
            !$fullPath ||
            !str_starts_with($fullPath, $uploadRoot . DIRECTORY_SEPARATOR) ||
            !is_file($fullPath)
        ) {
            http_response_code(404);
            exit;
        }

        $mimeType = (new finfo(FILEINFO_MIME_TYPE))->file($fullPath);
        $allowedTypes = ["image/jpeg", "image/png", "image/webp"];

        if (!in_array($mimeType, $allowedTypes, true)) {
            http_response_code(415);
            echo json_encode([
                "success" => false,
                "message" => "Unsupported file type. Only JPG, PNG and WebP images are allowed."
            ]);
            exit;
        }

        header("Content-Type: " . $mimeType);
        header("Content-Length: " . filesize($fullPath));
        header("X-Content-Type-Options: nosniff");
        header("Content-Disposition: inline; filename=\"document-" . $pendingId . ".image\"");
        readfile($fullPath);
        exit;
    } catch (Exception $e) {
        error_log("Document View Error: " . $e->getMessage());
        http_response_code(500);
        exit;
    }
}

/* ==================================================
   5. ACTION: APPROVE APPLICATION
================================================== */
if ($action === "approve" && $_SERVER["REQUEST_METHOD"] === "POST") {
    $pendingId = filter_input(INPUT_POST, "pending_id", FILTER_VALIDATE_INT)
        ?: filter_var($_POST["pending_id"] ?? null, FILTER_VALIDATE_INT);

    if (!$pendingId) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Invalid application ID."
        ]);
        exit;
    }

    try {
        $pdo->beginTransaction();

        $stmt = $pdo->prepare(
            "SELECT * FROM tbl_pending_registration
             WHERE pending_id = :pending_id
             AND request_status = 'pending'
             LIMIT 1
             FOR UPDATE"
        );
        $stmt->execute(["pending_id" => $pendingId]);
        $pending = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$pending) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode([
                "success" => false,
                "message" => "Application not found or already processed."
            ]);
            exit;
        }

        // Prevent administrator from processing their own registration
        $adminStmt = $pdo->prepare("SELECT email FROM tbl_residents WHERE resident_id = (SELECT resident_id FROM tbl_users WHERE user_id = :admin_id) LIMIT 1");
        $adminStmt->execute(["admin_id" => $adminId]);
        $adminResident = $adminStmt->fetch(PDO::FETCH_ASSOC);
        $adminEmail = strtolower($adminResident["email"] ?? "");

        if (strtolower($pending["email"]) === $adminEmail) {
            $pdo->rollBack();
            http_response_code(403);
            echo json_encode([
                "success" => false,
                "message" => "Administrators cannot approve their own registration."
            ]);
            exit;
        }

        // Prevent duplicate resident email
        $dupStmt = $pdo->prepare("SELECT resident_id FROM tbl_residents WHERE LOWER(email) = LOWER(:email) LIMIT 1");
        $dupStmt->execute(["email" => $pending["email"]]);
        if ($dupStmt->fetch()) {
            $pdo->rollBack();
            http_response_code(409);
            echo json_encode([
                "success" => false,
                "message" => "A registered resident with this email address already exists."
            ]);
            exit;
        }

        // 1. Insert into tbl_residents first (registration approval order)
        $resStmt = $pdo->prepare("
            INSERT INTO tbl_residents (
                first_name, middle_name, last_name, suffix,
                birth_date, birth_place, gender, civil_status,
                email, phone_number, address,
                proof_file_name, proof_file_path, id_file_name, id_file_path,
                resident_type, residing_since
            ) VALUES (
                :first_name, :middle_name, :last_name, :suffix,
                :birth_date, :birth_place, :gender, :civil_status,
                :email, :phone_number, :address,
                :proof_file_name, :proof_file_path, :id_file_name, :id_file_path,
                :resident_type, :residing_since
            )
        ");
        $resStmt->execute([
            "first_name"      => $pending["first_name"],
            "middle_name"     => $pending["middle_name"],
            "last_name"       => $pending["last_name"],
            "suffix"          => $pending["suffix"],
            "birth_date"      => $pending["birth_date"],
            "birth_place"     => $pending["birth_place"],
            "gender"          => $pending["gender"],
            "civil_status"    => $pending["civil_status"],
            "email"           => $pending["email"],
            "phone_number"    => $pending["phone_number"],
            "address"         => $pending["address"],
            "proof_file_name" => $pending["proof_file_name"],
            "proof_file_path" => $pending["proof_file_path"],
            "id_file_name"    => $pending["id_file_name"],
            "id_file_path"    => $pending["id_file_path"],
            "resident_type"   => $pending["resident_type"] ?? "permanent",
            "residing_since"  => $pending["residing_since"]
        ]);

        $newResidentId = (int)$pdo->lastInsertId();

        // 2. Insert into tbl_users with the new resident_id
        $userStmt = $pdo->prepare("
            INSERT INTO tbl_users (resident_id, password, role, account_status)
            VALUES (:resident_id, :password, 'resident', 'verified')
        ");
        $userStmt->execute([
            "resident_id" => $newResidentId,
            "password"    => $pending["password"]
        ]);

        $historyStmt = $pdo->prepare(
            "INSERT INTO tbl_registration_review_history
                (pending_id, status, remarks, reviewed_by, reviewed_at)
             VALUES (:pending_id, 'approved', NULL, :reviewed_by, NOW())"
        );
        $historyStmt->execute([
            "pending_id" => $pendingId,
            "reviewed_by" => $adminId
        ]);

        // 3. Remove the approved pending record only after user, resident, and audit writes succeed.
        $deleteStmt = $pdo->prepare(
            "DELETE FROM tbl_pending_registration
             WHERE pending_id = :pending_id
               AND request_status = 'pending'"
        );
        $deleteStmt->execute(["pending_id" => $pendingId]);
        if ($deleteStmt->rowCount() !== 1) {
            throw new RuntimeException("Pending registration could not be finalized.");
        }

        $pdo->commit();

        // 4. Send email notification (gracefully handled)
        sendRegistrationApprovedEmail($pending["email"], $pending["first_name"]);

        echo json_encode([
            "success" => true,
            "message" => "Resident application verified successfully."
        ]);
        exit;

    } catch (Exception $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }

        error_log("Approve Resident Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to approve resident application."
        ]);
        exit;
    }
}

/* ==================================================
   6. ACTION: REJECT APPLICATION
================================================== */
if ($action === "reject" && $_SERVER["REQUEST_METHOD"] === "POST") {
    $pendingId = filter_input(INPUT_POST, "pending_id", FILTER_VALIDATE_INT)
        ?: filter_var($_POST["pending_id"] ?? null, FILTER_VALIDATE_INT);
    $adminRemarks = trim($_POST["admin_remarks"] ?? "");

    if (!$pendingId) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Invalid application ID."
        ]);
        exit;
    }

    if ($adminRemarks === "") {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Please provide a reason for rejection."
        ]);
        exit;
    }

    if (strlen($adminRemarks) > 500) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Rejection remarks are too long (maximum 500 characters)."
        ]);
        exit;
    }

    try {
        $stmt = $pdo->prepare(
            "SELECT pending_id, email, first_name
             FROM tbl_pending_registration
             WHERE pending_id = :pending_id
             AND request_status = 'pending'
             LIMIT 1"
        );
        $stmt->execute(["pending_id" => $pendingId]);
        $application = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$application) {
            http_response_code(404);
            echo json_encode([
                "success" => false,
                "message" => "Application not found or already processed."
            ]);
            exit;
        }

        // Prevent self-review
        $adminStmt = $pdo->prepare("SELECT email FROM tbl_residents WHERE resident_id = (SELECT resident_id FROM tbl_users WHERE user_id = :admin_id) LIMIT 1");
        $adminStmt->execute(["admin_id" => $adminId]);
        $adminResident = $adminStmt->fetch(PDO::FETCH_ASSOC);
        $adminEmail = strtolower($adminResident["email"] ?? "");

        if (strtolower($application["email"]) === $adminEmail) {
            http_response_code(403);
            echo json_encode([
                "success" => false,
                "message" => "Administrators cannot reject their own registration."
            ]);
            exit;
        }

        $pdo->beginTransaction();

        // Preserve each review decision before updating the current application state.
        $historyStmt = $pdo->prepare(
            "INSERT INTO tbl_registration_review_history
                (pending_id, status, remarks, reviewed_by, reviewed_at)
             VALUES (:pending_id, 'rejected', :remarks, :reviewed_by, NOW())"
        );
        $historyStmt->execute([
            "pending_id" => $pendingId,
            "remarks" => $adminRemarks,
            "reviewed_by" => $adminId
        ]);

        // Update rejection status with metadata
        $stmt = $pdo->prepare(
            "UPDATE tbl_pending_registration
             SET request_status = 'rejected',
                 admin_remarks = :admin_remarks,
                 reviewed_by = :reviewed_by,
                 reviewed_at = NOW()
             WHERE pending_id = :pending_id"
        );
        $stmt->execute([
            "admin_remarks" => $adminRemarks,
            "reviewed_by"   => $adminId,
            "pending_id"    => $pendingId
        ]);

        $pdo->commit();

        // Send email notification
        sendRegistrationRejectedEmail(
            $application["email"],
            $application["first_name"],
            $adminRemarks
        );

        echo json_encode([
            "success" => true,
            "message" => "Resident application rejected."
        ]);
        exit;

    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log("Reject Application Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to reject the application."
        ]);
        exit;
    }
}

/* ==================================================
   7. INVALID ACTION
================================================== */
http_response_code(400);
echo json_encode([
    "success" => false,
    "message" => "Invalid action requested."
]);
exit;
