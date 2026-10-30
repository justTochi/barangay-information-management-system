<?php

use setasign\Fpdi\Tcpdf\Fpdi;

require_once dirname(__DIR__) . '/vendor/autoload.php';
require_once __DIR__ . '/data/documents/config/document-fields.php';

/**
 * Builds a filled document PDF from its configured background template.
 *
 * @param array<string, int|string|null> $documentData
 */
function buildDocumentPdf(array $documentData): string
{
    $documentType = trim((string) ($documentData['document_type'] ?? ''));
    $documentSlug = trim((string) ($documentData['document_slug'] ?? getDocumentSlug($documentType)));
    $configuration = getDocumentFieldConfiguration();

    if (!isset($configuration[$documentSlug])) {
        throw new RuntimeException('No template configuration is available for this document type.');
    }

    $documentConfiguration = $configuration[$documentSlug];
    $templatePath = __DIR__ . '/data/documents/templates/' . $documentConfiguration['template'];
    if (!is_file($templatePath)) {
        throw new RuntimeException('The configured document template could not be found.');
    }

    $pdf = new Fpdi('P', 'mm');
    $pdf->SetCreator('BIMS');
    $pdf->SetTitle($documentType);
    $pdf->setPrintHeader(false);
    $pdf->setPrintFooter(false);
    $pdf->SetMargins(0, 0, 0);
    $pdf->SetAutoPageBreak(false, 0);

    $pageCount = $pdf->setSourceFile($templatePath);
    if ($pageCount < 1) {
        throw new RuntimeException('The configured document template has no pages.');
    }

    $template = $pdf->importPage(1);
    $pageSize = $pdf->getTemplateSize($template);
    $pdf->AddPage($pageSize['orientation'], [$pageSize['width'], $pageSize['height']]);
    $pdf->useTemplate($template, 0, 0, $pageSize['width'], $pageSize['height'], true);

    // Certificate-of-residency address: show only up to province.
    if ($documentSlug === 'certificate-of-residency' && isset($documentData['address'])) {
        $documentData['address'] = formatResidencyAddress((string) $documentData['address']);
    }

    // Format years_residing as "12 years" / "1 year".
    if (isset($documentData['years_residing'])) {
        $documentData['years_residing'] = formatYearsResiding($documentData['years_residing']);
    }

    foreach ($documentConfiguration['fields'] as $fieldName => $field) {
        $value = (string) ($documentData[$fieldName] ?? '');
        writeDocumentField($pdf, $field, $value);
    }

    return $pdf->Output('', 'S');
}

/**
 * @param array<string, int|string> $field
 */
function writeDocumentField(Fpdi $pdf, array $field, string $value): void
{
    $value = trim((string) preg_replace('/[\r\n]+/', ' ', $value));
    if ($value === '') {
        return;
    }

    $x = (float) ($field['x'] ?? 0);
    $y = (float) ($field['y'] ?? 0);
    $width = (float) ($field['width'] ?? 0);
    $fontSize = (float) ($field['font_size'] ?? 10);
    $alignment = (string) ($field['align'] ?? 'L');

    if ($width <= 0) {
        throw new RuntimeException('A configured document field is missing a valid width.');
    }

    $minimumFontSize = (float) ($field['min_font_size'] ?? 6.0);
    do {
        $pdf->SetFont('times', '', $fontSize);
        $textWidth = $pdf->GetStringWidth($value);
        if ($textWidth <= $width || $fontSize <= $minimumFontSize) {
            break;
        }
        $fontSize -= 0.5;
    } while (true);

    $pdf->SetXY($x, $y);
    if ($textWidth <= $width) {
        $pdf->Cell($width, 4.5, $value, 0, 0, $alignment, false, '', 0, false, 'T', 'M');
        return;
    }

    $pdf->MultiCell($width, 3.5, $value, 0, $alignment, false, 1, $x, $y, true, 0, false, true, 0, 'T', false);
}
