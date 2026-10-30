<?php

/**
 * Shared data preparation for filled barangay documents.
 */

/**
 * Returns the requested document and resident data needed to fill a template.
 *
 * @return array<string, int|string|null>|null
 */
function getDocumentData(PDO $pdo, int $requestId): ?array
{
    if ($requestId <= 0) {
        return null;
    }

    $statement = $pdo->prepare(
        'SELECT
            dr.request_id,
            dr.resident_id,
            dr.document_type,
            dr.purpose,
            dr.status,
            dr.request_date,
            dr.processed_date,
            dr.address_snapshot,
            dr.age_snapshot,
            dr.years_residing_snapshot,
            u.user_id AS resident_user_id,
            r.first_name,
            r.middle_name,
            r.last_name,
            r.suffix,
            r.birth_date,
            r.birth_place,
            r.address,
            r.residing_since
        FROM tbl_document_requests dr
        INNER JOIN tbl_residents r ON r.resident_id = dr.resident_id
        INNER JOIN tbl_users u ON u.resident_id = r.resident_id AND u.role = \'resident\'
        WHERE dr.request_id = :request_id
        LIMIT 1'
    );
    $statement->execute(['request_id' => $requestId]);
    $record = $statement->fetch(PDO::FETCH_ASSOC);

    if (!$record) {
        return null;
    }

    $issueDate = getDocumentIssueDate($record['processed_date'] ?? null, $record['request_date'] ?? null);
    $birthDate = getDocumentDate($record['birth_date'] ?? null);
    $residingSince = getDocumentDate($record['residing_since'] ?? null);
    $documentType = trim((string) ($record['document_type'] ?? ''));
    $status = strtolower(trim((string) ($record['status'] ?? '')));
    $isCompleted = $status === 'completed';

    $snapshotAddress = $isCompleted && $record['address_snapshot'] !== null
        ? trim((string) $record['address_snapshot'])
        : null;
    $snapshotAge = $isCompleted && $record['age_snapshot'] !== null
        ? (int) $record['age_snapshot']
        : null;
    $snapshotYearsResiding = $isCompleted && $record['years_residing_snapshot'] !== null
        ? trim((string) $record['years_residing_snapshot'])
        : null;

    return [
        'request_id' => (int) $record['request_id'],
        'resident_id' => (int) $record['resident_id'],
        'resident_user_id' => (int) $record['resident_user_id'],
        'first_name' => trim((string) ($record['first_name'] ?? '')),
        'last_name' => trim((string) ($record['last_name'] ?? '')),
        'document_type' => $documentType,
        'document_slug' => getDocumentSlug($documentType),
        'purpose' => trim((string) ($record['purpose'] ?? '')),
        'status' => $status,
        'full_name' => buildDocumentFullName($record),
        'birth_date' => $birthDate?->format('M j, Y'),
        'age' => $snapshotAge ?? getDocumentAge($birthDate),
        'birthplace' => trim((string) ($record['birth_place'] ?? '')),
        'address' => $snapshotAddress ?? trim((string) ($record['address'] ?? '')),
        'residing_since' => $residingSince?->format('Y-m-d'),
        'years_residing' => $snapshotYearsResiding ?? getYearsResiding($residingSince),
        'day' => getOrdinalDay($issueDate),
        'month' => $issueDate->format('F'),
        'year' => $issueDate->format('Y'),
        'issue_date' => $issueDate->format('F j, Y'),
        'issue_location' => 'Bonifacio, Dinalupihan, Bataan',
        'control_no' => buildDocumentControlNumber($documentType, $issueDate, (int) $record['request_id']),
    ];
}

function getDocumentSlug(string $documentType): string
{
    return strtolower(trim((string) preg_replace('/[^a-z0-9]+/i', '-', $documentType), '-'));
}

/**
 * @param array<string, mixed> $record
 */
