@extends('layouts.app')
@section('title', 'نصب سامانه')
@section('content')
<div class="page-heading"><div><span class="eyebrow">راه‌اندازی اولیه</span><h1>نصب سامانه</h1></div></div>
<div class="card"><h2>بررسی محیط</h2><ul>@foreach($requirements['extensions'] as $extension => $loaded)<li>{{ $extension }}: {{ $loaded ? 'در دسترس' : 'ناموجود — قبل از نصب فعال کنید' }}</li>@endforeach</ul><p class="muted">پوشه‌های storage و bootstrap/cache باید قابل‌نوشتن باشند.</p></div>
<form class="card stack-form" method="POST" action="{{ route('install.store') }}">
    @csrf
    <fieldset><legend>پایگاه‌داده</legend>
        <div class="grid grid-3">
            <div class="field"><label for="db_connection">نوع پایگاه‌داده</label><select id="db_connection" name="db_connection"><option value="mysql">MySQL</option><option value="mariadb">MariaDB</option><option value="sqlite">SQLite (فقط توسعه)</option></select></div>
            <div class="field"><label for="db_host">سرور</label><input id="db_host" name="db_host" value="{{ old('db_host', 'localhost') }}" dir="ltr"></div>
            <div class="field"><label for="db_port">پورت</label><input id="db_port" name="db_port" value="{{ old('db_port', '3306') }}" dir="ltr"></div>
            <div class="field"><label for="db_database">نام دیتابیس</label><input id="db_database" name="db_database" value="{{ old('db_database') }}" required dir="ltr"></div>
            <div class="field"><label for="db_username">کاربر دیتابیس</label><input id="db_username" name="db_username" value="{{ old('db_username') }}" dir="ltr"></div>
            <div class="field"><label for="db_password">رمز دیتابیس</label><input id="db_password" name="db_password" type="password" autocomplete="off" dir="ltr"></div>
        </div>
    </fieldset>
    <fieldset><legend>کلینیک و مدیر</legend>
        <div class="grid grid-3">
            <div class="field"><label for="clinic_name">نام کلینیک</label><input id="clinic_name" name="clinic_name" value="{{ old('clinic_name') }}" required></div>
            <div class="field"><label for="admin_name">نام مدیر</label><input id="admin_name" name="admin_name" value="{{ old('admin_name') }}" required></div>
            <div class="field"><label for="admin_email">ایمیل مدیر</label><input id="admin_email" name="admin_email" type="email" value="{{ old('admin_email') }}" required dir="ltr"></div>
            <div class="field"><label for="admin_mobile">موبایل مدیر</label><input id="admin_mobile" name="admin_mobile" value="{{ old('admin_mobile') }}" dir="ltr"></div>
            <div class="field"><label for="admin_password">رمز مدیر</label><input id="admin_password" name="admin_password" type="password" required autocomplete="new-password" dir="ltr"></div>
            <div class="field"><label for="app_url">نشانی سامانه</label><input id="app_url" name="app_url" type="url" value="{{ old('app_url', url('/')) }}" dir="ltr"></div>
        </div>
    </fieldset>
    <button class="button button-primary" type="submit">اجرا و قفل نصب</button>
</form>
@endsection
