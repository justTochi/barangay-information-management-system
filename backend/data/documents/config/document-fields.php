<?php

/**
 * Document template and field placement configuration.
 *
 * Ghostscript is used only for converting generated PDFs into PNG previews.
 */

const BIMS_GHOSTSCRIPT_PATH = 'C:\\Program Files\\gs\\gs10.08.0\\bin\\gswin64c.exe';

/**
 * @return array<string, array{template: string, fields: array<string, array<string, int|string>}>
 */
function getDocumentFieldConfiguration(): array
{
    $indigencyConfiguration = [
        'template' => 'BARANGAY-INDIGENCY.pdf',
        'fields' => [
            'full_name' => ['x' => 74, 'y' => 107.5, 'width' => 84, 'font_size' => 11, 'align' => 'C'],
            'age' => ['x' => 159, 'y' => 107.5, 'width' => 13, 'font_size' => 10, 'align' => 'C'],
            'purpose' => ['x' => 84, 'y' => 147.5, 'width' => 32, 'font_size' => 10, 'align' => 'C'],
            'day' => ['x' => 54, 'y' => 166.75, 'width' => 10, 'font_size' => 9, 'align' => 'C'],
            'month' => ['x' => 73, 'y' => 166.75, 'width' => 24, 'font_size' => 10, 'align' => 'C'],
        ],
    ];

    $goodMoralConfiguration = [
        'template' => 'CERTIFICATION_OF_GOOD-MORAL.pdf',
        'fields' => [
            'full_name' => ['x' => 91, 'y' => 122.25, 'width' => 59, 'font_size' => 11, 'align' => 'C'],
            'age' => ['x' => 152, 'y' => 122.25, 'width' => 7, 'font_size' => 10, 'align' => 'C'],
            'day' => ['x' => 120, 'y' => 174.25, 'width' => 7, 'font_size' => 9, 'align' => 'C'],
            'month' => ['x' => 140, 'y' => 174.25, 'width' => 17, 'font_size' => 10, 'align' => 'C'],
            'year' => ['x' => 158, 'y' => 174.25, 'width' => 15, 'font_size' => 10, 'align' => 'C'],
        ],
    ];

    return [
        'barangay-clearance' => [
            'template' => 'BRGY-CLEARANCE.pdf',
            'fields' => [
                'full_name' => ['x' => 79, 'y' => 103, 'width' => 89, 'font_size' => 11, 'align' => 'C'],
                'age' => ['x' => 168, 'y' => 103, 'width' => 9, 'font_size' => 10, 'align' => 'C'],
                'birth_date' => ['x' => 80, 'y' => 115, 'width' => 35, 'font_size' => 10, 'align' => 'C'],
                'day' => ['x' => 58, 'y' => 161, 'width' => 7, 'font_size' => 10, 'align' => 'C'],
                'month' => ['x' => 81, 'y' => 161, 'width' => 20, 'font_size' => 10, 'align' => 'C'],
                'issue_location' => ['x' => 47, 'y' => 243, 'width' => 31, 'font_size' => 9, 'align' => 'C'],
                'issue_date' => ['x' => 47, 'y' => 249, 'width' => 31, 'font_size' => 9, 'align' => 'C'],
            ],
        ],
        'certificate-of-residency' => [
            'template' => 'CERT-OF-RESIDENCY.pdf',
            'fields' => [
                'full_name' => ['x' => 66, 'y' => 111, 'width' => 120, 'font_size' => 11, 'align' => 'L'],
                'age' => ['x' => 66, 'y' => 117, 'width' => 120, 'font_size' => 11, 'align' => 'L'],
                'birth_date' => ['x' => 66, 'y' => 123, 'width' => 120, 'font_size' => 11, 'align' => 'L'],
                'birthplace' => ['x' => 66, 'y' => 129, 'width' => 120, 'font_size' => 11, 'align' => 'L'],
                'address' => ['x' => 66, 'y' => 135, 'width' => 120, 'font_size' => 11, 'align' => 'L', 'min_font_size' => 8],
                'years_residing' => ['x' => 70, 'y' => 151.5, 'width' => 20, 'font_size' => 10, 'align' => 'C'],
                'day' => ['x' => 58.5, 'y' => 187.25, 'width' => 9, 'font_size' => 9, 'align' => 'C'],
                'month' => ['x' => 78.5, 'y' => 187.25, 'width' => 16, 'font_size' => 10, 'align' => 'C'],
            ],
        ],
        'certificate-of-indigency' => $indigencyConfiguration,
        'barangay-certificate-of-indigency' => $indigencyConfiguration,
        'certificate-of-good-moral' => $goodMoralConfiguration,
        'certificate-of-good-moral-character' => $goodMoralConfiguration,
        'first-time-job-seeker-certificate' => [
            'template' => 'FIRST-TIME-JOB-SEEKER-CERTIFICATE.pdf',
            'fields' => [
                'full_name' => ['x' => 83, 'y' => 109, 'width' => 74, 'font_size' => 11, 'align' => 'C'],
                'age' => ['x' => 158, 'y' => 109, 'width' => 9, 'font_size' => 10, 'align' => 'C'],
                'day' => ['x' => 54, 'y' => 166.75, 'width' => 9, 'font_size' => 9, 'align' => 'C'],
                'month' => ['x' => 78, 'y' => 166.75, 'width' => 12, 'font_size' => 10, 'align' => 'C'],
                'year' => ['x' => 92, 'y' => 166.75, 'width' => 21, 'font_size' => 10, 'align' => 'C'],
            ],
        ],
    ];
}
