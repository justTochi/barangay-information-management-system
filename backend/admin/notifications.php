<?php

/**
 * Admin notification counts and per-admin activity notices.
 *
 * GET: returns pending work counts and up to 20 unseen activity notices.
 * POST action=mark_seen: marks up to ten supplied notices as seen.
 * POST action=mark_all: marks up to 200 current unseen notices as seen.
 */

header("Content-Type: application/json; charset=UTF-8");

session_start();

if (!isset($_SESSION["user_id"]) || !isset($_SESSION["role"])) {
    http_response_code(401);
    echo json_encode([
        "success" => false,
        "message" => "Please log in to view administrator notifications."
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

requireVerifiedAdminAccount($pdo);

$adminId = (int)$_SESSION["user_id"];
$requestMethod = $_SERVER["REQUEST_METHOD"] ?? "GET";

/*
 * The event source is intentionally based on current table state. Pending
 * request and registration notices therefore disappear after processing.
 */
$eventSourceSql = <<<'SQL'
    SELECT
        'new_request' AS notice_type,
        dr.request_id AS ref_id,
        CONCAT('New ', dr.document_type, ' request') AS title,
        CONCAT(
            TRIM(CONCAT_WS(' ',
                NULLIF(TRIM(r.first_name), ''),
                NULLIF(TRIM(r.middle_name), ''),
                NULLIF(TRIM(r.last_name), ''),
                NULLIF(TRIM(r.suffix), '')
            )),
            ' - ',
            dr.purpose
        ) AS detail,
        dr.request_date AS created_at,
        'admin-docsreq.html' AS link
    FROM tbl_document_requests dr
    INNER JOIN tbl_residents r ON r.resident_id = dr.resident_id
    WHERE dr.status = 'pending'
      AND dr.request_date >= DATE_SUB(NOW(), INTERVAL 7 DAY)

    UNION ALL

    SELECT
        'cancelled_request' AS notice_type,
        dr.request_id AS ref_id,
        CONCAT(
            TRIM(CONCAT_WS(' ',
                NULLIF(TRIM(r.first_name), ''),
                NULLIF(TRIM(r.middle_name), ''),
                NULLIF(TRIM(r.last_name), ''),
                NULLIF(TRIM(r.suffix), '')
            )),
            ' cancelled a request'
        ) AS title,
        dr.document_type AS detail,
        dr.processed_date AS created_at,
        'request-history.html' AS link
    FROM tbl_document_requests dr
    INNER JOIN tbl_residents r ON r.resident_id = dr.resident_id
    WHERE dr.status = 'cancelled'
      AND dr.processed_date >= DATE_SUB(NOW(), INTERVAL 7 DAY)

    UNION ALL

    SELECT
        'new_registration' AS notice_type,
        pr.pending_id AS ref_id,
        'New registration' AS title,
        CONCAT(
            TRIM(CONCAT_WS(' ',
                NULLIF(TRIM(pr.first_name), ''),
                NULLIF(TRIM(pr.middle_name), ''),
                NULLIF(TRIM(pr.last_name), ''),
                NULLIF(TRIM(pr.suffix), '')
            )),
            ' is waiting for approval'
        ) AS detail,
        pr.created_at AS created_at,
        'user-verification.html' AS link
    FROM tbl_pending_registration pr
    WHERE pr.email_verified = 1
      AND pr.request_status = 'pending'
      AND pr.reviewed_by IS NULL
      AND pr.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
SQL;

function sendAdminNotificationError(string $message, int $statusCode = 500): void
{
    error_log("Admin Notifications Error: " . $message);
    http_response_code($statusCode);
    echo json_encode([
        "success" => false,
        "message" => "Unable to process administrator notifications."
    ]);
    exit;
}

if ($requestMethod === "GET") {
    try {
        $countStmt = $pdo->prepare(<<<'SQL'
            SELECT
                (SELECT COUNT(*)
                 FROM tbl_document_requests
                 WHERE status = 'pending') AS pending_requests,
                (SELECT COUNT(*)
                 FROM tbl_pending_registration
                 WHERE email_verified = 1
                   AND request_status = 'pending'
                   AND reviewed_by IS NULL) AS pending_registrations
        SQL);
        $countStmt->execute();
        $counts = $countStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $unseenSql = "
            SELECT
                events.notice_type AS type,
                events.ref_id,
                events.title,
                events.detail,
                events.created_at,
                events.link
            FROM (" . $eventSourceSql . ") AS events
            LEFT JOIN tbl_admin_notice_seen seen
              ON seen.admin_user_id = :admin_id
             AND seen.notice_type = events.notice_type
             AND seen.ref_id = events.ref_id
            WHERE seen.ref_id IS NULL
        ";

        $unseenTotalStmt = $pdo->prepare(
            "SELECT COUNT(*) FROM (" . $unseenSql . ") AS unseen_events"
        );
        $unseenTotalStmt->execute(["admin_id" => $adminId]);
        $unseenTotal = (int)$unseenTotalStmt->fetchColumn();

        $itemsStmt = $pdo->prepare(
            $unseenSql . " ORDER BY events.created_at DESC LIMIT 20"
        );
        $itemsStmt->execute(["admin_id" => $adminId]);

        echo json_encode([
            "success" => true,
            "counts" => [
                "pending_requests" => (int)($counts["pending_requests"] ?? 0),
                "pending_registrations" => (int)($counts["pending_registrations"] ?? 0)
            ],
            "unseen_total" => $unseenTotal,
            "items" => $itemsStmt->fetchAll(PDO::FETCH_ASSOC)
        ]);
        exit;
    } catch (PDOException $e) {
        sendAdminNotificationError($e->getMessage());
    }
}

if ($requestMethod !== "POST") {
    sendAdminNotificationError("Unsupported request method.", 405);
}

$payload = json_decode(file_get_contents("php://input"), true);
if (!is_array($payload)) {
    sendAdminNotificationError("The request body must be valid JSON.", 400);
}

$action = $payload["action"] ?? "";
$allowedTypes = ["new_request", "cancelled_request", "new_registration"];

if ($action === "mark_seen") {
    $items = $payload["items"] ?? null;
    if (!is_array($items) || count($items) > 10) {
        sendAdminNotificationError("A maximum of 10 notification items can be marked at once.", 400);
    }

    $validatedItems = [];
    foreach ($items as $item) {
        if (!is_array($item)) {
            sendAdminNotificationError("Each notification item must be an object.", 400);
        }

        $type = $item["type"] ?? "";
        $refId = filter_var(
            $item["ref_id"] ?? null,
            FILTER_VALIDATE_INT,
            ["options" => ["min_range" => 1]]
        );

        if (!in_array($type, $allowedTypes, true) || $refId === false) {
            sendAdminNotificationError("Each notification item must have a valid type and reference ID.", 400);
        }

        $validatedItems[] = [
            "type" => $type,
            "ref_id" => (int)$refId
        ];
    }

    try {
        $insertStmt = $pdo->prepare(<<<'SQL'
            INSERT IGNORE INTO tbl_admin_notice_seen
                (admin_user_id, notice_type, ref_id)
            VALUES
                (:admin_user_id, :notice_type, :ref_id)
        SQL);

        $inserted = 0;
        foreach ($validatedItems as $item) {
            $insertStmt->execute([
                "admin_user_id" => $adminId,
                "notice_type" => $item["type"],
                "ref_id" => $item["ref_id"]
            ]);
            $inserted += $insertStmt->rowCount();
        }

        echo json_encode([
            "success" => true,
            "inserted" => $inserted
        ]);
        exit;
    } catch (PDOException $e) {
        sendAdminNotificationError($e->getMessage());
    }
}

if ($action === "mark_all") {
    try {
        $markAllStmt = $pdo->prepare(
            "INSERT IGNORE INTO tbl_admin_notice_seen
                (admin_user_id, notice_type, ref_id)
             SELECT :admin_id_insert, events.notice_type, events.ref_id
             FROM (" . $eventSourceSql . ") AS events
             LEFT JOIN tbl_admin_notice_seen seen
               ON seen.admin_user_id = :admin_id_seen
              AND seen.notice_type = events.notice_type
              AND seen.ref_id = events.ref_id
             WHERE seen.ref_id IS NULL
             ORDER BY events.created_at DESC
             LIMIT 200"
        );
        $markAllStmt->execute([
            "admin_id_insert" => $adminId,
            "admin_id_seen" => $adminId
        ]);

        echo json_encode([
            "success" => true,
            "inserted" => $markAllStmt->rowCount()
        ]);
        exit;
    } catch (PDOException $e) {
        sendAdminNotificationError($e->getMessage());
    }
}

sendAdminNotificationError("Invalid notification action.", 400);
