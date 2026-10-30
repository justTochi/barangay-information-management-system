 <?php

/**
 * Admin Document Request & Request History API
 * Barangay Bonifacio Information Management System (BIMS)
 *
 * Handles:
 * - Listing all document requests for review (action=list)
 * - Listing document request history (action=history or default GET)
 * - Approving requests with email notification (action=approve)
 * - Sending resident updates for approved requests (action=send_update)
 * - Rejecting requests with reasons and email notification (action=reject)
 * - Completing requests with ready-for-collection email (action=complete)
 *
 * Security:
 * - Requires authenticated session with role === 'admin' or 'superadmin'
 * - Strict server-side status transition validation
 * - Uses PDO prepared statements
 */

header("Content-Type: application/json; charset=UTF-8");

/* A completed request can only be reverted within this many hours of its processed_date. */
const REVERT_WINDOW_HOURS = 72;

session_start();

/* ==================================================
   1. AUTHENTICATION & AUTHORIZATION
================================================== */
if (!isset($_SESSION["user_id"]) || !isset($_SESSION["role"])) {
    http_response_code(401);
    echo json_encode([
        "success" => false,
        "message" => "Please log in to access document requests."
    ]);
    exit;
}

if (!in_array($_SESSION["role"], ["admin", "superadmin"], true)) {
    http_response_code(403);
    echo json_encode([
        "success" => false,
        "message" => "Administrator access required."
    ]);
    exit;
}

require_once dirname(__DIR__) . "/config/database.php";
require_once dirname(__DIR__) . "/helpers/resident_access.php";
require_once dirname(__DIR__) . "/services/emailNoti.php";
require_once dirname(__DIR__) . "/helpers/residency.php";
require_once dirname(__DIR__) . "/document-data.php";

$adminId = (int)$_SESSION["user_id"];
requireVerifiedAdminAccount($pdo);
$adminResidentStmt = $pdo->prepare("SELECT resident_id FROM tbl_users WHERE user_id = :user_id");
$adminResidentStmt->execute(["user_id" => $adminId]);
$adminResidentId = (int)$adminResidentStmt->fetchColumn();
$action = $_GET["action"] ?? $_POST["action"] ?? "";

function calculateResidentAge(?string $birthDate): ?int
{
    $value = trim((string)$birthDate);
    if ($value === "") {
        return null;
    }

    $birth = DateTimeImmutable::createFromFormat("!Y-m-d", $value);
    $errors = DateTimeImmutable::getLastErrors();
    if (!$birth || ($errors !== false && ($errors["warning_count"] > 0 || $errors["error_count"] > 0))) {
        return null;
    }

    $today = new DateTimeImmutable("today");
    if ($birth > $today) {
        return null;
    }

    return $birth->diff($today)->y;
}

/* ==================================================
   2. ACTION: LIST ALL REQUESTS / REQUEST HISTORY (GET)
================================================== */
if ($action === "list" || $action === "history" || ($_SERVER["REQUEST_METHOD"] === "GET" && empty($action))) {
    try {
        $statusFilter = trim($_GET["status"] ?? "");

        $sql = "
            SELECT
                dr.request_id,
                dr.resident_id,
                dr.document_type,
                dr.document_type AS document_name,
                dr.purpose,
                dr.description,
                dr.status,
                dr.remarks,
                dr.remarks AS admin_remarks,
                dr.request_date,
                dr.request_date AS created_at,
                dr.processed_date,
                dr.processed_by,
                COALESCE(NULLIF(CONCAT(admin_r.first_name, ' ', admin_r.last_name), ' '), 'Administrator') AS processed_by_name,
                COALESCE(NULLIF(CONCAT(r.first_name, ' ', r.last_name), ' '), 'Resident') AS resident_name,
                r.phone_number,
                r.email,
                r.birth_date,
                r.birth_place,
                r.resident_type,
                r.residing_since,
                r.address,
                CASE
                    WHEN dr.status = 'completed' AND dr.processed_date IS NOT NULL
                    THEN GREATEST(:revert_window_hours - TIMESTAMPDIFF(HOUR, dr.processed_date, NOW()), 0)
                    ELSE NULL
                END AS revert_hours_left
            FROM tbl_document_requests dr
            JOIN tbl_residents r ON dr.resident_id = r.resident_id
            LEFT JOIN tbl_users admin_u ON admin_u.user_id = dr.processed_by LEFT JOIN tbl_residents admin_r ON admin_r.resident_id = admin_u.resident_id
        ";

        $params = ["revert_window_hours" => REVERT_WINDOW_HOURS];
        if ($statusFilter !== "" && strtolower($statusFilter) !== "all") {
            $sql .= " WHERE LOWER(dr.status) = :status";
            $params["status"] = strtolower($statusFilter);
        }

        $sql .= " ORDER BY dr.request_date DESC";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $requests = $stmt->fetchAll(PDO::FETCH_ASSOC);

        foreach ($requests as &$request) {
            $request["age"] = calculateResidentAge($request["birth_date"] ?? null);
            $request["length_of_residency"] = calculateLengthOfResidency($request["residing_since"] ?? null);
        }
        unset($request);

        echo json_encode([
            "success" => true,
            "requests" => $requests
        ]);
        exit;
    } catch (PDOException $e) {
        error_log("Admin List Requests Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to load document requests."
        ]);
        exit;
    }
}

