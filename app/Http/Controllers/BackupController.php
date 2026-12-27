<?php

namespace App\Http\Controllers;

use App\Models\BackupLog;
use App\Services\Backup\BackupService;
use Illuminate\Http\RedirectResponse;
use Illuminate\View\View;

class BackupController extends Controller
{
    public function index(): View
    {
        return view('admin.backups.index', ['logs' => BackupLog::latest()->paginate(20)]);
    }

    public function store(): RedirectResponse
    {
        $log = BackupService::run(request()->user(), true);

        return back()->with('status', 'بکاپ با موفقیت ساخته شد.');
    }
}
