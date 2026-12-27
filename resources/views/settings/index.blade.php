@extends('layouts.app')
@section('title', 'تنظیمات کلینیک')
@section('content')
<div class="page-heading"><div><span class="eyebrow">مدیریت</span><h1>تنظیمات کلینیک</h1></div></div>
<form class="card stack-form" method="POST" action="{{ route('settings.store') }}">
    @csrf
    <fieldset><legend>اطلاعات کلینیک</legend>
        <div class="grid grid-3">
            <div class="field"><label for="clinic_name">نام کلینیک</label><input id="clinic_name" name="clinic_name" value="{{ old('clinic_name', $clinic?->name ?? \App\Support\Settings::get('clinic_name', '')) }}" required></div>
            <div class="field"><label for="clinic_phone">تلفن</label><input id="clinic_phone" name="clinic_phone" value="{{ old('clinic_phone', $clinic?->phone ?? '') }}" dir="ltr"></div>
            <div class="field"><label for="clinic_hours">ساعات فعالیت</label><input id="clinic_hours" name="clinic_hours" value="{{ old('clinic_hours', \App\Support\Settings::get('clinic_hours', '')) }}"></div>
        </div>
        <div class="field"><label for="clinic_address">نشانی</label><textarea id="clinic_address" name="clinic_address">{{ old('clinic_address', $clinic?->address ?? '') }}</textarea></div>
    </fieldset>
    <fieldset><legend>برندینگ و وایت‌لیبل</legend>
        <div class="grid grid-3">
            <div class="field"><label for="app_name">نام نمایشی سامانه</label><input id="app_name" name="app_name" value="{{ old('app_name', \App\Support\Settings::get('app_name', config('app.name'))) }}" required></div>
            <div class="field"><label for="primary_color">رنگ اصلی</label><input id="primary_color" name="primary_color" type="color" value="{{ old('primary_color', \App\Support\Settings::get('primary_color', '#176b5b')) }}"></div>
            <div class="field"><label for="persian_digits">نمایش ارقام فارسی</label><select id="persian_digits" name="persian_digits"><option value="1" @selected(old('persian_digits', \App\Support\Settings::get('persian_digits', true)) == 1)>فعالسازی</option><option value="0" @selected(old('persian_digits', \App\Support\Settings::get('persian_digits', true)) == 0)>اعداد انگلیسی</option></select></div>
        </div>
        <div class="field"><label for="footer_text">متن فوتر</label><input id="footer_text" name="footer_text" value="{{ old('footer_text', \App\Support\Settings::get('footer_text', '')) }}"></div>
    </fieldset>
    <fieldset><legend>پیش‌فرض نوبت‌دهی</legend>
        <div class="grid grid-3">
            @foreach(['visit_duration' => 'مدت ویزیت (دقیقه)', 'rest_duration' => 'استراحت (دقیقه)', 'booking_daily_limit' => 'سقف روزانه', 'booking_weekly_limit' => 'سقف هفتگی', 'unvisited_animal_limit' => 'سقف حیوان ویزیت‌نشده', 'cancellation_deadline_minutes' => 'مهلت لغو (دقیقه)'] as $key => $label)
                <div class="field"><label for="{{ $key }}">{{ $label }}</label><input id="{{ $key }}" name="{{ $key }}" type="number" value="{{ old($key, \App\Support\Settings::get($key, ['visit_duration' => 30, 'rest_duration' => 5, 'booking_daily_limit' => 2, 'booking_weekly_limit' => 5, 'unvisited_animal_limit' => 3, 'cancellation_deadline_minutes' => 120][$key])) }}"></div>
            @endforeach
        </div>
    </fieldset>
    <fieldset><legend>امنیت و نشست</legend>
        <div class="grid grid-3">
            <div class="field"><label for="password_min_length">حداقل طول رمز</label><input id="password_min_length" name="password_min_length" type="number" value="{{ old('password_min_length', \App\Support\Settings::get('password_min_length', 10)) }}"></div>
            <div class="field"><label for="session_lifetime">عمر نشست (دقیقه)</label><input id="session_lifetime" name="session_lifetime" type="number" value="{{ old('session_lifetime', \App\Support\Settings::get('session_lifetime', 120)) }}"></div>
            <div class="field"><label for="login_max_attempts">حداکثر تلاش ورود</label><input id="login_max_attempts" name="login_max_attempts" type="number" value="{{ old('login_max_attempts', \App\Support\Settings::get('login_max_attempts', 5)) }}"></div>
            <div class="field"><label for="login_lockout_minutes">زمان قفل (دقیقه)</label><input id="login_lockout_minutes" name="login_lockout_minutes" type="number" value="{{ old('login_lockout_minutes', \App\Support\Settings::get('login_lockout_minutes', 5)) }}"></div>
        </div>
    </fieldset>
    <fieldset><legend>پیام‌رسان و بکاپ</legend>
        <div class="grid grid-3">
            <div class="field"><label for="messenger_driver"> Adapter پیام‌رسان</label><select id="messenger_driver" name="messenger_driver"><option value="telegram" @selected(\App\Support\Settings::get('messenger_driver', 'telegram') === 'telegram')>Telegram</option><option value="bale" @selected(\App\Support\Settings::get('messenger_driver') === 'bale')>Bale</option></select></div>
            <div class="field"><label for="backup_bot_token">توکن ربات (رمزگذاری‌شده)</label><input id="backup_bot_token" name="backup_bot_token" type="password" autocomplete="off" placeholder="برای تغییر، مقدار جدید وارد کنید"></div>
            <div class="field"><label for="backup_chat_id">شناسه چت</label><input id="backup_chat_id" name="backup_chat_id" type="password" autocomplete="off" placeholder="شناسه مقصد"></div>
            <div class="field"><label for="backup_encryption_key">کلید رمزنگاری بکاپ</label><input id="backup_encryption_key" name="backup_encryption_key" type="password" autocomplete="off"></div>
            <div class="field"><label for="backup_schedule">زمان Cron</label><input id="backup_schedule" name="backup_schedule" value="{{ old('backup_schedule', \App\Support\Settings::get('backup_schedule', '0 2 * * *')) }}" dir="ltr"></div>
            <div class="field"><label for="backup_retention">تعداد نسخه نگهداری</label><input id="backup_retention" name="backup_retention" type="number" value="{{ old('backup_retention', \App\Support\Settings::get('backup_retention', 7)) }}"></div>
        </div>
    </fieldset>
    <button class="button button-primary" type="submit">ذخیره تنظیمات</button>
</form>
<form method="POST" action="{{ route('account.logout-all-devices') }}" class="card stack-form">
    @csrf
    <div class="field"><label for="logout_password">رمز عبور برای خروج از همه دستگاه‌ها</label><input id="logout_password" type="password" name="password" required autocomplete="current-password"></div>
    <button class="button button-ghost" type="submit">خروج از همه دستگاه‌ها</button>
</form>
@endsection
