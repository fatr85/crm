@extends('layouts.app')

@section('title', 'ورود | ' . config('app.name'))

@section('content')
<section class="auth-card" aria-labelledby="login-title">
    <div class="auth-intro">
        <span class="eyebrow">ورود امن</span>
        <h1 id="login-title">خوش آمدید</h1>
        <p>برای دسترسی به پنل کلینیک، اطلاعات حساب خود را وارد کنید.</p>
    </div>
    <form method="POST" action="{{ route('login.store') }}" class="stack-form">
        @csrf
        <div class="field">
            <label for="login">ایمیل یا شماره موبایل</label>
            <input id="login" name="login" type="text" value="{{ old('login') }}" required autocomplete="username" dir="ltr" placeholder="example@example.com">
        </div>
        <div class="field">
            <label for="password">رمز عبور</label>
            <input id="password" name="password" type="password" required autocomplete="current-password" dir="ltr">
        </div>
        <label class="checkbox-field">
            <input type="checkbox" name="remember" value="1"> مرا به خاطر بسپار
        </label>
        <button type="submit" class="button button-primary button-full">ورود به سامانه</button>
    </form>
    <p class="muted small">دسترسی به داده‌های کلینیک فقط پس از احراز هویت ممکن است.</p>
</section>
@endsection
