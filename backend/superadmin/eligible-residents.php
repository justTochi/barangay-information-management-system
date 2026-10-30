<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

if ($_SERVER["REQUEST_METHOD"] !== "GET") {
    http_response_code(405);
    echo json_encode(["success" => false, "message" => "Invalid request method."]);
    exit;
}

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/access.php";

try {
    $superadmin = requireVerifiedSuperadminAccount($pdo);
    $search = trim((string)($_GET["search"] ?? ""));
    $page = max(1, (int)($_GET["page"] ?? 1));
    $perPage = min(50, max(5, (int)($_GET["per_page"] ?? 10)));
    $where = [
        "u.role = 'resident'",
        "u.account_status = 'verified'",
        "r.resident_id <> :superadmin_resident_id",
        "COALESCE((
            SELECT a.status
            FROM tbl_admin_appointments a
            WHERE a.resident_id = r.resident_id
            ORDER BY a.appointment_id DESC
            LIMIT 1
        ), 'none') NOT IN ('awaiting_proof', 'pending', 'approved')"
    ];
    $params = ["superadmin_resident_id" => $superadmin["resident_id"]];

    if ($search !== "") {
        $where[] = "(
            CONCAT_WS(' ', r.first_name, r.middle_name, r.last_name, r.suffix) LIKE :search_name
            OR CAST(r.resident_id AS CHAR) LIKE :search_id
            OR r.email LIKE :search_email
        )";
        $params["search_name"] = "%{$search}%";
        $params["search_id"] = "%{$search}%";
        $params["search_email"] = "%{$search}%";
    }

    $whereSql = implode(" AND ", $where);
    $countStmt = $pdo->prepare(
        "SELECT COUNT(*)
         FROM tbl_residents r
         INNER JOIN tbl_users u ON u.resident_id = r.resident_id
         WHERE {$whereSql}"
    );
    $countStmt->execute($params);
    $total = (int)$countStmt->fetchColumn();
    $totalPages = max(1, (int)ceil($total / $perPage));
    $page = min($page, $totalPages);
    $offset = ($page - 1) * $perPage;

    $listStmt = $pdo->prepare(
        "SELECT
            r.resident_id,
            TRIM(CONCAT_WS(' ', r.first_name, r.middle_name, r.last_name, r.suffix)) AS resident_name,
            r.email,
            r.phone_number,
            r.resident_type
         FROM tbl_residents r
         INNER JOIN tbl_users u ON u.resident_id = r.resident_id
         WHERE {$whereSql}
         ORDER BY r.last_name ASC, r.first_name ASC, r.resident_id ASC
         LIMIT :limit OFFSET :offset"
    );
    foreach ($params as $name => $value) {
        $listStmt->bindValue(":" . $name, $value, is_int($value) ? PDO::PARAM_INT : PDO::PARAM_STR);
    }
    $listStmt->bindValue(":limit", $perPage, PDO::PARAM_INT);
    $listStmt->bindValue(":offset", $offset, PDO::PARAM_INT);
    $listStmt->execute();

    echo json_encode([
        "success" => true,
        "residents" => $listStmt->fetchAll(PDO::FETCH_ASSOC),
        "total" => $total,
        "page" => $page,
        "per_page" => $perPage,
        "total_pages" => $totalPages
    ]);
} catch (PDOException $exception) {
    error_log("Eligible Residents Error: " . $exception->getMessage());
    sendSuperadminError(500, "Unable to load eligible residents.");
}
