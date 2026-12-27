<?php

namespace App\Support;

/**
 * Small dependency-free PDF writer for operational reports.
 * Text is encoded as UTF-16BE hex strings so the document remains valid UTF-8 input.
 */
final class PdfGenerator
{
    public function generate(array $lines): string
    {
        $stream = "BT\n/F1 12 Tf\n50 800 Td\n";
        foreach (array_slice($lines, 0, 45) as $line) {
            $hex = bin2hex(mb_convert_encoding((string) $line, 'UTF-16BE', 'UTF-8'));
            $stream .= '<' . $hex . '> Tj\n0 -22 Td\n';
        }
        $stream .= "ET";

        $objects = [
            1 => '<< /Type /Catalog /Pages 2 0 R >>',
            2 => '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            3 => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
            4 => '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
            5 => '<< /Length ' . strlen($stream) . " >>\nstream\n" . $stream . "\nendstream",
        ];

        $pdf = "%PDF-1.4\n";
        $offsets = [0];
        foreach ($objects as $number => $object) {
            $offsets[$number] = strlen($pdf);
            $pdf .= $number . " 0 obj\n" . $object . "\nendobj\n";
        }
        $xref = strlen($pdf);
        $pdf .= "xref\n0 6\n0000000000 65535 f \n";
        for ($index = 1; $index <= 5; $index++) {
            $pdf .= sprintf("%010d 00000 n \n", $offsets[$index]);
        }
        $pdf .= "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" . $xref . "\n%%EOF";

        return $pdf;
    }
}