/* ==================================================
   3. ACTION: APPROVE REQUEST (POST)
================================================== */
if ($action === "approve") {
    $requestId = filter_input(INPUT_POST, "request_id", FILTER_VALIDATE_INT);
    $message = trim($_POST["message"] ?? $_POST["remarks"] ?? "");

    if (mb_strlen($message) > 300) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "The message must be 300 characters or fewer."
        ]);
        exit;
    }

    if (!$requestId) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Invalid request ID."
        ]);
        exit;
    }

    try {
        // Retrieve request details and verify transition
        $checkStmt = $pdo->prepare("
            SELECT
                dr.request_id,
                dr.status,
                dr.document_type,
                dr.resident_id AS request_resident_id,
                r.first_name,
                r.last_name,
                r.email
            FROM tbl_document_requests dr
            JOIN tbl_residents r ON dr.resident_id = r.resident_id
            WHERE dr.request_id = :request_id
            LIMIT 1
        ");
        $checkStmt->execute(["request_id" => $requestId]);
        $request = $checkStmt->fetch(PDO::FETCH_ASSOC);

        if (!$request) {
            http_response_code(404);
            echo json_encode([
                "success" => false,
                "message" => "Document request not found."
            ]);
            exit;
        }

        // Prevent admin from processing their own request
        if ((int)$request["request_resident_id"] === $adminResidentId) {
            http_response_code(403);
            echo json_encode([
                "success" => false,
                "message" => "You cannot process your own document request."
            ]);
            exit;
        }

        if (strtolower($request["status"]) === "cancelled") {
            http_response_code(409);
            echo json_encode([
                "success" => false,
                "message" => "This request was cancelled by the resident."
            ]);
            exit;
        }

        if (strtolower($request["status"]) !== "pending") {
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "message" => "Only pending requests can be started."
            ]);
            exit;
        }

        // Update database (conditional on status='pending')
        $stmt = $pdo->prepare("
            UPDATE tbl_document_requests
            SET status = 'approved',
                remarks = :remarks,
                processed_by = :admin_id,
                processed_date = CURRENT_TIMESTAMP,
                resident_seen_status = NULL
            WHERE request_id = :request_id
              AND status = 'pending'
        ");
        $stmt->execute([
            "request_id" => $requestId,
            "admin_id" => $adminId,
            "remarks" => $message !== "" ? $message : null
        ]);

        if ($stmt->rowCount() === 0) {
            $chkAgain = $pdo->prepare("SELECT status FROM tbl_document_requests WHERE request_id = :request_id");
            $chkAgain->execute(["request_id" => $requestId]);
            $currStatus = $chkAgain->fetchColumn();
            if ($currStatus && strtolower($currStatus) === "cancelled") {
                http_response_code(409);
                echo json_encode([
                    "success" => false,
                    "message" => "This request was cancelled by the resident."
                ]);
                exit;
            }
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "message" => "Only pending requests can be started."
            ]);
            exit;
        }

        // Send email notification
        $mailSent = false;
        if (!empty($request["email"])) {
            $mailSent = sendDocumentRequestApprovedEmail(
                $request["email"],
                $request["first_name"] ?? "Resident",
                $request["document_type"],
                $message
            );
        }

        echo json_encode([
            "success" => true,
            "message" => $mailSent
                ? "Document request is now In Process and notification email sent to resident."
                : "Document request is now In Process. (Email notification could not be delivered)",
            "mail_sent" => $mailSent,
            "status" => "approved"
        ]);
        exit;
    } catch (PDOException $e) {
        error_log("Admin Approve Request Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to approve request due to a server error."
        ]);
        exit;
    }
}

