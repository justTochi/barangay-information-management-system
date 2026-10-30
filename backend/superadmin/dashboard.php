<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

require_once dirname(__DIR__) . "/config/database.php";
require_once __DIR__ . "/access.php";

try {
    if ($_SERVER["REQUEST_METHOD"] !== "GET") {
        sendSuperadminError(405, "Invalid request method.");
    }
    requireVerifiedSuperadminAccount($pdo);

    $countsStmt = $pdo->prepare(
        "SELECT
            (SELECT COUNT(*) FROM tbl_residents) AS total_residents,
            (SELECT COUNT(*) FROM tbl_users WHERE role = 'admin' AND account_status = 'verified') AS active_admins,
            (SELECT COUNT(*) FROM tbl_admin_appointments WHERE status = 'pending') AS pending_appointments,
            (SELECT COUNT(*) FROM tbl_document_requests WHERE status = 'pending') AS pending_document_requests"
    );
    $countsStmt->execute();
    $counts = $countsStmt->fetch(PDO::FETCH_ASSOC) ?: [];

    $appointmentsStmt = $pdo->prepare(
        "SELECT
            a.appointment_id,
            TRIM(CONCAT_WS(' ', r.first_name, r.middle_name, r.last_name, r.suffix)) AS resident_name,
            a.created_at
         FROM tbl_admin_appointments a
         INNER JOIN tbl_residents r ON r.resident_id = a.resident_id
         WHERE a.status = 'pending'
         ORDER BY a.created_at DESC, a.appointment_id DESC
         LIMIT 5"
    );
    $appointmentsStmt->execute();

    $activityStmt = $pdo->prepare(
        "SELECT
            al.action,
            al.target,
            COALESCE(NULLIF(TRIM(CONCAT_WS(' ', r.first_name, r.middle_name, r.last_name, r.suffix)), ''), 'Unknown user') AS user_name,
            al.remarks,
            al.created_at
         FROM tbl_activity_log al
         LEFT JOIN tbl_users u ON u.user_id = al.user_id
         LEFT JOIN tbl_residents r ON r.resident_id = u.resident_id
         ORDER BY al.created_at DESC, al.log_id DESC
         LIMIT 5"
    );
    $activityStmt->execute();

    echo json_encode([
        "success" => true,
        "counts" => [
            "total_residents" => (int)($counts["total_residents"] ?? 0),
            "active_admins" => (int)($counts["active_admins"] ?? 0),
            "pending_appointments" => (int)($counts["pending_appointments"] ?? 0),
            "pending_document_requests" => (int)($counts["pending_document_requests"] ?? 0)
        ],
        "pending_appointments" => $appointmentsStmt->fetchAll(PDO::FETCH_ASSOC),
        "activity" => $activityStmt->fetchAll(PDO::FETCH_ASSOC)
    ]);
} catch (PDOException $exception) {
    error_log("Superadmin Dashboard Error: " . $exception->getMessage());
    http_response_code(500);
    echo json_encode(["success" => false, "message" => "Unable to load the superadmin dashboard."]);
}
