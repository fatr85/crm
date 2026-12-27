@extends('layouts.app')
@section('title', 'تقویم نوبت‌ها')
@section('content')
<div class="page-heading"><div><span class="eyebrow">نوبت‌دهی</span><h1>تقویم نوبت‌ها</h1></div><span class="badge badge-info">تاریخ شمسی</span></div>
<nav class="main-nav" aria-label="نمای تقویم" data-calendar-view="{{ $calendar['view'] }}">
    @foreach(['day' => 'روزانه', 'week' => 'هفتگی', 'month' => 'ماهانه'] as $view => $label)
        <a href="{{ url()->current() }}?view={{ $view }}&date={{ $calendar['date'] }}" @if($calendar['view'] === $view) aria-current="page" @endif>{{ $label }}</a>
    @endforeach
</nav>
<form class="card stack-form" method="GET" action="{{ url()->current() }}">
    <input type="hidden" name="view" value="{{ $calendar['view'] }}">
    <div class="field"><label for="calendar-date">تاریخ مرجع شمسی</label><input id="calendar-date" name="date" value="{{ $calendar['date'] }}" placeholder="1403/01/01" dir="ltr"><button class="button button-ghost" type="submit">نمایش</button></div>
</form>
<p class="muted">{{ $calendar['label'] }} · {{ $appointments->count() }} نوبت</p>
<div class="grid grid-3">
    <section class="card" style="grid-column:span 2"><h2>نوبت‌های ثبت‌شده</h2>
        @forelse($appointments as $appointment)
            <article class="list-row"><div><strong>{{ \App\Support\JalaliDate::formatDate($appointment->starts_at, 'Y/m/d') }} {{ $appointment->starts_at->format('H:i') }}</strong><div class="muted small">{{ $appointment->doctor->name ?? '' }} · {{ $appointment->animal->name ?? '' }} · {{ $appointment->customer->name ?? '' }}</div></div><span class="badge {{ $appointment->status === 'pending' ? 'badge-warning' : 'badge-info' }}">{{ $appointment->status_label }}</span>
                <details><summary>عملیات</summary><div class="row-actions">
                    @if($appointment->status === 'pending')<form method="POST" action="{{ route('appointments.confirm', $appointment) }}">@csrf<button class="button button-ghost" type="submit">تایید</button></form>@endif
                    <form method="POST" action="{{ route('appointments.cancel', $appointment) }}">@csrf<button class="button button-ghost" type="submit">لغو</button></form>
                </div></details>
            </article>
        @empty
            <p class="empty-state">نوبتی برای این بازه وجود ندارد.</p>
        @endforelse
    </section>
    <section class="card"><h2>رزرو نوبت جدید</h2>
        <form method="POST" action="{{ route($bookingRoute) }}" class="stack-form">@csrf
            <div class="field"><label for="appointment-doctor">پزشک</label><select id="appointment-doctor" name="doctor_id">@foreach($doctors as $doctor)<option value="{{ $doctor->id }}">{{ $doctor->name }}</option>@endforeach</select></div>
            @if(auth()->user()->customer_id)
                <input type="hidden" name="customer_id" value="{{ auth()->user()->customer_id }}">
            @else
                <div class="field"><label for="appointment-customer">مشتری</label><select id="appointment-customer" name="customer_id">@foreach($customers as $customer)<option value="{{ $customer->id }}">{{ $customer->name }}</option>@endforeach</select></div>
            @endif
            <div class="field"><label for="appointment-start">تاریخ و ساعت (شمسی)</label><input id="appointment-start" name="starts_at" placeholder="1403/01/01 09:00" required dir="ltr"></div>
            <div class="field"><label for="appointment-animal">حیوان</label><select id="appointment-animal" name="animal_id">@foreach($animals as $animal)<option value="{{ $animal->id }}">{{ $animal->name }} — {{ $animal->customer?->name }}</option>@endforeach</select></div>
            <button class="button button-primary" type="submit">ثبت نوبت</button>
        </form>
    </section>
</div>
@endsection