/* ==================================================
   4. ACTION: SEND UPDATE FOR APPROVED REQUEST (POST)
================================================== */
if ($action === "send_update") {
    $requestId = filter_input(INPUT_POST, "request_id", FILTER_VALIDATE_INT);
    $message = trim($_POST["message"] ?? $_POST["remarks"] ?? "");

    if (!$requestId) {
        http_response_code(400);
        echo json_encode(["success" => false, "message" => "Invalid request ID."]);
        exit;
    }

    if ($message === "") {
        http_response_code(400);
        echo json_encode(["success" => false, "message" => "A message is required."]);
        exit;
    }

    if (mb_strlen($message) > 300) {
        http_response_code(400);
        echo json_encode(["success" => false, "message" => "The message must be 300 characters or fewer."]);
        exit;
    }

    try {
        $requestStmt = $pdo->prepare("
            SELECT
                dr.request_id,
                dr.status,
                dr.document_type,
                dr.resident_id AS request_resident_id,
                r.first_name,
                r.email
            FROM tbl_document_requests dr
            JOIN tbl_residents r ON dr.resident_id = r.resident_id
            WHERE dr.request_id = :request_id
            LIMIT 1
        ");
        $requestStmt->execute(["request_id" => $requestId]);
        $request = $requestStmt->fetch(PDO::FETCH_ASSOC);

        if (!$request) {
            http_response_code(404);
            echo json_encode(["success" => false, "message" => "Document request not found."]);
            exit;
        }

        // Prevent admin from processing their own request
        if ((int)$request["request_resident_id"] === $adminResidentId) {
            http_response_code(403);
            echo json_encode([
                "success" => false,
                "message" => "You cannot process your own document request."
            ]);
            exit;
        }

        $stmt = $pdo->prepare("
            UPDATE tbl_document_requests
            SET remarks = :remarks,
                resident_seen_status = NULL
            WHERE request_id = :request_id
              AND status = 'approved'
        ");
        $stmt->execute([
            "request_id" => $requestId,
            "remarks" => $message
        ]);

        if ($stmt->rowCount() === 0) {
            $statusStmt = $pdo->prepare("SELECT status FROM tbl_document_requests WHERE request_id = :request_id");
            $statusStmt->execute(["request_id" => $requestId]);
            $currentStatus = $statusStmt->fetchColumn();

            if ($currentStatus === false) {
                http_response_code(404);
                echo json_encode(["success" => false, "message" => "Document request not found."]);
                exit;
            }

            http_response_code(409);
            echo json_encode([
                "success" => false,
                "message" => strtolower((string)$currentStatus) === "completed"
                    ? "This request is already completed. No more updates can be sent."
                    : (strtolower((string)$currentStatus) === "cancelled"
                        ? "This request was cancelled by the resident."
                        : "Only In Process requests can receive an update.")
            ]);
            exit;
        }

        $mailSent = false;
        if (!empty($request["email"])) {
            $mailSent = sendDocumentRequestUpdateEmail(
                $request["email"],
                $request["first_name"] ?? "Resident",
                $request["document_type"],
                $requestId,
                $message
            );
        }

        echo json_encode([
            "success" => true,
            "message" => $mailSent
                ? "Update saved and email sent to the resident."
                : "The update was saved, but the email could not be sent.",
            "email_sent" => $mailSent,
            "status" => "approved",
            "remarks" => $message
        ]);
        exit;
    } catch (PDOException $e) {
        error_log("Admin Send Update Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode(["success" => false, "message" => "Unable to send the resident update."]);
        exit;
    }
}

/* ==================================================
   5. ACTION: REJECT REQUEST (POST)
================================================== */
if ($action === "reject") {
    $requestId = filter_input(INPUT_POST, "request_id", FILTER_VALIDATE_INT);
    $reason = trim($_POST["reason"] ?? "");
    $explanation = trim($_POST["explanation"] ?? $_POST["remarks"] ?? "");

    if (!$requestId) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Invalid request ID."
        ]);
        exit;
    }

    if ($reason === "") {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Please select a reason for rejection."
        ]);
        exit;
    }

    if ($reason === "Other" && $explanation === "") {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Please provide an explanation for the rejection."
        ]);
        exit;
    }

    // Format combined remarks for storage and history
    $fullRemarks = $reason . ($explanation !== "" ? ": " . $explanation : "");

    try {
        // Retrieve request details and verify transition
        $checkStmt = $pdo->prepare("
            SELECT
                dr.request_id,
                dr.status,
                dr.document_type,
                dr.resident_id AS request_resident_id,
                r.first_name,
                r.last_name,
                r.email
            FROM tbl_document_requests dr
            JOIN tbl_residents r ON dr.resident_id = r.resident_id
            WHERE dr.request_id = :request_id
            LIMIT 1
        ");
        $checkStmt->execute(["request_id" => $requestId]);
        $request = $checkStmt->fetch(PDO::FETCH_ASSOC);

        if (!$request) {
            http_response_code(404);
            echo json_encode([
                "success" => false,
                "message" => "Document request not found."
            ]);
            exit;
        }

        // Prevent admin from processing their own request
        if ((int)$request["request_resident_id"] === $adminResidentId) {
            http_response_code(403);
            echo json_encode([
                "success" => false,
                "message" => "You cannot process your own document request."
            ]);
            exit;
        }

        if (strtolower($request["status"]) === "cancelled") {
            http_response_code(409);
            echo json_encode([
                "success" => false,
                "message" => "This request was cancelled by the resident."
            ]);
            exit;
        }

        if (strtolower($request["status"]) !== "pending") {
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "message" => "Only pending requests can be rejected."
            ]);
            exit;
        }

        // Update database (conditional on status='pending')
        $stmt = $pdo->prepare("
            UPDATE tbl_document_requests
            SET status = 'rejected',
                remarks = :remarks,
                processed_by = :admin_id,
                processed_date = CURRENT_TIMESTAMP,
                resident_seen_status = NULL
            WHERE request_id = :request_id
              AND status = 'pending'
        ");
        $stmt->execute([
            "request_id" => $requestId,
            "remarks" => $fullRemarks,
            "admin_id" => $adminId
        ]);

        if ($stmt->rowCount() === 0) {
            $chkAgain = $pdo->prepare("SELECT status FROM tbl_document_requests WHERE request_id = :request_id");
            $chkAgain->execute(["request_id" => $requestId]);
            $currStatus = $chkAgain->fetchColumn();
            if ($currStatus && strtolower($currStatus) === "cancelled") {
                http_response_code(409);
                echo json_encode([
                    "success" => false,
                    "message" => "This request was cancelled by the resident."
                ]);
                exit;
            }
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "message" => "Only pending requests can be rejected."
            ]);
            exit;
        }

        // Send email notification
        $mailSent = false;
        if (!empty($request["email"])) {
            $mailSent = sendDocumentRequestRejectedEmail(
                $request["email"],
                $request["first_name"] ?? "Resident",
                $request["document_type"],
                $reason,
                $explanation
            );
        }

        echo json_encode([
            "success" => true,
            "message" => $mailSent
                ? "Document request rejected and notification email sent to resident."
                : "Document request rejected. (Email notification could not be delivered)",
            "mail_sent" => $mailSent,
            "status" => "rejected",
            "remarks" => $fullRemarks
        ]);
        exit;
    } catch (PDOException $e) {
        error_log("Admin Reject Request Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to reject request due to a server error."
        ]);
        exit;
    }
}

