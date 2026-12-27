@extends('layouts.app')
@section('title', 'بکاپ و بازیابی')
@section('content')
<div class="page-heading"><div><span class="eyebrow">امنیت</span><h1>بکاپ‌های دیتابیس و فایل‌ها</h1></div><form method="POST" action="{{ route('admin.backups.store') }}">@csrf<button class="button button-primary" type="submit">ساخت بکاپ دستی</button></form></div>
@if(session('status'))<div class="alert alert-success">{{ session('status') }}</div>@endif
<div class="card"><p class="muted">Cron روزانه اجرا می‌شود. فایل‌ها خارج از public و با دسترسی محدود نگه‌داری می‌شوند.</p></div>
<section class="card" style="margin-top:20px"><table class="data-table"><thead><tr><th>زمان</th><th>نوع</th><th>وضعیت</th><th>پیام</th></tr></thead><tbody>@foreach($logs as $log)<tr><td>{{ $log->created_at->format('Y-m-d H:i') }}</td><td>{{ $log->type }}</td><td>{{ $log->status }}</td><td>{{ $log->message }}</td></tr>@endforeach</tbody></table></section>
@endsection
