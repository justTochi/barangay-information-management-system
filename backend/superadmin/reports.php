<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/access.php";
require_once __DIR__ . "/../helpers/address.php";

const REPORT_ACTIONS = [
    "appoint_submitted", "appointment_declined", "appointment_cancelled", "proof_uploaded",
    "appointment_accepted", "appointment_rejected", "admin_activated", "admin_deactivated",
    "admin_removed", "resident_edited"
];

const REPORT_ACTION_LABELS = [
    "appoint_submitted" => "Admin appointment submitted",
    "appointment_declined" => "Admin appointment declined by resident",
    "appointment_cancelled" => "Admin appointment cancelled",
    "proof_uploaded" => "Appointment proof uploaded by resident",
    "appointment_accepted" => "Admin appointment approved",
    "appointment_rejected" => "Admin appointment rejected",
    "admin_activated" => "Admin activated",
    "admin_deactivated" => "Admin deactivated",
    "admin_removed" => "Admin removed",
    "resident_edited" => "Resident information updated"
];

function reportsError(int $status, string $message): never
{
    http_response_code($status);
    echo json_encode(["success" => false, "message" => $message]);
    exit;
}

function reportParam(string $name): string
{
    if (!isset($_GET[$name])) return "";
    if (!is_string($_GET[$name])) reportsError(400, "Invalid {$name} parameter.");
    return trim($_GET[$name]);
}

function reportDate(string $value, string $label): string
{
    $date = DateTimeImmutable::createFromFormat("!Y-m-d", $value);
    $errors = DateTimeImmutable::getLastErrors();
    if (!$date || ($errors !== false && ($errors["warning_count"] || $errors["error_count"])) || $date->format("Y-m-d") !== $value) {
        reportsError(400, "Provide a valid {$label} date in YYYY-MM-DD format.");
    }
    return $value;
}

function reportDateFilters(string $column): array
{
    $fromValue = reportParam("date_from");
    $toValue = reportParam("date_to");
    $from = $fromValue !== "" ? reportDate($fromValue, "start") : "";
    $to = $toValue !== "" ? reportDate($toValue, "end") : "";
    if ($from !== "" && $to !== "") {
        $fromDate = new DateTimeImmutable($from);
        $toDate = new DateTimeImmutable($to);
        if ($fromDate > $toDate) reportsError(400, "The start date cannot be after the end date.");
        if ($fromDate > $toDate->modify("-5 years")) reportsError(400, "The date range cannot exceed five years.");
    }
    $where = [];
    $params = [];
    if ($from !== "") {
        $where[] = "$column >= :date_from";
        $params[":date_from"] = $from;
    }
    if ($to !== "") {
        $where[] = "$column < DATE_ADD(:date_to, INTERVAL 1 DAY)";
        $params[":date_to"] = $to;
    }
    return [$where, $params, $from, $to];
}

function getDocumentAliases(string $documentName): array
{
    $trimmed = trim($documentName);
    if ($trimmed === "") return [];
    $lower = strtolower($trimmed);
    if ($lower === "certificate of residency" || $lower === "proof of residency") {
        return ["Certificate of Residency", "Proof of Residency"];
    }
    if ($lower === "barangay certificate of indigency" || $lower === "certificate of indigency") {
        return ["Barangay Certificate of Indigency", "Certificate of Indigency"];
    }
    return [$trimmed];
}

function residentAge(?string $birthDate): ?int
{
    $birth = DateTimeImmutable::createFromFormat("!Y-m-d", (string)$birthDate);
    $errors = DateTimeImmutable::getLastErrors();
    $today = new DateTimeImmutable("today");
    if (!$birth || ($errors !== false && ($errors["warning_count"] || $errors["error_count"])) || $birth > $today) return null;
    return $birth->diff($today)->y;
}

function ageGroup(?int $age): string
{
    if ($age === null) return "Unknown";
    if ($age <= 17) return "0-17";
    if ($age <= 35) return "18-35";
    if ($age <= 59) return "36-59";
    return "60+";
}