function buildDocumentFullName(array $record): string
{
    $parts = [
        trim((string) ($record['first_name'] ?? '')),
        trim((string) ($record['middle_name'] ?? '')),
        trim((string) ($record['last_name'] ?? '')),
        trim((string) ($record['suffix'] ?? '')),
    ];

    return trim(implode(' ', array_filter($parts, static fn(string $part): bool => $part !== '')));
}

function getDocumentDate(?string $value): ?DateTimeImmutable
{
    $value = trim((string) $value);
    if ($value === '') {
        return null;
    }

    try {
        return new DateTimeImmutable($value);
    } catch (Exception) {
        return null;
    }
}

function getDocumentIssueDate(?string $processedDate, ?string $requestDate): DateTimeImmutable
{
    return getDocumentDate($processedDate)
        ?? getDocumentDate($requestDate)
        ?? new DateTimeImmutable('today');
}

function getDocumentAge(?DateTimeImmutable $birthDate): ?int
{
    if (!$birthDate) {
        return null;
    }

    $today = new DateTimeImmutable('today');
    if ($birthDate > $today) {
        return null;
    }

    return $birthDate->diff($today)->y;
}

function getYearsResiding(?DateTimeImmutable $residingSince): ?string
{
    if (!$residingSince) {
        return null;
    }

    $today = new DateTimeImmutable('today');
    if ($residingSince > $today) {
        return null;
    }

    $years = $residingSince->diff($today)->y;
    return $years === 1 ? '1 year' : $years . ' years';
}

function getOrdinalDay(DateTimeImmutable $date): string
{
    $day = (int) $date->format('j');
    $lastTwoDigits = $day % 100;
    $suffix = in_array($lastTwoDigits, [11, 12, 13], true)
        ? 'th'
        : match ($day % 10) {
            1 => 'st',
            2 => 'nd',
            3 => 'rd',
            default => 'th',
        };

    return $day . $suffix;
}

function buildDocumentControlNumber(string $documentType, DateTimeImmutable $issueDate, int $requestId): string
{
    $type = strtolower(trim($documentType));
    $codes = [
        'barangay clearance' => 'BC',
        'certificate of residency' => 'CR',
        'certificate of indigency' => 'CI',
        'barangay certificate of indigency' => 'CI',
        'certificate of good moral' => 'GM',
        'certificate of good moral character' => 'GM',
        'first-time job seeker certificate' => 'FJ',
        'first time job seeker certificate' => 'FJ',
    ];

    if (!isset($codes[$type])) {
        // Template configuration reports the user-facing error for unsupported types.
        return '';
    }

    return sprintf('%s-%s-%04d', $codes[$type], $issueDate->format('Y'), $requestId);
}

/**
 * Formats the stored address for the Certificate of Residency template.
 *
 * Strips Region, ZIP code, and "Philippines" suffix. Removes the common
 * "Purok Purok X" duplication so only "Purok X" is printed.
 */
function formatResidencyAddress(string $address): string
{
    // Remove ", Philippines" at the end.
    $address = preg_replace('/,\s*Philippines\s*$/i', '', $address);

    // Remove ", Region ..." (with or without parenthesized name) at the end.
    $address = preg_replace('/,\s*Region\b.*$/i', '', $address);

    // Remove a trailing ZIP code (4-digit number after a comma).
    $address = preg_replace('/,\s*\d{4,5}\s*$/', '', $address);

    // Fix "Purok Purok" duplication (case-insensitive, keep one).
    $address = preg_replace('/\bPurok\s+Purok\b/i', 'Purok', $address);

    return trim($address, ", \t\n\r");
}

/**
 * Formats a years-residing value for display: "12 years" or "1 year".
 *
 * Accepts a raw integer/string or the DB-derived "X year/s" format.
 */
function formatYearsResiding($value): string
{
    $raw = trim((string) $value);
    if ($raw === '') {
        return '';
    }

    // Extract just the number if a unit is already appended.
    $years = (int) $raw;
    return $years === 1 ? '1 year' : $years . ' years';
}
