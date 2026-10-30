<?php

/**
 * Resident Document Request API
 * Barangay Bonifacio Information Management System (BIMS)
 *
 * Handles:
 * - Submitting new document requests (POST)
 * - Fetching personal document request history (GET)
 *
 * Schema:
 * Uses tbl_document_requests linked via resident_id -> tbl_residents(resident_id)
 */

header("Content-Type: application/json; charset=UTF-8");

session_start();

/* ==================================================
   1. AUTHENTICATION & AUTHORIZATION GUARD
================================================== */
if (!isset($_SESSION["user_id"]) || !isset($_SESSION["role"])) {
    http_response_code(401);
    echo json_encode([
        "success" => false,
        "message" => "Please log in to submit or view document requests."
    ]);
    exit;
}

if ($_SESSION["role"] !== "resident") {
    http_response_code(403);
    echo json_encode([
        "success" => false,
        "message" => "Only registered residents can submit document requests."
    ]);
    exit;
}

require_once dirname(__DIR__) . "/config/database.php";
require_once dirname(__DIR__) . "/helpers/resident_access.php";

requireVerifiedResidentAccount($pdo);

$userId = (int)$_SESSION["user_id"];
$method = $_SERVER["REQUEST_METHOD"];

/* ==================================================
   2. CSRF / ORIGIN SANITY CHECK FOR STATE-CHANGING CALLS
================================================== */
if ($method === "POST" && isset($_SERVER["HTTP_ORIGIN"])) {
    $originHost = parse_url($_SERVER["HTTP_ORIGIN"], PHP_URL_HOST);
    $serverHost = $_SERVER["SERVER_NAME"] ?? "localhost";

    $allowedHosts = ["localhost", "127.0.0.1", strtolower($serverHost)];

    if ($originHost && !in_array(strtolower($originHost), $allowedHosts, true)) {
        http_response_code(403);
        echo json_encode([
            "success" => false,
            "message" => "Security verification failed: unauthorized request origin."
        ]);
        exit;
    }
}

/* ==================================================
   3. RESOLVE LOGGED-IN RESIDENT ID
================================================== */
try {
    $resStmt = $pdo->prepare("
        SELECT r.resident_id, r.first_name, r.last_name
        FROM tbl_users u
        INNER JOIN tbl_residents r ON r.resident_id = u.resident_id
        WHERE u.user_id = :user_id
          AND u.role = 'resident'
        LIMIT 1
    ");
    $resStmt->execute(["user_id" => $userId]);
    $resident = $resStmt->fetch(PDO::FETCH_ASSOC);

    if (!$resident) {
        http_response_code(403);
        echo json_encode([
            "success" => false,
            "message" => "Resident record not found. Please complete your registration or contact the administrator."
        ]);
        exit;
    }

    $residentId = (int)$resident["resident_id"];
} catch (PDOException $e) {
    error_log("Resolve Resident Error: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        "success" => false,
        "message" => "Database error while resolving resident profile."
    ]);
    exit;
}


/**
 * Helper function to return all aliases / interchangeable names for a document type.
 *
 * @param string $documentName
 * @return array<string>
 */
function getDocumentAliases(string $documentName): array {
    $trimmed = trim($documentName);
    if ($trimmed === "") {
        return [];
    }

    $lower = strtolower($trimmed);

    if ($lower === "certificate of residency" || $lower === "proof of residency") {
        return ["Certificate of Residency", "Proof of Residency"];
    }

    if ($lower === "barangay certificate of indigency" || $lower === "certificate of indigency") {
        return ["Barangay Certificate of Indigency", "Certificate of Indigency"];
    }

    return [$trimmed];
}