function normalizePurokLabel(string $value): string
{
    $value = trim($value);
    if (!preg_match('/^(?:purok\s*)?0*([1-9]\d*)$/i', $value, $matches)) return "Unspecified";
    return "Purok " . (int)$matches[1];
}

function sortPurokLabels(string $first, string $second): int
{
    if ($first === "Unspecified") return $second === "Unspecified" ? 0 : 1;
    if ($second === "Unspecified") return -1;
    return (int)substr($first, 6) <=> (int)substr($second, 6);
}

function reportActionLabel(string $action): string
{
    return REPORT_ACTION_LABELS[$action] ?? "System activity";
}

function reportStatusLabel(string $status): string
{
    return $status === "approved" ? "In Process" : ucfirst($status);
}

function residentReport(PDO $pdo): array
{
    $stmt = $pdo->prepare("SELECT resident_type, birth_date, address FROM tbl_residents");
    $stmt->execute();
    $types = array_fill_keys(["new", "permanent", "temporary", "boarding"], 0);
    $ages = array_fill_keys(["0-17", "18-35", "36-59", "60+", "Unknown"], 0);
    $puroks = [];
    $total = 0;
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $resident) {
        $total++;
        $type = (string)$resident["resident_type"];
        $types[$type] = ($types[$type] ?? 0) + 1;
        $ages[ageGroup(residentAge($resident["birth_date"] ?? null))]++;
        $parts = splitResidentAddress((string)($resident["address"] ?? ""));
        $purok = normalizePurokLabel($parts ? (string)$parts["purok"] : "");
        $puroks[$purok] = ($puroks[$purok] ?? 0) + 1;
    }
    uksort($puroks, "sortPurokLabels");
    return ["total" => $total, "by_resident_type" => $types, "by_purok" => $puroks, "by_age_group" => $ages];
}

function documentReport(PDO $pdo): array
{
    [$where, $params, $from, $to] = reportDateFilters("request_date");
    $sql = "SELECT document_type, status, request_date FROM tbl_document_requests" . ($where ? " WHERE " . implode(" AND ", $where) : "");
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $types = [];
    $statuses = array_fill_keys(["pending", "approved", "rejected", "completed", "cancelled"], 0);
    $months = [];
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $request) {
        $aliases = getDocumentAliases((string)$request["document_type"]);
        $label = $aliases[0] ?? "Unknown document";
        $types[$label] = ($types[$label] ?? 0) + 1;
        $status = (string)$request["status"];
        $statuses[$status] = ($statuses[$status] ?? 0) + 1;
        $month = substr((string)$request["request_date"], 0, 7);
        $months[$month] = ($months[$month] ?? 0) + 1;
    }
    ksort($types, SORT_NATURAL | SORT_FLAG_CASE);
    ksort($months);
    return ["total" => array_sum($statuses), "date_from" => $from, "date_to" => $to, "by_document_type" => $types, "by_status" => $statuses, "by_month" => $months];
}

function activityFilters(): array
{
    [$where, $params, $from, $to] = reportDateFilters("al.created_at");
    $action = reportParam("action");
    if ($action !== "" && !in_array($action, REPORT_ACTIONS, true)) reportsError(400, "Invalid activity action filter.");
    if ($action !== "") {
        $where[] = "al.action = :action";
        $params[":action"] = $action;
    }
    return [$where, $params, $from, $to, $action];
}

