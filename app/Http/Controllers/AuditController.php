<?php

namespace App\Http\Controllers;

use App\Services\AuditService;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\View\View;

class AuditController extends Controller
{
    public function index(Request $request): View
    {
        return $this->render($request);
    }

    public function customers(Request $request): View
    {
        $request->merge(['entity_type' => 'customer']);

        return $this->render($request, 'مشتریان');
    }

    public function doctors(Request $request): View
    {
        $request->merge(['entity_type' => 'doctor']);

        return $this->render($request, 'پزشکان');
    }

    public function export(Request $request): Response
    {
        $logs = AuditService::query($request->user(), $request->all())->latest('created_at')->get();
        $handle = fopen('php://temp', 'r+');
        fwrite($handle, "\xEF\xBB\xBF");
        fputcsv($handle, ['زمان', 'کاربر', 'عملیات', 'موجودیت', 'شناسه', 'IP', 'اهمیت']);
        foreach ($logs as $log) {
            fputcsv($handle, [$log->created_at?->format('Y-m-d H:i:s'), $log->user?->name, $log->action, $log->entity_type, $log->entity_id, $log->ip_address, $log->severity]);
        }
        rewind($handle);
        $csv = stream_get_contents($handle);
        fclose($handle);

        return response($csv, 200, ['Content-Type' => 'text/csv; charset=UTF-8', 'Content-Disposition' => 'attachment; filename="audit-log.csv"']);
    }

    private function render(Request $request, ?string $timeline = null): View
    {
        $logs = AuditService::query($request->user(), $request->all())->latest('created_at')->paginate(50);

        return view('admin.audit.index', compact('logs', 'timeline'));
    }
}
