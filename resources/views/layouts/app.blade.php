<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
    @php
        $brandName = \App\Support\Settings::get('app_name', config('app.name'));
        $primaryColor = \App\Support\Settings::get('primary_color', '#087f6a');
        $footerText = \App\Support\Settings::get('footer_text', 'سامانه مدیریت کلینیک دامپزشکی و پت‌شاپ');
    @endphp
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <title>@yield('title', $brandName)</title>
    <style>:root{--primary:{{ $primaryColor }};--primary-dark:{{ $primaryColor }}}</style>
    <link rel="stylesheet" href="{{ asset('css/app.css') }}">
</head>
<body>
    <a class="skip-link" href="#main-content">پرش به محتوای اصلی</a>
    <header class="site-header">
        <div class="container header-inner">
            <a class="brand" href="{{ auth()->check() ? url(auth()->user()->dashboardPath()) : url('/login') }}">
                <span class="brand-mark" aria-hidden="true">🐾</span>
                <span>{{ $brandName }}</span>
            </a>
            @auth
                <nav class="main-nav" aria-label="منوی اصلی">
                    @if(auth()->user()->hasRole('admin'))
                        <a href="{{ url('/admin') }}">مدیریت</a>
                        <a href="{{ url('/settings') }}">تنظیمات</a>
                    @elseif(auth()->user()->hasRole('doctor'))
                        <a href="{{ url('/doctor') }}">تقویم پزشک</a>
                    @elseif(auth()->user()->hasRole('reception'))
                        <a href="{{ url('/reception') }}">پذیرش</a>
                    @else
                        <a href="{{ url('/customer') }}">داشبورد</a>
                    @endif
                </nav>
                <form method="POST" action="{{ route('logout') }}" class="logout-form">
                    @csrf
                    <button type="submit" class="button button-ghost">خروج</button>
                </form>
            @endauth
        </div>
    </header>

    <main id="main-content" class="container main-content">
        @if(session('status'))
            <div class="alert alert-success" role="status">{{ session('status') }}</div>
        @endif
        @if($errors->any())
            <div class="alert alert-error" role="alert">
                <ul>
                    @foreach($errors->all() as $error)
                        <li>{{ $error }}</li>
                    @endforeach
                </ul>
            </div>
        @endif
        @if(isset($error))
            <div class="alert alert-error" role="alert">{{ $error }}</div>
        @endif
        @yield('content')
    </main>
    <footer class="site-footer container">{{ $footerText }}</footer>
    <script src="{{ asset('js/app.js') }}" defer></script>
</body>
</html>