function activityRows(PDO $pdo, bool $paginate = true, ?int $exportLimit = null): array
{
    [$where, $params, $from, $to, $action] = activityFilters();
    $whereSql = $where ? " WHERE " . implode(" AND ", $where) : "";
    $count = $pdo->prepare("SELECT COUNT(*) FROM tbl_activity_log al" . $whereSql);
    $count->execute($params);
    $total = (int)$count->fetchColumn();
    $pageValue = reportParam("page");
    if ($pageValue !== "" && !preg_match('/^[1-9]\d*$/', $pageValue)) reportsError(400, "Invalid activity page.");
    $page = $pageValue === "" ? 1 : (int)$pageValue;
    $perPage = 25;
    $totalPages = max(1, (int)ceil($total / $perPage));
    $page = min($page, $totalPages);
    $sql = "SELECT al.action, al.target, al.remarks, al.created_at,
                   COALESCE(NULLIF(TRIM(CONCAT_WS(' ', r.first_name, r.middle_name, r.last_name, r.suffix)), ''), 'Unknown user') AS actor_name
            FROM tbl_activity_log al
            LEFT JOIN tbl_users u ON u.user_id = al.user_id
            LEFT JOIN tbl_residents r ON r.resident_id = u.resident_id" . $whereSql .
            " ORDER BY al.created_at DESC, al.log_id DESC";
    if ($paginate) $sql .= " LIMIT :limit OFFSET :offset";
    if (!$paginate && $exportLimit !== null) $sql .= " LIMIT :export_limit";
    $stmt = $pdo->prepare($sql);
    foreach ($params as $key => $value) $stmt->bindValue($key, $value, PDO::PARAM_STR);
    if ($paginate) {
        $stmt->bindValue(":limit", $perPage, PDO::PARAM_INT);
        $stmt->bindValue(":offset", ($page - 1) * $perPage, PDO::PARAM_INT);
    }
    if (!$paginate && $exportLimit !== null) $stmt->bindValue(":export_limit", $exportLimit, PDO::PARAM_INT);
    $stmt->execute();
    return ["activity" => $stmt->fetchAll(PDO::FETCH_ASSOC), "total" => $total, "page" => $page, "per_page" => $perPage, "total_pages" => $totalPages, "date_from" => $from, "date_to" => $to, "action" => $action];
}

function csvCell($value): string
{
    $value = (string)$value;
    return preg_match('/^[=+\-@]/', $value) ? "'" . $value : $value;
}

function csvTextCell(string $value): string
{
    return "'" . $value;
}

function reportPercent(int $count, int $total): string
{
    return number_format($total > 0 ? ($count / $total) * 100 : 0, 1, ".", "");
}

function reportSummaryCsvRows(string $category, array $counts, callable $label): array
{
    $rows = [];
    $total = array_sum($counts);
    foreach ($counts as $value => $count) {
        $count = (int)$count;
        $rows[] = [$category, csvTextCell($label((string)$value)), $count, reportPercent($count, $total)];
    }
    $rows[] = [$category, csvTextCell("Total"), $total, reportPercent($total, $total)];
    return $rows;
}

function reportExportFilename(string $export, string $from = "", string $to = ""): string
{
    $suffix = $from !== "" || $to !== "" ? "_" . ($from !== "" ? $from : "all") . "_to_" . ($to !== "" ? $to : "all") : "";
    return "bims-{$export}-" . date("Y-m-d") . $suffix . ".csv";
}

function csvActivityDateTime(string $value): string
{
    return substr(trim($value), 0, 16);
}

function csvActorName(string $value): string
{
    $name = preg_replace('/\s+/u', " ", trim($value));
    return $name !== null && $name !== "" ? $name : "Unknown user";
}

function sendCsv(string $filename, array $headers, array $rows): never
{
    if (!preg_match('/^bims-(?:residents|documents|activity)-\d{4}-\d{2}-\d{2}(?:_(?:\d{4}-\d{2}-\d{2}|all)_to_(?:\d{4}-\d{2}-\d{2}|all))?\.csv$/', $filename)) {
        reportsError(500, "Unable to prepare the export file.");
    }
    header_remove("Content-Type");
    header("Content-Type: text/csv; charset=UTF-8");
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    header("X-Content-Type-Options: nosniff");
    echo "\xEF\xBB\xBF";
    $output = fopen("php://output", "w");
    fputcsv($output, $headers);
    foreach ($rows as $row) fputcsv($output, array_map("csvCell", $row));
    fclose($output);
    exit;
}