/* ==================================================
   5. GET: LIST OR FETCH THE LOGGED-IN RESIDENT'S OWN REQUESTS
================================================== */
if ($method === "GET") {
    // If a specific document_type is requested, fetch the most recent request for that document for this resident
    if (isset($_GET["document_type"]) || isset($_GET["document_name"])) {
        $docType = trim($_GET["document_type"] ?? $_GET["document_name"] ?? "");

        if ($docType === "") {
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "message" => "Document type cannot be empty."
            ]);
            exit;
        }

        $aliases = getDocumentAliases($docType);
        $aliasPlaceholders = [];
        $params = ["resident_id" => $residentId];
        foreach ($aliases as $idx => $aliasName) {
            $paramKey = "alias_" . $idx;
            $aliasPlaceholders[] = ":" . $paramKey;
            $params[$paramKey] = $aliasName;
        }
        $inClause = implode(", ", $aliasPlaceholders);

        try {
            $stmt = $pdo->prepare("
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
                    CASE
                        WHEN dr.processed_by IS NULL THEN NULL
                        ELSE COALESCE(NULLIF(CONCAT(admin_r.first_name, ' ', admin_r.last_name), ' '), 'Administrator')
                    END AS processed_by_name
                FROM tbl_document_requests dr
                LEFT JOIN tbl_users admin_u ON admin_u.user_id = dr.processed_by LEFT JOIN tbl_residents admin_r ON admin_r.resident_id = admin_u.resident_id
                WHERE dr.resident_id = :resident_id
                  AND dr.document_type IN ($inClause)
                ORDER BY dr.request_date DESC, dr.request_id DESC
                LIMIT 1
            ");
            $stmt->execute($params);
            $request = $stmt->fetch(PDO::FETCH_ASSOC);

            if (!$request) {
                echo json_encode([
                    "success" => true,
                    "request" => null,
                    "message" => "No request found for this document."
                ]);
                exit;
            }

            echo json_encode([
                "success" => true,
                "request" => $request
            ]);
            exit;
        } catch (PDOException $e) {
            error_log("Fetch Resident Document Request by Type Error: " . $e->getMessage());
            http_response_code(500);
            echo json_encode([
                "success" => false,
                "message" => "Unable to load document request at this time."
            ]);
            exit;
        }
    }

    // If a specific request_id is requested, fetch that single request with strict resident ownership check
    if (isset($_GET["request_id"]) || isset($_GET["id"])) {
        $rawId = $_GET["request_id"] ?? $_GET["id"] ?? null;
        $requestedId = filter_var($rawId, FILTER_VALIDATE_INT);

        if (!$requestedId) {
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "message" => "Invalid document request ID."
            ]);
            exit;
        }

        try {
            $stmt = $pdo->prepare("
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
                    CASE
                        WHEN dr.processed_by IS NULL THEN NULL
                        ELSE COALESCE(NULLIF(CONCAT(admin_r.first_name, ' ', admin_r.last_name), ' '), 'Administrator')
                    END AS processed_by_name
                FROM tbl_document_requests dr
                LEFT JOIN tbl_users admin_u ON admin_u.user_id = dr.processed_by LEFT JOIN tbl_residents admin_r ON admin_r.resident_id = admin_u.resident_id
                WHERE dr.resident_id = :resident_id
                  AND dr.request_id = :request_id
                LIMIT 1
            ");
            $stmt->execute([
                "resident_id" => $residentId,
                "request_id" => $requestedId
            ]);
            $request = $stmt->fetch(PDO::FETCH_ASSOC);

            if (!$request) {
                http_response_code(404);
                echo json_encode([
                    "success" => false,
                    "message" => "Document request not found or you do not have permission to view it."
                ]);
                exit;
            }

            echo json_encode([
                "success" => true,
                "request" => $request
            ]);
            exit;
        } catch (PDOException $e) {
            error_log("Fetch Single Resident Request Error: " . $e->getMessage());
            http_response_code(500);
            echo json_encode([
                "success" => false,
                "message" => "Unable to load request details at this time."
            ]);
            exit;
        }
    }

    // Default: List all requests for this resident
    try {
        $stmt = $pdo->prepare("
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
                CASE
                    WHEN dr.processed_by IS NULL THEN NULL
                    ELSE COALESCE(NULLIF(CONCAT(admin_r.first_name, ' ', admin_r.last_name), ' '), 'Administrator')
                END AS processed_by_name
            FROM tbl_document_requests dr
            LEFT JOIN tbl_users admin_u ON admin_u.user_id = dr.processed_by LEFT JOIN tbl_residents admin_r ON admin_r.resident_id = admin_u.resident_id
            WHERE dr.resident_id = :resident_id
            ORDER BY dr.request_date DESC
        ");
        $stmt->execute(["resident_id" => $residentId]);
        $requests = $stmt->fetchAll(PDO::FETCH_ASSOC);

        echo json_encode([
            "success" => true,
            "requests" => $requests
        ]);
        exit;
    } catch (PDOException $e) {
        error_log("Fetch Resident Requests Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to load document requests at this time."
        ]);
        exit;
    }
}

