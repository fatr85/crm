@extends('layouts.app')
@section('title', 'تعطیلات و بسته‌شدن')
@section('content')
<div class="page-heading"><div><span class="eyebrow">تقویم کاری</span><h1>تعطیلات و روزهای غیرکاری</h1></div></div>
<div class="grid grid-3">
<section class="card"><h2>تعطیل رسمی/پزشک</h2><form method="POST" action="{{ route('admin.holidays.store') }}" class="stack-form">@csrf<div class="field"><label>عنوان</label><input name="title" required></div><div class="field"><label>تاریخ شمسی</label><input name="date" placeholder="1403/01/01" required></div><div class="field"><label>پزشک (اختیاری)</label><select name="doctor_id"><option value="">همه پزشکان</option>@foreach($doctors as $doctor)<option value="{{ $doctor->id }}">{{ $doctor->name }}</option>@endforeach</select></div><button class="button button-primary">ثبت تعطیلی</button></form></section>
<section class="card" style="grid-column:span 2"><h2>بازه بسته‌شدن</h2><form method="POST" action="{{ route('admin.closures.store') }}" class="stack-form">@csrf<div class="grid grid-3"><div class="field"><label>عنوان</label><input name="title" required></div><div class="field"><label>از تاریخ</label><input name="start_date" required></div><div class="field"><label>تا تاریخ</label><input name="end_date" required></div></div><button class="button button-primary">ثبت بازه</button></form></section>
</div>
<section class="card" style="margin-top:20px"><h2>تعطیلات ثبت‌شده</h2>@foreach($holidays as $holiday)<div class="list-row"><span>{{ $holiday->title }} — {{ \App\Support\JalaliDate::formatDate($holiday->date) }}</span><span>{{ $holiday->doctor?->name ?? 'همه پزشکان' }}</span></div>@endforeach</section>
<section class="card" style="margin-top:20px"><h2>بازه‌های بسته</h2>@foreach($closures as $closure)<div class="list-row"><span>{{ $closure->title }}</span><span>{{ \App\Support\JalaliDate::formatDate($closure->start_date) }} تا {{ \App\Support\JalaliDate::formatDate($closure->end_date) }}</span></div>@endforeach</section>
@endsection
