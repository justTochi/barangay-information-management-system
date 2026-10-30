<?php

/**
 * Resident Dashboard API
 * Barangay Bonifacio Information Management System (BIMS)
 *
 * Provides:
 * - Resident first name
 * - Request counts by status (pending, approved, completed, rejected, cancelled, total)
 * - 5 latest document requests
 *
 * Security:
 * - Requires authenticated resident session
 * - Uses PDO prepared statements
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
        "message" => "Please log in to view the dashboard."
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

require_once dirname(__DIR__) . "/config/database.php";
require_once dirname(__DIR__) . "/helpers/resident_access.php";

requireVerifiedResidentAccount($pdo);

$userId = (int)$_SESSION["user_id"];

/* ==================================================
   2. RESOLVE LOGGED-IN RESIDENT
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
            "message" => "Resident record not found."
        ]);
        exit;
    }

    $residentId = (int)$resident["resident_id"];
    $firstName = trim($resident["first_name"] ?? "Resident");

    /* ==================================================
       3. COUNTS VIA SINGLE GROUP BY QUERY
    ================================================== */
    $countsStmt = $pdo->prepare("
        SELECT status, COUNT(*) AS count
        FROM tbl_document_requests
        WHERE resident_id = :resident_id
        GROUP BY status
    ");
    $countsStmt->execute(["resident_id" => $residentId]);
    $statusRows = $countsStmt->fetchAll(PDO::FETCH_ASSOC);

    $counts = [
        "total" => 0,
        "pending" => 0,
        "approved" => 0,
        "completed" => 0,
        "rejected" => 0,
        "cancelled" => 0
    ];

    foreach ($statusRows as $row) {
        $st = strtolower(trim($row["status"] ?? ""));
        $cnt = (int)$row["count"];
        if (array_key_exists($st, $counts)) {
            $counts[$st] = $cnt;
        }
        $counts["total"] += $cnt;
    }

    /* ==================================================
       4. LATEST 5 RECENT REQUESTS
    ================================================== */
    $recentStmt = $pdo->prepare("
        SELECT
            request_id,
            resident_id,
            document_type,
            document_type AS document_name,
            purpose,
            description,
            status,
            remarks,
            remarks AS admin_remarks,
            request_date,
            request_date AS created_at,
            processed_date
        FROM tbl_document_requests
        WHERE resident_id = :resident_id
        ORDER BY request_date DESC
        LIMIT 5
    ");
    $recentStmt->execute(["resident_id" => $residentId]);
    $recentRequests = $recentStmt->fetchAll(PDO::FETCH_ASSOC);

    echo json_encode([
        "success" => true,
        "first_name" => $firstName,
        "counts" => $counts,
        "recent" => $recentRequests
    ]);
    exit;

} catch (PDOException $e) {
    error_log("Resident Dashboard Error: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        "success" => false,
        "message" => "Unable to load dashboard data."
    ]);
    exit;
}
