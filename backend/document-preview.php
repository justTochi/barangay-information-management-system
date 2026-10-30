<?php

/**
 * Secure PNG preview for approved or completed document requests.
 */

session_start();

require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/document-access.php';
require_once __DIR__ . '/document-build.php';

$session = requireDocumentSession($pdo);
$requestId = filter_input(INPUT_GET, 'request_id', FILTER_VALIDATE_INT);
$documentData = getAuthorizedDocumentData($pdo, (int) $requestId, $session['user_id'], $session['role']);

if (!is_file(BIMS_GHOSTSCRIPT_PATH)) {
    sendDocumentError(500, 'Document preview service is unavailable because Ghostscript is not configured.');
}

$temporaryBase = tempnam(sys_get_temp_dir(), 'bims-preview-');
if ($temporaryBase === false) {
    sendDocumentError(500, 'Unable to prepare the document preview.');
}

$pdfPath = $temporaryBase . '.pdf';
$pngPath = $temporaryBase . '.png';
@unlink($temporaryBase);

try {
    $pdfContent = buildDocumentPdf($documentData);
    if (file_put_contents($pdfPath, $pdfContent) === false) {
        throw new RuntimeException('Unable to create temporary PDF.');
    }

    $command = escapeshellarg(BIMS_GHOSTSCRIPT_PATH)
        . ' -dSAFER -dBATCH -dNOPAUSE -sDEVICE=png16m -r150'
        . ' -sOutputFile=' . escapeshellarg($pngPath)
        . ' ' . escapeshellarg($pdfPath)
        . ' 2>&1';

    $output = [];
    $exitCode = 0;
    exec($command, $output, $exitCode);
    if ($exitCode !== 0 || !is_file($pngPath)) {
        throw new RuntimeException('Ghostscript preview conversion failed.');
    }

    $pngContent = file_get_contents($pngPath);
    if ($pngContent === false) {
        throw new RuntimeException('Unable to read generated PNG.');
    }

    header('Content-Type: image/png');
    header('Content-Length: ' . strlen($pngContent));
    header('Cache-Control: private, no-store');
    echo $pngContent;
} catch (Throwable $exception) {
    error_log('Document Preview Error: ' . $exception->getMessage());
    sendDocumentError(500, 'Unable to generate the document preview right now.');
} finally {
    if (is_file($pdfPath)) {
        unlink($pdfPath);
    }
    if (is_file($pngPath)) {
        unlink($pngPath);
    }
}
