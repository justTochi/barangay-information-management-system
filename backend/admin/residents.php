<?php

/**
 * Read-only resident management API for administrators.
 */

session_start();
require_once dirname(__DIR__) . "/config/database.php";
require_once dirname(__DIR__) . "/helpers/resident_access.php";

header("Content-Type: application/json; charset=UTF-8");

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

requireVerifiedAdminAccount($pdo);

$applicationTimezone = new DateTimeZone(date_default_timezone_get());

function calculateResidentAge(?string $birthDate, DateTimeZone $timezone): ?int
{
    if (!$birthDate) {
        return null;
    }

    $birth = DateTimeImmutable::createFromFormat("!Y-m-d", $birthDate, $timezone);
    $errors = DateTimeImmutable::getLastErrors();

    if (
        !$birth ||
        ($errors !== false && ($errors["warning_count"] > 0 || $errors["error_count"] > 0)) ||
        $birth->format("Y-m-d") !== $birthDate
    ) {
        return null;
    }

    $today = new DateTimeImmutable("now", $timezone);
    if ($birth > $today) {
        return null;
    }

    return $birth->diff($today)->y;
}

function jsonError(string $message, int $status = 400): never
{
    http_response_code($status);
    echo json_encode(["success" => false, "message" => $message]);
    exit;
}

function escapeLike(string $value): string
{
    return strtr($value, [
        "=" => "==",
        "%" => "=%",
        "_" => "=_"
    ]);
}

function residentName(array $resident): string
{
    $parts = array_filter([
        $resident["first_name"] ?? null,
        $resident["middle_name"] ?? null,
        $resident["last_name"] ?? null,
        $resident["suffix"] ?? null
    ], static fn($part) => $part !== null && trim((string)$part) !== "");

    return implode(" ", $parts);
}

function residentResponse(array $resident, DateTimeZone $timezone): array
{
    $age = calculateResidentAge($resident["birth_date"] ?? null, $timezone);
    $resident["full_name"] = residentName($resident);
    $resident["age"] = $age;
    $resident["age_label"] = $age === null ? "N/A" : $age . " years old";
    $resident["has_proof_document"] = !empty($resident["proof_file_path"]);
    $resident["has_id_document"] = !empty($resident["id_file_path"]);
    unset($resident["proof_file_path"], $resident["id_file_path"]);

    return $resident;
}

$action = $_GET["action"] ?? "list";

if ($action === "list") {
    $page = max(1, (int)($_GET["page"] ?? 1));
    $perPage = min(50, max(5, (int)($_GET["per_page"] ?? 10)));
    $search = trim((string)($_GET["search"] ?? ""));
    $residentType = (string)($_GET["resident_type"] ?? "");
    $residentTypes = ["new", "permanent", "temporary", "boarding"];

    if ($residentType !== "" && !in_array($residentType, $residentTypes, true)) {
        jsonError("Invalid resident type filter.");
    }
    $where = [];
    $params = [];

    if ($search !== "") {
        $searchWords = preg_split('/\s+/', $search, -1, PREG_SPLIT_NO_EMPTY);
        $wordConditions = [];

        foreach ($searchWords as $wordIndex => $word) {
            $searchValue = "%" . escapeLike($word) . "%";
            $placeholders = [
                ":s{$wordIndex}_first",
                ":s{$wordIndex}_middle",
                ":s{$wordIndex}_last",
                ":s{$wordIndex}_id",
                ":s{$wordIndex}_phone",
                ":s{$wordIndex}_email",
                ":s{$wordIndex}_address"
            ];
            $wordConditions[] = "(
                r.first_name LIKE {$placeholders[0]} ESCAPE '=' OR
                r.middle_name LIKE {$placeholders[1]} ESCAPE '=' OR
                r.last_name LIKE {$placeholders[2]} ESCAPE '=' OR
                CAST(r.resident_id AS CHAR) LIKE {$placeholders[3]} ESCAPE '=' OR
                r.phone_number LIKE {$placeholders[4]} ESCAPE '=' OR
                r.email LIKE {$placeholders[5]} ESCAPE '=' OR
                r.address LIKE {$placeholders[6]} ESCAPE '='
            )";
            foreach ($placeholders as $placeholder) {
                $params[$placeholder] = $searchValue;
            }
        }

        $where[] = implode(" AND ", $wordConditions);
    }
    if ($residentType !== "") {
        $where[] = "r.resident_type = :resident_type";
        $params[":resident_type"] = $residentType;
    }
    $whereSql = $where ? "WHERE " . implode(" AND ", $where) : "";

    try {
        $countStatement = $pdo->prepare(
            "SELECT COUNT(*)
             FROM tbl_residents r
             LEFT JOIN tbl_users u ON u.resident_id = r.resident_id AND u.role = 'resident'
             $whereSql"
        );
        $countStatement->execute($params);
        $total = (int)$countStatement->fetchColumn();
        $totalPages = max(1, (int)ceil($total / $perPage));
        $page = min($page, $totalPages);
        $offset = ($page - 1) * $perPage;

        $statement = $pdo->prepare(
            "SELECT
                r.resident_id,
                r.first_name,
                r.middle_name,
                r.last_name,
                r.suffix,
                r.birth_date,
                r.gender,
                r.phone_number,
                r.email,
                r.address,
                r.resident_type,
                r.proof_file_path,
                r.id_file_path,
                u.account_status,
                u.created_at AS account_created_at
             FROM tbl_residents r
             LEFT JOIN tbl_users u ON u.resident_id = r.resident_id AND u.role = 'resident'
             $whereSql
             ORDER BY r.last_name ASC, r.first_name ASC, r.resident_id ASC
             LIMIT :limit OFFSET :offset"
        );
        foreach ($params as $key => $value) {
            $statement->bindValue($key, $value, PDO::PARAM_STR);
        }
        $statement->bindValue(":limit", $perPage, PDO::PARAM_INT);
        $statement->bindValue(":offset", $offset, PDO::PARAM_INT);
        $statement->execute();

        $residents = array_map(
            static fn(array $resident): array => residentResponse($resident, $applicationTimezone),
            $statement->fetchAll(PDO::FETCH_ASSOC)
        );

        echo json_encode([
            "success" => true,
            "residents" => $residents,
            "total" => $total,
            "page" => $page,
            "per_page" => $perPage,
            "total_pages" => $totalPages
        ]);
        exit;
    } catch (PDOException $exception) {
        error_log("Resident list error: " . $exception->getMessage());
        jsonError("Unable to load residents.", 500);
    }
}