function xlsxText(string $value): string
{
    $clean = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/u', '', $value);
    return htmlspecialchars($clean ?? '', ENT_XML1 | ENT_QUOTES, 'UTF-8');
}

function xlsxColumn(int $number): string
{
    $label = '';
    while ($number > 0) {
        $number--;
        $label = chr(65 + ($number % 26)) . $label;
        $number = intdiv($number, 26);
    }
    return $label;
}

function xlsxCell(string $reference, array $cell): string
{
    [$value, $type, $style] = $cell;
    if ($type === 'text') {
        return '<c r="' . $reference . '" s="' . $style . '" t="inlineStr"><is><t xml:space="preserve">' . xlsxText((string)$value) . '</t></is></c>';
    }
    return '<c r="' . $reference . '" s="' . $style . '"><v>' . $value . '</v></c>';
}

function xlsxDateSerial(string $value): float
{
    $date = DateTimeImmutable::createFromFormat('Y-m-d H:i:s', trim($value));
    if (!$date) return 0;
    $base = new DateTimeImmutable('1899-12-30 00:00:00');
    return ((int)$date->format('U') - (int)$base->format('U')) / 86400;
}

function xlsxStyles(): string
{
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="0.0%"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="1F4E78"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="D9EAF7"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1"><alignment horizontal="center"/></xf><xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment horizontal="center"/></xf></cellXfs></styleSheet>';
}

function xlsxWorksheet(array $rows, array $widths, int $freezeRows, array $merges = [], string $autoFilter = ''): string
{
    $xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">';
    if ($freezeRows > 0) $xml .= '<pane ySplit="' . $freezeRows . '" topLeftCell="A' . ($freezeRows + 1) . '" activePane="bottomLeft" state="frozen"/>';
    $xml .= '</sheetView></sheetViews><cols>';
    foreach ($widths as $index => $width) $xml .= '<col min="' . ($index + 1) . '" max="' . ($index + 1) . '" width="' . $width . '" customWidth="1"/>';
    $xml .= '</cols><sheetData>';
    foreach ($rows as $rowNumber => $cells) {
        $xml .= '<row r="' . ($rowNumber + 1) . '">';
        foreach ($cells as $columnNumber => $cell) $xml .= xlsxCell(xlsxColumn($columnNumber + 1) . ($rowNumber + 1), $cell);
        $xml .= '</row>';
    }
    $xml .= '</sheetData>';
    if ($autoFilter !== '') $xml .= '<autoFilter ref="' . $autoFilter . '"/>';
    if ($merges) $xml .= '<mergeCells count="' . count($merges) . '">' . implode('', array_map(static fn($merge) => '<mergeCell ref="' . $merge . '"/>', $merges)) . '</mergeCells>';
    return $xml . '</worksheet>';
}

function xlsxPackage(string $sheetName, string $sheetXml): ?string
{
    if (!class_exists('ZipArchive')) return null;
    $file = tempnam(sys_get_temp_dir(), 'bims_xlsx_');
    if ($file === false) return null;
    $zip = new ZipArchive();
    try {
        if ($zip->open($file, ZipArchive::OVERWRITE) !== true) throw new RuntimeException('Unable to open export archive.');
        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
        $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
        $zip->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' . xlsxText($sheetName) . '" sheetId="1" r:id="rId1"/></sheets></workbook>');
        $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
        $zip->addFromString('xl/styles.xml', xlsxStyles());
        $zip->addFromString('xl/worksheets/sheet1.xml', $sheetXml);
        if (!$zip->close()) throw new RuntimeException('Unable to finish export archive.');
        return $file;
    } catch (Throwable $exception) {
        $zip->close();
        @unlink($file);
        return null;
    }
}

function reportDateRange(string $from, string $to): string
{
    return $from === '' && $to === '' ? 'All dates' : ($from !== '' ? $from : 'All dates') . ' to ' . ($to !== '' ? $to : 'All dates');
}

