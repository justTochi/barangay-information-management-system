<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/access.php";

function residentsError(int $status, string $message): never
{
    http_response_code($status);
    echo json_encode(["success" => false, "message" => $message]);
    exit;
}

function residentListName(array $resident): string
{
    return trim(implode(" ", array_filter([
        trim((string)$resident["first_name"]),
        trim((string)$resident["middle_name"]),
        trim((string)$resident["last_name"]),
        trim((string)$resident["suffix"])
    ])));
}

function residentListAge(?string $birthDate): ?int
{
    $birth = DateTimeImmutable::createFromFormat("!Y-m-d", (string)$birthDate);
    $errors = DateTimeImmutable::getLastErrors();
    $today = new DateTimeImmutable("today");
    if (!$birth || ($errors !== false && ($errors["warning_count"] || $errors["error_count"])) || $birth > $today) {
        return null;
    }
    return $birth->diff($today)->y;
}

function escapeResidentLike(string $value): string
{
    return strtr($value, ["=" => "==", "%" => "=%", "_" => "=_"]);
}

if ($_SERVER["REQUEST_METHOD"] !== "GET") {
    residentsError(405, "Invalid request method.");
}

try {
    requireVerifiedSuperadminAccount($pdo);
    $page = max(1, (int)($_GET["page"] ?? 1));
    $perPage = min(50, max(5, (int)($_GET["per_page"] ?? 10)));
    $search = trim((string)($_GET["search"] ?? ""));
    $residentType = trim((string)($_GET["resident_type"] ?? ""));
    $types = ["new", "permanent", "temporary", "boarding"];
    if ($residentType !== "" && !in_array($residentType, $types, true)) {
        residentsError(400, "Invalid resident type filter.");
    }

    $where = [];
    $params = [];
    if ($search !== "") {
        $words = preg_split('/\s+/', $search, -1, PREG_SPLIT_NO_EMPTY);
        $wordWhere = [];
        foreach ($words as $index => $word) {
            $keys = ["first", "middle", "last", "id", "phone", "email", "address"];
            $conditions = [];
            foreach ($keys as $key) {
                $placeholder = ":search_{$index}_{$key}";
                $column = match ($key) {
                    "first" => "r.first_name",
                    "middle" => "r.middle_name",
                    "last" => "r.last_name",
                    "id" => "CAST(r.resident_id AS CHAR)",
                    "phone" => "r.phone_number",
                    "email" => "r.email",
                    default => "r.address"
                };
                $conditions[] = "$column LIKE $placeholder ESCAPE '='";
                $params[$placeholder] = "%" . escapeResidentLike($word) . "%";
            }
            $wordWhere[] = "(" . implode(" OR ", $conditions) . ")";
        }
        $where[] = implode(" AND ", $wordWhere);
    }
    if ($residentType !== "") {
        $where[] = "r.resident_type = :resident_type";
        $params[":resident_type"] = $residentType;
    }
    $whereSql = $where ? "WHERE " . implode(" AND ", $where) : "";

    $count = $pdo->prepare("SELECT COUNT(*) FROM tbl_residents r $whereSql");
    $count->execute($params);
    $total = (int)$count->fetchColumn();
    $totalPages = max(1, (int)ceil($total / $perPage));
    $page = min($page, $totalPages);
    $offset = ($page - 1) * $perPage;

    $list = $pdo->prepare(
        "SELECT r.resident_id, r.first_name, r.middle_name, r.last_name, r.suffix,
                r.birth_date, r.gender, r.phone_number, r.resident_type,
                u.account_status
         FROM tbl_residents r
         LEFT JOIN tbl_users u ON u.resident_id = r.resident_id AND u.role = 'resident'
         $whereSql
         ORDER BY r.last_name ASC, r.first_name ASC, r.resident_id ASC
         LIMIT :limit OFFSET :offset"
    );
    foreach ($params as $key => $value) {
        $list->bindValue($key, $value, PDO::PARAM_STR);
    }
    $list->bindValue(":limit", $perPage, PDO::PARAM_INT);
    $list->bindValue(":offset", $offset, PDO::PARAM_INT);
    $list->execute();
    $residents = $list->fetchAll(PDO::FETCH_ASSOC);
    foreach ($residents as &$resident) {
        $resident["resident_id"] = (int)$resident["resident_id"];
        $resident["full_name"] = residentListName($resident) ?: "Resident unavailable";
        $resident["age"] = residentListAge($resident["birth_date"]);
        $resident["account_status"] = $resident["account_status"] ?: "No account";
        unset($resident["first_name"], $resident["middle_name"], $resident["last_name"], $resident["suffix"], $resident["birth_date"]);
    }
    unset($resident);

    echo json_encode([
        "success" => true,
        "residents" => $residents,
        "total" => $total,
        "page" => $page,
        "per_page" => $perPage,
        "total_pages" => $totalPages
    ]);
} catch (PDOException $exception) {
    error_log("Superadmin resident list error: " . $exception->getMessage());
    residentsError(500, "Unable to load residents.");
} catch (Throwable $exception) {
    error_log("Superadmin resident list error: " . $exception->getMessage());
    residentsError(500, "Unable to load residents.");
}