/* ==================================================
   6. ACTION: COMPLETE REQUEST (POST)
================================================== */
if ($action === "complete") {
    $requestId = filter_input(INPUT_POST, "request_id", FILTER_VALIDATE_INT);
    $message = trim($_POST["message"] ?? $_POST["remarks"] ?? "");

    if (mb_strlen($message) > 300) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "The message must be 300 characters or fewer."
        ]);
        exit;
    }

    if (!$requestId) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Invalid request ID."
        ]);
        exit;
    }

    try {
        // Retrieve request details and verify transition
        $checkStmt = $pdo->prepare("
            SELECT
                dr.request_id,
                dr.status,
                dr.document_type,
                dr.resident_id AS request_resident_id,
                r.first_name,
                r.last_name,
                r.email,
                r.birth_date,
                r.address,
                r.residing_since
            FROM tbl_document_requests dr
            JOIN tbl_residents r ON dr.resident_id = r.resident_id
            WHERE dr.request_id = :request_id
            LIMIT 1
        ");
        $checkStmt->execute(["request_id" => $requestId]);
        $request = $checkStmt->fetch(PDO::FETCH_ASSOC);

        if (!$request) {
            http_response_code(404);
            echo json_encode([
                "success" => false,
                "message" => "Document request not found."
            ]);
            exit;
        }

        // Prevent admin from processing their own request
        if ((int)$request["request_resident_id"] === $adminResidentId) {
            http_response_code(403);
            echo json_encode([
                "success" => false,
                "message" => "You cannot process your own document request."
            ]);
            exit;
        }

        if (strtolower($request["status"]) === "cancelled") {
            http_response_code(409);
            echo json_encode([
                "success" => false,
                "message" => "This request was cancelled by the resident."
            ]);
            exit;
        }

        if (strtolower($request["status"]) !== "approved") {
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "message" => "Only In Process requests can be marked as completed."
            ]);
            exit;
        }

        $addressSnapshot = trim((string)($request["address"] ?? ""));
        $ageSnapshot = getDocumentAge(getDocumentDate($request["birth_date"] ?? null));
        $yearsResidingSnapshot = getYearsResiding(getDocumentDate($request["residing_since"] ?? null));

        // Update database (conditional on status='approved')
        $stmt = $pdo->prepare("
            UPDATE tbl_document_requests
            SET status = 'completed',
                remarks = :remarks,
                processed_by = :admin_id,
                processed_date = CURRENT_TIMESTAMP,
                resident_seen_status = NULL,
                address_snapshot = :address_snapshot,
                age_snapshot = :age_snapshot,
                years_residing_snapshot = :years_residing_snapshot
            WHERE request_id = :request_id
              AND status = 'approved'
        ");
        $stmt->execute([
            "request_id" => $requestId,
            "remarks" => $message !== "" ? $message : null,
            "admin_id" => $adminId,
            "address_snapshot" => $addressSnapshot,
            "age_snapshot" => $ageSnapshot,
            "years_residing_snapshot" => $yearsResidingSnapshot
        ]);

        if ($stmt->rowCount() === 0) {
            $chkAgain = $pdo->prepare("SELECT status FROM tbl_document_requests WHERE request_id = :request_id");
            $chkAgain->execute(["request_id" => $requestId]);
            $currStatus = $chkAgain->fetchColumn();
            if ($currStatus && strtolower($currStatus) === "cancelled") {
                http_response_code(409);
                echo json_encode([
                    "success" => false,
                    "message" => "This request was cancelled by the resident."
                ]);
                exit;
            }
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "message" => "Only In Process requests can be marked as completed."
            ]);
            exit;
        }

        // Send ready-for-collection email
        $mailSent = false;
        if (!empty($request["email"])) {
            $mailSent = sendDocumentRequestCompletedEmail(
                $request["email"],
                $request["first_name"] ?? "Resident",
                $request["document_type"],
                $message
            );
        }

        echo json_encode([
            "success" => true,
            "message" => $mailSent
                ? "Document request marked as completed and pickup notification email sent."
                : "The request was completed, but the email could not be sent.",
            "email_sent" => $mailSent,
            "status" => "completed"
        ]);
        exit;
    } catch (PDOException $e) {
        error_log("Admin Complete Request Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to complete request due to a server error."
        ]);
        exit;
    }
}