function xlsxSummaryRows(string $title, string $dateRange, array $groups): array
{
    $rows = [
        [[$title, 'text', 7]],
        [['Date range: ' . $dateRange, 'text', 2]],
        [['Generated: ' . date('Y-m-d H:i'), 'text', 2]],
        [['Label', 'text', 1], ['Count', 'text', 1], ['Percent', 'text', 1]]
    ];
    foreach ($groups as [$category, $counts, $label]) {
        $rows[] = [[$category, 'text', 2]];
        $total = array_sum($counts);
        foreach ($counts as $value => $count) $rows[] = [[(string)$label((string)$value), 'text', 0], [(int)$count, 'number', 0], [$total > 0 ? (int)$count / $total : 0, 'number', 4]];
        $rows[] = [['Total', 'text', 3], [$total, 'number', 3], [1, 'number', 4]];
        $rows[] = [];
    }
    return $rows;
}

function xlsxSummaryMerges(array $rows): array
{
    $merges = [];
    foreach ($rows as $index => $cells) {
        if (count($cells) === 1) $merges[] = 'A' . ($index + 1) . ':C' . ($index + 1);
    }
    return $merges;
}

function sendXlsx(string $filename, string $file): never
{
    if (!preg_match('/^bims-(?:residents|documents|activity)-\d{4}-\d{2}-\d{2}(?:_(?:\d{4}-\d{2}-\d{2}|all)_to_(?:\d{4}-\d{2}-\d{2}|all))?\.xlsx$/', $filename)) {
        @unlink($file);
        reportsError(500, 'Unable to prepare the Excel export.');
    }
    try {
        header_remove('Content-Type');
        header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        header('Content-Disposition: attachment; filename="' . $filename . '"');
        header('X-Content-Type-Options: nosniff');
        if (readfile($file) === false) throw new RuntimeException('Unable to send Excel export.');
    } finally {
        @unlink($file);
    }
    exit;
}

function sendReportXlsx(PDO $pdo, string $export): never
{
    if ($export === 'residents') {
        $data = residentReport($pdo);
        $rows = xlsxSummaryRows('Residents Report', 'All dates', [['Resident type', $data['by_resident_type'], static fn($label) => ucfirst($label)], ['Purok', $data['by_purok'], static fn($label) => $label], ['Age group', $data['by_age_group'], static fn($label) => $label]]);
        $file = xlsxPackage('Residents', xlsxWorksheet($rows, [30, 12, 14], 4, xlsxSummaryMerges($rows)));
        if ($file === null) reportsError(500, 'Unable to create the Excel export.');
        sendXlsx(str_replace('.csv', '.xlsx', reportExportFilename('residents')), $file);
    }
    if ($export === 'documents') {
        $data = documentReport($pdo);
        $rows = xlsxSummaryRows('Document Requests Report', reportDateRange($data['date_from'], $data['date_to']), [['Document type', $data['by_document_type'], static fn($label) => $label], ['Status', $data['by_status'], 'reportStatusLabel'], ['Month', $data['by_month'], static fn($label) => $label]]);
        $file = xlsxPackage('Documents', xlsxWorksheet($rows, [34, 12, 14], 4, xlsxSummaryMerges($rows)));
        if ($file === null) reportsError(500, 'Unable to create the Excel export.');
        sendXlsx(str_replace('.csv', '.xlsx', reportExportFilename('documents', $data['date_from'], $data['date_to'])), $file);
    }
    $data = activityRows($pdo, false, 5000);
    $rows = [[['System Activity Report - ' . reportDateRange($data['date_from'], $data['date_to']), 'text', 7]], [['Generated: ' . date('Y-m-d H:i'), 'text', 2]], [], [['Date/Time', 'text', 1], ['Action', 'text', 1], ['Actor', 'text', 1], ['Target', 'text', 1], ['Remarks', 'text', 1]]];
    foreach ($data['activity'] as $item) $rows[] = [[xlsxDateSerial((string)$item['created_at']), 'number', 5], [reportActionLabel((string)$item['action']), 'text', 0], [csvActorName((string)$item['actor_name']), 'text', 0], [(string)($item['target'] ?? ''), 'text', 0], [(string)($item['remarks'] ?? ''), 'text', 6]];
    if ($data['total'] >= 5000) $rows[] = [['Export limited to 5000 rows', 'text', 2]];
    $lastRow = count($rows);
    $file = xlsxPackage('Activity', xlsxWorksheet($rows, [20, 32, 25, 25, 52], 4, ['A1:E1', 'A2:E2'], 'A4:E' . $lastRow));
    if ($file === null) reportsError(500, 'Unable to create the Excel export.');
    sendXlsx(str_replace('.csv', '.xlsx', reportExportFilename('activity', $data['date_from'], $data['date_to'])), $file);
}