/* ==================================================
   6. POST: SUBMIT OR CANCEL DOCUMENT REQUEST
================================================== */
if ($method === "POST") {
    $action = trim($_POST["action"] ?? "");

    /* --------------------------------------------------
       ACTION: CANCEL PENDING REQUEST
    -------------------------------------------------- */
    if ($action === "cancel") {
        $rawRequestId = $_POST["request_id"] ?? $_POST["id"] ?? null;
        $requestId = filter_var($rawRequestId, FILTER_VALIDATE_INT);

        if (!$requestId) {
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "message" => "Invalid document request ID."
            ]);
            exit;
        }

        try {
            // Atomic update: only updates if owned by this resident and still pending
            $updateStmt = $pdo->prepare("
                UPDATE tbl_document_requests
                SET status = 'cancelled',
                    processed_date = NOW(),
                    remarks = 'Cancelled by resident'
                WHERE request_id = :request_id
                  AND resident_id = :resident_id
                  AND status = 'pending'
            ");
            $updateStmt->execute([
                "request_id" => $requestId,
                "resident_id" => $residentId
            ]);

            if ($updateStmt->rowCount() === 0) {
                // Check if request exists and belongs to resident
                $chkStmt = $pdo->prepare("
                    SELECT status 
                    FROM tbl_document_requests 
                    WHERE request_id = :request_id 
                      AND resident_id = :resident_id
                ");
                $chkStmt->execute([
                    "request_id" => $requestId,
                    "resident_id" => $residentId
                ]);
                $existing = $chkStmt->fetch(PDO::FETCH_ASSOC);

                if (!$existing) {
                    http_response_code(404);
                    echo json_encode([
                        "success" => false,
                        "message" => "Document request not found or you do not have permission to modify it."
                    ]);
                    exit;
                }

                // Exists and owned by resident, but status was not 'pending'
                http_response_code(409);
                echo json_encode([
                    "success" => false,
                    "message" => "This request can no longer be cancelled because it is already being processed."
                ]);
                exit;
            }

            // Fetch updated request
            $fetchStmt = $pdo->prepare("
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
                    CASE
                        WHEN dr.processed_by IS NULL THEN NULL
                        ELSE COALESCE(NULLIF(CONCAT(admin_r.first_name, ' ', admin_r.last_name), ' '), 'Administrator')
                    END AS processed_by_name
                FROM tbl_document_requests dr
                LEFT JOIN tbl_users admin_u ON admin_u.user_id = dr.processed_by LEFT JOIN tbl_residents admin_r ON admin_r.resident_id = admin_u.resident_id
                WHERE dr.request_id = :request_id
                  AND dr.resident_id = :resident_id
            ");
            $fetchStmt->execute([
                "request_id" => $requestId,
                "resident_id" => $residentId
            ]);
            $updatedRequest = $fetchStmt->fetch(PDO::FETCH_ASSOC);

            echo json_encode([
                "success" => true,
                "message" => "Document request has been cancelled successfully.",
                "request" => $updatedRequest
            ]);
            exit;

        } catch (PDOException $e) {
            error_log("Cancel Document Request Error: " . $e->getMessage());
            http_response_code(500);
            echo json_encode([
                "success" => false,
                "message" => "Unable to cancel request due to a server error. Please try again later."
            ]);
            exit;
        }
    }

    $documentName = trim($_POST["documentName"] ?? "");
    $purpose = trim($_POST["purpose"] ?? "");
    $description = trim($_POST["description"] ?? "");

    // Allowed document types matching the frontend cards
    $allowedDocuments = [
        "Barangay Clearance",
        "Certificate of Residency",
        "Barangay Certificate of Indigency",
        "First-Time Job Seeker Certificate",
        "Certificate of Good Moral"
    ];

    // Allowed purpose categories matching the frontend select dropdown
    $allowedPurposes = [
        "Employment",
        "School Requirement",
        "Government Requirement",
        "Business",
        "Personal",
        "Other"
    ];

    /* --- Validation: Required & Whitelist Checks --- */
    if ($documentName === "" || !in_array($documentName, $allowedDocuments, true)) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Please select a valid document from the list."
        ]);
        exit;
    }

    if ($purpose === "" || !in_array($purpose, $allowedPurposes, true)) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Please select a valid purpose for your request."
        ]);
        exit;
    }

    if ($description === "") {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Please provide details or description about your request."
        ]);
        exit;
    }

    if (mb_strlen($description) > 1000) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "Description must not exceed 1000 characters."
        ]);
        exit;
    }

    /* --- Validation: Prevent Duplicate Active Requests & Insert inside Transaction --- */
    try {
        $pdo->beginTransaction();

        // Lock resident row first to prevent double-submit race condition
        $lockStmt = $pdo->prepare("SELECT resident_id FROM tbl_residents WHERE resident_id = :resident_id FOR UPDATE");
        $lockStmt->execute(["resident_id" => $residentId]);

        // Check if any request by this resident for the same document (or aliases) has status in ('pending', 'approved')
        $aliases = getDocumentAliases($documentName);
        $aliasPlaceholders = [];
        $checkParams = ["resident_id" => $residentId];
        foreach ($aliases as $idx => $aliasName) {
            $paramKey = "alias_" . $idx;
            $aliasPlaceholders[] = ":" . $paramKey;
            $checkParams[$paramKey] = $aliasName;
        }
        $inClause = implode(", ", $aliasPlaceholders);

        $checkStmt = $pdo->prepare("
            SELECT request_id, document_type, status
            FROM tbl_document_requests
            WHERE resident_id = :resident_id
              AND document_type IN ($inClause)
              AND status IN ('pending', 'approved')
            ORDER BY request_date DESC, request_id DESC
            LIMIT 1
        ");
        $checkStmt->execute($checkParams);
        $existing = $checkStmt->fetch(PDO::FETCH_ASSOC);

        if ($existing) {
            $pdo->rollBack();
            $statusLabel = ($existing["status"] === "approved") ? "In Process" : "Pending";
            http_response_code(409); // 409 Conflict
            echo json_encode([
                "success" => false,
                "message" => "You already have a " . $statusLabel . " request for " . $documentName . ". You can request it again once it is Completed or Rejected."
            ]);
            exit;
        }

        /* --- Insert Record Using Prepared Statement --- */
        $stmt = $pdo->prepare("
            INSERT INTO tbl_document_requests
                (resident_id, document_type, purpose, description, status)
            VALUES
                (:resident_id, :document_type, :purpose, :description, 'pending')
        ");
        $stmt->execute([
            "resident_id" => $residentId,
            "document_type" => $documentName,
            "purpose" => $purpose,
            "description" => $description
        ]);

        $requestId = $pdo->lastInsertId();

        $pdo->commit();

        http_response_code(201);
        echo json_encode([
            "success" => true,
            "message" => "Your document request has been submitted successfully.",
            "request_id" => (int)$requestId
        ]);
        exit;

    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log("Submit Document Request Error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "message" => "Unable to submit your request due to a server error. Please try again later."
        ]);
        exit;
    }
}

/* ==================================================
   7. METHOD NOT ALLOWED
================================================== */
http_response_code(405);
echo json_encode([
    "success" => false,
    "message" => "Method not allowed."
]);
exit;
