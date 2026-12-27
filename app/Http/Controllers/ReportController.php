<?php

namespace App\Http\Controllers;

use App\Services\ReportService;
use App\Support\PdfGenerator;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\View\View;

class ReportController extends Controller
{
    public function index(Request $request): View
    {
        $report = ReportService::data($request->user(), $request->all());

        return view('admin.reports.index', ['report' => $report, 'filters' => $request->all()]);
    }

    public function export(Request $request): Response
    {
        $report = ReportService::data($request->user(), $request->all());
        $handle = fopen('php://temp', 'r+');
        fwrite($handle, "\xEF\xBB\xBF");
        fputcsv($handle, ['پزشک', 'ویزیت', 'لغو', 'عدم حضور']);
        foreach ($report['doctors'] as $row) {
            fputcsv($handle, [$row['doctor']->name, $row['visits'], $row['cancelled'], $row['no_show']]);
        }
        rewind($handle);
        $csv = stream_get_contents($handle);
        fclose($handle);

        return response($csv, 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="clinic-report.csv"',
        ]);
    }

    public function pdf(Request $request): Response
    {
        $report = ReportService::data($request->user(), $request->all());
        $lines = ['Veterinary Clinic Report', 'Doctor | Visits | Cancelled | No-show'];
        foreach ($report['doctors'] as $row) {
            $lines[] = $row['doctor']->name . ' | ' . $row['visits'] . ' | ' . $row['cancelled'] . ' | ' . $row['no_show'];
        }

        return response((new PdfGenerator())->generate($lines), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'inline; filename="clinic-report.pdf"',
        ]);
    }
}