try {
    if ($_SERVER["REQUEST_METHOD"] !== "GET") reportsError(405, "Invalid request method.");
    requireVerifiedSuperadminAccount($pdo);
    $report = reportParam("report");
    if (!in_array($report, ["residents", "documents", "activity", "export"], true)) reportsError(400, "Invalid report requested.");

    if ($report === "residents") {
        echo json_encode(["success" => true, "report" => "residents", "data" => residentReport($pdo)]);
        exit;
    }
    if ($report === "documents") {
        echo json_encode(["success" => true, "report" => "documents", "data" => documentReport($pdo)]);
        exit;
    }
    if ($report === "activity") {
        echo json_encode(["success" => true, "report" => "activity", "data" => activityRows($pdo)]);
        exit;
    }

    $export = reportParam("export");
    if (!in_array($export, ["residents", "documents", "activity"], true)) reportsError(400, "Invalid export requested.");
    $format = reportParam('format');
    if (!in_array($format, ['', 'xlsx'], true)) reportsError(400, 'Invalid export format.');
    if ($format === 'xlsx') sendReportXlsx($pdo, $export);
    if ($export === "residents") {
        $data = residentReport($pdo);
        $rows = array_merge(
            reportSummaryCsvRows("Resident type", $data["by_resident_type"], static fn($label) => ucfirst($label)),
            reportSummaryCsvRows("Purok", $data["by_purok"], static fn($label) => $label),
            reportSummaryCsvRows("Age group", $data["by_age_group"], static fn($label) => $label)
        );
        sendCsv(reportExportFilename("residents"), ["Category", "Label", "Count", "Percent"], $rows);
    }
    if ($export === "documents") {
        $data = documentReport($pdo);
        $rows = array_merge(
            reportSummaryCsvRows("Document type", $data["by_document_type"], static fn($label) => $label),
            reportSummaryCsvRows("Status", $data["by_status"], "reportStatusLabel"),
            reportSummaryCsvRows("Month", $data["by_month"], static fn($label) => $label)
        );
        sendCsv(reportExportFilename("documents", $data["date_from"], $data["date_to"]), ["Category", "Label", "Count", "Percent"], $rows);
    }
    $data = activityRows($pdo, false, 5000);
    $rows = array_map(static fn($item) => [csvActivityDateTime((string)$item["created_at"]), reportActionLabel((string)$item["action"]), csvActorName((string)$item["actor_name"]), $item["target"], $item["remarks"]], $data["activity"]);
    if ($data["total"] >= 5000) $rows[] = ["Export limited to 5000 rows", "", "", "", ""];
    sendCsv(reportExportFilename("activity", $data["date_from"], $data["date_to"]), ["Date/Time", "Action", "Actor", "Target", "Remarks"], $rows);
} catch (PDOException $exception) {
    error_log("Superadmin reports error: " . $exception->getMessage());
    reportsError(500, "Unable to load reports.");
} catch (Throwable $exception) {
    error_log("Superadmin reports error: " . $exception->getMessage());
    reportsError(500, "Unable to load reports.");
}
