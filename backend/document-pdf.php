<?php

/**
 * Secure PDF download or print view for approved or completed document requests.
 */

session_start();

require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/document-access.php';
require_once __DIR__ . '/document-build.php';

$session = requireDocumentSession($pdo);
if (!in_array($session['role'], ['admin', 'superadmin'], true)) {
    sendDocumentError(403, 'Only administrators can access generated document PDFs.');
}

$requestId = filter_input(INPUT_GET, 'request_id', FILTER_VALIDATE_INT);
$mode = strtolower(trim((string) ($_GET['mode'] ?? 'download')));
if (!in_array($mode, ['download', 'print'], true)) {
    sendDocumentError(400, 'The document PDF mode must be download or print.');
}
$documentData = getAuthorizedDocumentData($pdo, (int) $requestId, $session['user_id'], $session['role']);

if ($mode === 'print' && strtolower((string) $documentData['status']) === 'completed') {
    sendDocumentError(403, 'Printing is not available for completed document requests. Only In Process requests can be printed.');
}

try {
    $pdfContent = buildDocumentPdf($documentData);
    $fileName = buildDocumentDownloadFileName($documentData);

    header('Content-Type: application/pdf');
    header('Content-Length: ' . strlen($pdfContent));
    $disposition = $mode === 'print' ? 'inline' : 'attachment';
    header('Content-Disposition: ' . $disposition . '; filename="' . $fileName . '"');
    header('Cache-Control: private, no-store');
    echo $pdfContent;
} catch (Throwable $exception) {
    error_log('Document PDF Error: ' . $exception->getMessage());
    sendDocumentError(500, 'Unable to generate the document PDF right now.');
}
