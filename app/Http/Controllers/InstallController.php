<?php

namespace App\Http\Controllers;

use App\Services\InstallerService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\View\View;
use Throwable;

class InstallController extends Controller
{
    public function create(): View
    {
        return view('install.index', ['requirements' => InstallerService::requirements()]);
    }

    public function store(Request $request): RedirectResponse
    {
        $request->merge(['db_connection' => $request->input('db_connection', 'mysql')]);
        $data = $request->validate([
            'db_connection' => ['required', 'in:mysql,mariadb,sqlite'],
            'db_host' => ['required_if:db_connection,mysql,mariadb', 'nullable', 'string', 'max:190'],
            'db_port' => ['required_if:db_connection,mysql,mariadb', 'nullable', 'integer', 'min:1', 'max:65535'],
            'db_database' => ['required', 'string', 'max:190'],
            'db_username' => ['nullable', 'string', 'max:190'],
            'db_password' => ['nullable', 'string', 'max:500'],
            'admin_name' => ['required', 'string', 'max:190'],
            'admin_email' => ['required', 'email', 'max:190'],
            'admin_mobile' => ['nullable', 'string', 'max:30'],
            'admin_password' => ['required', 'string', 'min:8', 'max:72'],
            'clinic_name' => ['required', 'string', 'max:190'],
            'app_url' => ['nullable', 'url', 'max:500'],
        ], [
            'db_host.required_if' => 'نشانی سرور پایگاه‌داده الزامی است.',
            'db_database.required' => 'نام پایگاه‌داده را وارد کنید.',
            'admin_email.required' => 'ایمیل مدیر را وارد کنید.',
            'admin_password.required' => 'رمز مدیر را وارد کنید.',
            'admin_password.min' => 'رمز مدیر دست‌کم ۸ کاراکتر باشد.',
            'clinic_name.required' => 'نام کلینیک را وارد کنید.',
        ]);

        try {
            (new InstallerService())->install($data);
        } catch (Throwable) {
            return back()->withInput($request->except(['db_password', 'admin_password']))
                ->withErrors(['install' => 'نصب انجام نشد. اطلاعات پایگاه‌داده، دسترسی پوشه‌ها و افزونه‌های PHP را بررسی کنید.']);
        }

        return redirect()->route('login')->with('status', 'نصب با موفقیت انجام شد. اکنون با حساب مدیر وارد شوید.');
    }
}
