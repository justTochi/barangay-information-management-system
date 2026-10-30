<?php

/**
 * Shared access and output helpers for generated document endpoints.
 */

require_once __DIR__ . '/document-data.php';
require_once __DIR__ . '/data/documents/config/document-fields.php';

/**
 * Stops the request with a clear, non-sensitive plain-text response.
 */
function sendDocumentError(int $statusCode, string $message): never
{
    http_response_code($statusCode);
    header('Content-Type: text/plain; charset=UTF-8');
    echo $message;
    exit;
}

/**
 * @return array{user_id: int, role: string}
 */
function requireDocumentSession(PDO $pdo): array
{
    if (!isset($_SESSION['user_id'], $_SESSION['role'])) {
        sendDocumentError(401, 'Please log in to access generated documents.');
    }

    $role = (string) $_SESSION['role'];
    if (!in_array($role, ['resident', 'admin', 'superadmin'], true)) {
        sendDocumentError(403, 'Your account is not authorized to access generated documents.');
    }

    try {
        $accountStmt = $pdo->prepare('SELECT role, account_status FROM tbl_users WHERE user_id = :user_id LIMIT 1');
        $accountStmt->execute(['user_id' => (int) $_SESSION['user_id']]);
        $account = $accountStmt->fetch(PDO::FETCH_ASSOC);
    } catch (PDOException $exception) {
        error_log('Document session validation error: ' . $exception->getMessage());
        sendDocumentError(500, 'Unable to verify your session right now.');
    }

    if (!$account) {
        unset($_SESSION['user_id'], $_SESSION['username'], $_SESSION['email'], $_SESSION['role']);
        sendDocumentError(401, 'Your session is no longer valid. Please log in again.');
    }

    if ($account['role'] !== $role) {
        unset($_SESSION['user_id'], $_SESSION['username'], $_SESSION['email'], $_SESSION['role']);
        sendDocumentError(403, 'Your session role is no longer valid. Please log in again.');
    }

    if ($account['account_status'] !== 'verified') {
        unset($_SESSION['user_id'], $_SESSION['username'], $_SESSION['email'], $_SESSION['role']);
        sendDocumentError(403, 'Your account is not verified. Please log in again.');
    }

    return [
        'user_id' => (int) $_SESSION['user_id'],
        'role' => $role,
    ];
}

/**
 * Returns document data only when the session is allowed to access its request.
 *
 * @return array<string, int|string|null>
 */
function getAuthorizedDocumentData(PDO $pdo, int $requestId, int $userId, string $role): array
{
    if ($requestId <= 0) {
        sendDocumentError(400, 'A valid document request ID is required.');
    }

    $documentData = getDocumentData($pdo, $requestId);
    if (!$documentData) {
        sendDocumentError(404, 'Document request not found.');
    }

    if ($role === 'resident' && (int) $documentData['resident_user_id'] !== $userId) {
        sendDocumentError(403, 'You are not allowed to access this document request.');
    }

    $status = $documentData['status'];

    if ($status === 'approved') {
        if (!in_array($role, ['admin', 'superadmin'], true)) {
            sendDocumentError(403, 'This document is currently in process and cannot be previewed yet. You will be notified when it is ready.');
        }
        // Admin may access approved (In Process) documents for preview and printing.
    } elseif ($status !== 'completed') {
        // pending, rejected, cancelled — no access for anyone
        $labels = [
            'pending'   => 'This document is still pending review and cannot be previewed yet.',
            'rejected'  => 'This document request was rejected and is not available for preview.',
            'cancelled' => 'This document request was cancelled and is not available for preview.',
        ];
        sendDocumentError(403, $labels[$status] ?? 'This document is available only after the request is completed.');
    }

    $configuration = getDocumentFieldConfiguration();
    if (!isset($configuration[$documentData['document_slug']])) {
        sendDocumentError(422, 'No document template is configured for this request type.');
    }

    return $documentData;
}

/**
 * @param array<string, int|string|null> $documentData
 */
function buildDocumentDownloadFileName(array $documentData): string
{
    $slug = sanitizeDocumentFileNamePart((string) $documentData['document_slug'], 'document');
    $lastName = sanitizeDocumentFileNamePart((string) $documentData['last_name'], 'resident');
    $firstName = sanitizeDocumentFileNamePart((string) $documentData['first_name'], 'resident');
    $requestId = str_pad((string) (int) $documentData['request_id'], 4, '0', STR_PAD_LEFT);

    return $slug . '_' . $lastName . '-' . $firstName . '_REQ-' . $requestId . '.pdf';
}

function sanitizeDocumentFileNamePart(string $value, string $fallback): string
{
    $value = trim((string) preg_replace('/[^A-Za-z0-9_-]+/', '-', $value));
    return $value !== '' ? $value : $fallback;
}