/* ==================================================
   7. ACTION: REVERT COMPLETED REQUEST TO IN PROCESS (POST)
================================================== */
if ($action === "revert_to_approved") {
    $requestId = filter_input(INPUT_POST, "request_id", FILTER_VALIDATE_INT);
    $reason = trim((string)($_POST["reason"] ?? ""));
    $description = trim((string)($_POST["description"] ?? ""));
    $revertReasons = [
        "printing_interrupted" => "Printing was interrupted",
        "printer_problem" => "Printer problem",
        "document_error" => "Error found in the document",
        "completed_by_mistake" => "Marked as completed by mistake",
        "other" => "Other"
    ];

    if (!$requestId) {
        http_response_code(400);
        echo json_encode(["success" => false, "message" => "Invalid request ID."]);
        exit;
    }

    if (!array_key_exists($reason, $revertReasons)) {
        http_response_code(400);
        echo json_encode(["success" => false, "message" => "Select a valid reason for reverting this request."]);
        exit;
    }

    if (mb_strlen($description) < 10 || mb_strlen($description) > 300) {
        http_response_code(400);
        echo json_encode(["success" => false, "message" => "The description must be between 10 and 300 characters."]);
        exit;
    }

    try {
        // Retrieve request details including the resident's user_id for self-processing check
        $checkStmt = $pdo->prepare("
            SELECT
                dr.request_id,
                dr.status,
                dr.document_type,
                dr.resident_id,
                dr.resident_id AS request_resident_id,
                r.first_name,
                r.last_name,
                r.email
            FROM tbl_document_requests dr
            JOIN tbl_residents r ON dr.resident_id = r.resident_id
            WHERE dr.request_id = :request_id
            LIMIT 1
        ");
        $checkStmt->execute(["request_id" => $requestId]);
        $request = $checkStmt->fetch(PDO::FETCH_ASSOC);

        if (!$request) {
            http_response_code(404);
            echo json_encode(["success" => false, "message" => "Document request not found."]);
            exit;
        }

        if (strtolower($request["status"]) !== "completed") {
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "message" => "Only completed requests can be reverted to In Process."
            ]);
            exit;
        }

        // Prevent admin from processing their own request
        if ((int)$request["request_resident_id"] === $adminResidentId) {
            http_response_code(403);
            echo json_encode([
                "success" => false,
                "message" => "You cannot process your own document request."
            ]);
            exit;
        }

        // Revert window: MySQL compares the time so PHP and MySQL time zones cannot disagree
        $windowStmt = $pdo->prepare("
            SELECT TIMESTAMPDIFF(HOUR, processed_date, NOW())
            FROM tbl_document_requests
            WHERE request_id = :request_id
            LIMIT 1
        ");
        $windowStmt->execute(["request_id" => $requestId]);
        $hoursSinceProcessed = $windowStmt->fetchColumn();

        if ($hoursSinceProcessed === false || $hoursSinceProcessed === null || (int)$hoursSinceProcessed >= REVERT_WINDOW_HOURS) {
            http_response_code(409);
            echo json_encode([
                "success" => false,
                "message" => "The 3-day revert window has ended. This document can no longer be reverted."
            ]);
            exit;
        }

        // Check for duplicate active requests (pending or approved) for same resident + document type
        $dupStmt = $pdo->prepare("
            SELECT COUNT(*) FROM tbl_document_requests
            WHERE resident_id = :resident_id
              AND document_type = :document_type
              AND request_id != :request_id
              AND status IN ('pending', 'approved')
        ");
        $dupStmt->execute([
            "resident_id"   => $request["resident_id"],
            "document_type" => $request["document_type"],
            "request_id"    => $requestId
        ]);

        if ((int)$dupStmt->fetchColumn() > 0) {
            http_response_code(409);
            echo json_encode([
                "success" => false,
                "message" => "This resident already has an active request for the same document type. The revert was blocked to prevent duplicates."
            ]);
            exit;
        }

        // Revert: set status back to approved, clear processed_date, record admin
        $revertMessage = "Your document request was moved back to In Process. Reason: "
            . $revertReasons[$reason] . ". " . $description
            . " We will notify you again when it is ready for pickup.";

        $stmt = $pdo->prepare("
            UPDATE tbl_document_requests
            SET status = 'approved',
                remarks = :remarks,
                processed_by = :admin_id,
                processed_date = NULL,
                resident_seen_status = NULL,
                address_snapshot = NULL,
                age_snapshot = NULL,
                years_residing_snapshot = NULL
            WHERE request_id = :request_id
              AND status = 'completed'
        ");
        $stmt->execute([
            "request_id" => $requestId,
            "admin_id"   => $adminId,
            "remarks"    => $revertMessage
        ]);

        if ($stmt->rowCount() === 0) {
            http_response_code(409);
            echo json_encode([
                "success" => false,
                "message" => "Unable to revert. The request status may have changed."
            ]);
            exit;
        }

        // Send notification email using the existing update-email mechanism
        $mailSent = false;
        if (!empty($request["email"])) {
            $mailSent = sendDocumentRequestUpdateEmail(
                $request["email"],
                $request["first_name"] ?? "Resident",
                $request["document_type"],
                $requestId,
                $revertMessage
            );
        }

        echo json_encode([
            "success"    => true,
            "message"    => $mailSent
                ? "Request reverted to In Process and the resident has been notified."
                : "Request reverted to In Process. (Email notification could not be delivered)",
            "email_sent" => $mailSent,
            "status"     => "approved"
        ]);
        exit;
    } catch (PDOException $e) {
        error_log("Admin Revert Request Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to revert request due to a server error."
        ]);
        exit;
    }
}

/* ==================================================
   8. INVALID ACTION
================================================== */
http_response_code(400);
echo json_encode([
    "success" => false,
    "message" => "Invalid action requested."
]);
exit;
