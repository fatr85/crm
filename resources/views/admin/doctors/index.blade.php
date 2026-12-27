@extends('layouts.app')
@section('title', 'مدیریت پزشکان')
@section('content')
<div class="page-heading"><div><span class="eyebrow">سازمان‌دهی</span><h1>مدیریت پزشکان</h1></div></div>
<div class="grid grid-3">
    <section class="card"><h2>پزشک جدید</h2><form method="POST" action="{{ route('admin.doctors.store') }}" class="stack-form">@csrf
        <div class="field"><label for="name">نام</label><input id="name" name="name" required></div>
        <div class="field"><label for="mobile">موبایل</label><input id="mobile" name="mobile" dir="ltr"></div>
        <div class="field"><label for="specialization">تخصص</label><input id="specialization" name="specialization"></div>
        <button class="button button-primary" type="submit">ثبت پزشک</button>
    </form></section>
    <section class="card" style="grid-column:span 2"><h2>پزشکان</h2>@forelse($doctors as $doctor)<article class="list-row"><div><strong>{{ $doctor->name }}</strong><div class="muted small">{{ $doctor->specialization }} · ویزیت {{ $doctor->visit_duration }} دقیقه</div></div><form method="POST" action="{{ route('admin.doctors.destroy', $doctor) }}">@csrf@method('DELETE')<button class="button button-ghost" type="submit">حذف نرم</button></form></article>@empty<p class="empty-state">پزشکی ثبت نشده است.</p>@endforelse</section>
</div>
<section class="card" style="margin-top:20px"><h2>شیفت هفتگی</h2>@foreach($doctors as $doctor)<details><summary>{{ $doctor->name }}</summary><form method="POST" action="{{ route('admin.doctors.schedule', $doctor) }}" class="stack-form">@csrf<div class="grid grid-3"><div class="field"><label>روز هفته (۱=دوشنبه)</label><input type="number" name="day_of_week" min="1" max="7" required></div><div class="field"><label>شروع</label><input type="time" name="start_time" required></div><div class="field"><label>پایان</label><input type="time" name="end_time" required></div></div><button class="button button-primary" type="submit">افزودن شیفت</button></form></details>@endforeach</section>
@endsection
