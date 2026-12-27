@extends('layouts.app')
@section('title', 'داشبورد مشتری')
@section('content')
<div class="page-heading"><div><span class="eyebrow">پنل مشتری</span><h1>داشبورد مشتری</h1></div><a class="button button-primary" href="{{ route('customer.animals.index') }}">مدیریت حیوانات</a></div>
<div class="grid grid-3">
    <article class="card"><h2>نوبت‌های پیش‌رو</h2>
        @forelse($upcoming as $appointment)
            <div class="list-row"><div><strong>{{ \App\Support\JalaliDate::formatDate($appointment->starts_at, 'Y/m/d') }} {{ $appointment->starts_at->format('H:i') }}</strong><div class="muted small">{{ $appointment->doctor?->name }} · {{ $appointment->animal?->name }}</div></div><span class="badge {{ $appointment->status === 'pending' ? 'badge-warning' : 'badge-info' }}">{{ $appointment->status_label }}</span></div>
        @empty<p class="empty-state">هنوز نوبت پیش‌رویی ثبت نشده است.</p>@endforelse
        <a href="{{ route('customer.appointments.index') }}">مشاهده تقویم و رزرو</a>
    </article>
    <article class="card"><h2>حیوانات من</h2>
        @forelse($animals as $animal)<a class="list-row animal-card {{ $animal->isVisited() ? 'is-visited' : 'is-unvisited' }}" href="{{ route('customer.animals.show', $animal) }}"><span>{{ $animal->name }}<br><small class="muted">{{ $animal->species?->name }}</small></span><span class="badge {{ $animal->isVisited() ? 'badge-info' : 'badge-warning' }}">{{ $animal->status_label }}</span></a>@empty<p class="empty-state">هنوز حیوانی ثبت نشده است.</p>@endforelse
    </article>
    <article class="card"><h2>یادآوری واکسن</h2>
        @forelse($vaccines as $series)<div class="list-row"><div><strong>{{ $series->vaccineType?->name }}</strong><div class="muted small">{{ $series->animal?->name }} · سررسید {{ \App\Support\JalaliDate::formatDate($series->end_date) }}</div></div></div>@empty<p class="empty-state">یادآوری واکسنی نزدیک سررسید وجود ندارد.</p>@endforelse
    </article>
</div>
@endsection
