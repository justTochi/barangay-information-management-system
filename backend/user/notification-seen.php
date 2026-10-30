<?php

/**
 * Provides and marks resident request notifications as seen.
 *
 * Security:
 * - Requires an authenticated resident session
 * - Resolves the resident from the logged-in user session
 * - Updates only requests owned by that resident
 */

header("Content-Type: application/json; charset=UTF-8");

session_start();

/* ==================================================
   1. AUTHENTICATION & AUTHORIZATION GUARDS
================================================== */
if (!isset($_SESSION["user_id"]) || !isset($_SESSION["role"])) {
    http_response_code(401);
    echo json_encode([
        "success" => false,
        "message" => "Please log in to mark notifications as seen."
    ]);
    exit;
}

if ($_SESSION["role"] !== "resident") {
    http_response_code(403);
    echo json_encode([
        "success" => false,
        "message" => "Access restricted to residents."
    ]);
    exit;
}

if (!in_array($_SERVER["REQUEST_METHOD"], ["GET", "POST"], true)) {
    http_response_code(405);
    echo json_encode([
        "success" => false,
        "message" => "Invalid request method."
    ]);
    exit;
}

require_once dirname(__DIR__) . "/config/database.php";
require_once dirname(__DIR__) . "/helpers/resident_access.php";

requireVerifiedResidentAccount($pdo);

try {
    $resStmt = $pdo->prepare("
        SELECT r.resident_id
        FROM tbl_users u
        INNER JOIN tbl_residents r ON r.resident_id = u.resident_id
        WHERE u.user_id = :user_id
          AND u.role = 'resident'
        LIMIT 1
    ");
    $resStmt->execute(["user_id" => (int)$_SESSION["user_id"]]);
    $residentId = $resStmt->fetchColumn();

    if ($residentId === false) {
        http_response_code(403);
        echo json_encode([
            "success" => false,
            "message" => "Resident record not found."
        ]);
        exit;
    }

    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        $listStmt = $pdo->prepare("
            SELECT
                request_id,
                document_type,
                status,
                request_date,
                processed_date,
                COALESCE(processed_date, request_date) AS notification_date,
                CASE
                    WHEN resident_seen_status IS NULL OR resident_seen_status <> status THEN 1
                    ELSE 0
                END AS is_unseen
            FROM tbl_document_requests
            WHERE resident_id = :resident_id
              AND status IN ('approved', 'rejected', 'completed')
              AND COALESCE(processed_date, request_date) >= DATE_SUB(NOW(), INTERVAL 30 DAY)
            ORDER BY COALESCE(processed_date, request_date) DESC, request_id DESC
            LIMIT 7
        ");
        $listStmt->execute(["resident_id" => (int)$residentId]);
        $items = $listStmt->fetchAll(PDO::FETCH_ASSOC);

        $countStmt = $pdo->prepare("
            SELECT COUNT(*)
            FROM tbl_document_requests
            WHERE resident_id = :resident_id
              AND status IN ('approved', 'rejected', 'completed')
              AND COALESCE(processed_date, request_date) >= DATE_SUB(NOW(), INTERVAL 30 DAY)
              AND (resident_seen_status IS NULL OR resident_seen_status <> status)
        ");
        $countStmt->execute(["resident_id" => (int)$residentId]);

        echo json_encode([
            "success" => true,
            "unseen_count" => (int)$countStmt->fetchColumn(),
            "items" => $items
        ]);
        exit;
    }

    $payload = json_decode(file_get_contents("php://input"), true);

    if (!is_array($payload) || !isset($payload["items"]) || !is_array($payload["items"])) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "The items list is required."
        ]);
        exit;
    }

    if (count($payload["items"]) > 50) {
        http_response_code(400);
        echo json_encode([
            "success" => false,
            "message" => "A maximum of 50 items can be marked as seen at once."
        ]);
        exit;
    }

    $items = [];
    foreach ($payload["items"] as $item) {
        if (!is_array($item)) {
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "message" => "Each item must include a request ID and status."
            ]);
            exit;
        }

        $requestId = filter_var($item["request_id"] ?? null, FILTER_VALIDATE_INT);
        $status = $item["status"] ?? null;

        if ($requestId === false || $requestId < 1 || !in_array($status, ["approved", "rejected", "completed"], true)) {
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "message" => "Each item must have a valid request ID and status."
            ]);
            exit;
        }

        $items[] = [
            "request_id" => (int)$requestId,
            "status" => $status
        ];
    }

    $updateStmt = $pdo->prepare("
        UPDATE tbl_document_requests
        SET resident_seen_status = :status_to_set
        WHERE request_id = :request_id
          AND resident_id = :resident_id
          AND status = :current_status
    ");

    $updated = 0;
    foreach ($items as $item) {
        $updateStmt->execute([
            "status_to_set" => $item["status"],
            "request_id" => $item["request_id"],
            "resident_id" => (int)$residentId,
            "current_status" => $item["status"]
        ]);
        $updated += $updateStmt->rowCount();
    }

    echo json_encode([
        "success" => true,
        "updated" => $updated
    ]);
    exit;
} catch (PDOException $e) {
    error_log("Resident Notification Seen Error: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        "success" => false,
        "message" => "Unable to mark notifications as seen."
    ]);
    exit;
}