if ($action === "details") {
    $residentId = filter_var($_GET["resident_id"] ?? null, FILTER_VALIDATE_INT);
    if (!$residentId || $residentId < 1) {
        jsonError("A valid resident ID is required.");
    }

    try {
        $statement = $pdo->prepare(
            "SELECT
                r.resident_id,
                r.first_name,
                r.middle_name,
                r.last_name,
                r.suffix,
                r.birth_date,
                r.birth_place,
                r.gender,
                r.civil_status,
                r.email,
                r.phone_number,
                r.address,
                r.resident_type,
                r.residing_since,
                r.proof_file_name,
                r.proof_file_path,
                r.id_file_name,
                r.id_file_path,
                r.created_at AS resident_created_at,
                u.account_status,
                u.created_at AS account_created_at
             FROM tbl_residents r
             LEFT JOIN tbl_users u ON u.resident_id = r.resident_id AND u.role = 'resident'
             WHERE r.resident_id = :resident_id
             LIMIT 1"
        );
        $statement->bindValue(":resident_id", $residentId, PDO::PARAM_INT);
        $statement->execute();
        $resident = $statement->fetch(PDO::FETCH_ASSOC);

        if (!$resident) {
            jsonError("Resident not found.", 404);
        }

        echo json_encode([
            "success" => true,
            "resident" => residentResponse($resident, $applicationTimezone)
        ]);
        exit;
    } catch (PDOException $exception) {
        error_log("Resident details error: " . $exception->getMessage());
        jsonError("Unable to load resident details.", 500);
    }
}

if ($action === "document") {
    $residentId = filter_var($_GET["resident_id"] ?? null, FILTER_VALIDATE_INT);
    $documentType = $_GET["type"] ?? "";
    $column = $documentType === "proof" ? "proof_file_path" : ($documentType === "id" ? "id_file_path" : null);

    if (!$residentId || $residentId < 1 || $column === null) {
        http_response_code(400);
        exit;
    }

    try {
        $statement = $pdo->prepare("SELECT $column FROM tbl_residents WHERE resident_id = :resident_id LIMIT 1");
        $statement->bindValue(":resident_id", $residentId, PDO::PARAM_INT);
        $statement->execute();
        $relativePath = $statement->fetchColumn();

        $backendRoot = realpath(dirname(__DIR__));
        $uploadRoot = realpath(dirname(__DIR__) . DIRECTORY_SEPARATOR . "uploads");
        $absolutePath = $relativePath ? realpath($backendRoot . DIRECTORY_SEPARATOR . ltrim($relativePath, "\\/")) : false;
        $allowedMimeTypes = ["image/jpeg", "image/png", "image/webp"];

        if (!$absolutePath || !$uploadRoot || !is_file($absolutePath) || strncmp($absolutePath, $uploadRoot . DIRECTORY_SEPARATOR, strlen($uploadRoot . DIRECTORY_SEPARATOR)) !== 0) {
            http_response_code(404);
            exit;
        }

        $mimeType = (new finfo(FILEINFO_MIME_TYPE))->file($absolutePath);
        if (!in_array($mimeType, $allowedMimeTypes, true)) {
            http_response_code(415);
            echo json_encode([
                "success" => false,
                "message" => "Unsupported file type. Only JPG, PNG and WebP images are allowed."
            ]);
            exit;
        }

        header("Content-Type: " . $mimeType);
        header("Content-Length: " . filesize($absolutePath));
        header("X-Content-Type-Options: nosniff");
        header("Content-Disposition: inline; filename=resident-document-" . $residentId . ".image");
        readfile($absolutePath);
        exit;
    } catch (PDOException $exception) {
        error_log("Resident document error: " . $exception->getMessage());
        http_response_code(500);
        exit;
    }
}

jsonError("Unknown action.");
