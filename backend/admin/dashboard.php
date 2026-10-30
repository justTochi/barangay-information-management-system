<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

if (!isset($_SESSION["user_id"]) || !in_array($_SESSION["role"] ?? "", ["admin", "superadmin"], true)) {
    http_response_code(403);
    echo json_encode([
        "success" => false,
        "message" => "Administrator access required."
    ]);
    exit;
}

require_once dirname(__DIR__) . "/config/database.php";
require_once dirname(__DIR__) . "/helpers/resident_access.php";

requireVerifiedAdminAccount($pdo);

try {
    $summaryStmt = $pdo->prepare(
        "SELECT
            (SELECT COUNT(DISTINCT r.resident_id)
             FROM tbl_residents r
             INNER JOIN tbl_users u ON u.resident_id = r.resident_id AND u.role = 'resident'
             WHERE u.role = 'resident' AND u.account_status = 'verified') AS total_residents,
            (SELECT COUNT(*)
             FROM tbl_pending_registration
             WHERE request_status = 'pending') AS pending_applications,
            (SELECT COUNT(DISTINCT r.resident_id)
             FROM tbl_residents r
             INNER JOIN tbl_users u ON u.resident_id = r.resident_id AND u.role = 'resident'
             WHERE u.role = 'resident' AND u.account_status = 'verified') AS approved_residents,
            (SELECT COUNT(*) FROM tbl_document_requests) AS total_requests,
            (SELECT COUNT(*) FROM tbl_document_requests WHERE status = 'pending') AS pending_requests,
            (SELECT COUNT(*) FROM tbl_document_requests WHERE status = 'approved') AS in_process_requests,
            (SELECT COUNT(*) FROM tbl_document_requests WHERE status = 'completed') AS completed_requests,
            (SELECT COUNT(*) FROM tbl_document_requests WHERE status = 'rejected') AS rejected_requests,
            (SELECT COUNT(*) FROM tbl_document_requests WHERE status = 'cancelled') AS cancelled_requests"
    );
    $summaryStmt->execute();
    $summary = $summaryStmt->fetch(PDO::FETCH_ASSOC) ?: [];

    $requestActivityStmt = $pdo->prepare(
        "SELECT request_id, document_type, status, request_date
         FROM tbl_document_requests
         ORDER BY request_date DESC, request_id DESC
         LIMIT 5"
    );
    $requestActivityStmt->execute();
    $requestActivity = array_map(static function (array $row): array {
        return [
            "title" => "Document request",
            "detail" => "Request #" . (int)$row["request_id"] . " · " . (string)$row["document_type"] . " · " . (string)$row["status"],
            "created_at" => $row["request_date"]
        ];
    }, $requestActivityStmt->fetchAll(PDO::FETCH_ASSOC));

    $registrationActivityStmt = $pdo->prepare(
        "SELECT pending_id, request_status, created_at
         FROM tbl_pending_registration
         ORDER BY created_at DESC, pending_id DESC
         LIMIT 5"
    );
    $registrationActivityStmt->execute();
    $registrationActivity = array_map(static function (array $row): array {
        return [
            "title" => "Resident application",
            "detail" => "Application #" . (int)$row["pending_id"] . " · " . (string)$row["request_status"],
            "created_at" => $row["created_at"]
        ];
    }, $registrationActivityStmt->fetchAll(PDO::FETCH_ASSOC));

    $recentActivity = array_merge($requestActivity, $registrationActivity);
    usort($recentActivity, static function (array $left, array $right): int {
        return strcmp((string)$right["created_at"], (string)$left["created_at"]);
    });

    echo json_encode([
        "success" => true,
        "residents" => [
            "total" => (int)($summary["total_residents"] ?? 0),
            "pending_applications" => (int)($summary["pending_applications"] ?? 0),
            "approved_residents" => (int)($summary["approved_residents"] ?? 0)
        ],
        "requests" => [
            "total" => (int)($summary["total_requests"] ?? 0),
            "pending" => (int)($summary["pending_requests"] ?? 0),
            "in_process" => (int)($summary["in_process_requests"] ?? 0),
            "completed" => (int)($summary["completed_requests"] ?? 0),
            "rejected" => (int)($summary["rejected_requests"] ?? 0),
            "cancelled" => (int)($summary["cancelled_requests"] ?? 0)
        ],
        "recent_activity" => array_slice($recentActivity, 0, 5)
    ]);
} catch (PDOException $e) {
    error_log("Admin Dashboard Summary Error: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        "success" => false,
        "message" => "Unable to load dashboard summaries."
    ]);
}
