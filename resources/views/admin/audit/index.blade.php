@extends('layouts.app')
@section('title', 'لاگ و مانیتورینگ')
@section('content')
<div class="page-heading"><div><span class="eyebrow">مانیتورینگ</span><h1>{{ $timeline ? 'Timeline ' . $timeline : 'لاگ کامل سیستم' }}</h1></div><a class="button button-ghost" href="{{ route('admin.audit.export', request()->query()) }}">خروجی CSV</a></div>
<nav class="main-nav" aria-label="Timelineها"><a href="{{ route('admin.audit.index') }}">همه لاگ‌ها</a><a href="{{ route('admin.audit.customers') }}">مشتریان</a><a href="{{ route('admin.audit.doctors') }}">پزشکان</a></nav>
<form class="card stack-form" method="GET"> <div class="grid grid-3">
    <div class="field"><label for="search">جستجوی متنی</label><input id="search" name="search" value="{{ request('search') }}"></div>
    <div class="field"><label for="severity">سطح اهمیت</label><select id="severity" name="severity"><option value="">همه</option><option value="info">اطلاعاتی</option><option value="warning">هشدار</option><option value="error">خطا</option></select></div>
    <div class="field"><label for="ip">IP</label><input id="ip" name="ip" value="{{ request('ip') }}" dir="ltr"></div>
    </div><button class="button button-primary" type="submit">اعمال فیلتر</button></form>
<section class="card" style="margin-top:20px"><h2>رویدادها</h2>
    @forelse($logs as $log)
        <article class="list-row"><div><strong>{{ $log->action }}</strong><div class="muted small">{{ $log->entity_type }} #{{ $log->entity_id }} · {{ $log->user?->name ?? 'سیستم' }} · {{ $log->ip_address }}</div></div><div><span class="badge {{ $log->severity === 'info' ? 'badge-info' : 'badge-warning' }}">{{ $log->severity }}</span><time class="muted small">{{ $log->created_at?->format('Y-m-d H:i') }}</time></div></article>
    @empty
        <p class="empty-state">رویدادی matching فیلتر پیدا نشد.</p>
    @endforelse
    {{ $logs->links() }}
</section>
@endsection
