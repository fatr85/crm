@extends('layouts.app')
@section('title', $animal->name)
@section('content')
<div class="page-heading"><div><span class="badge {{ $animal->isVisited() ? 'badge-info' : 'badge-warning' }}">{{ $animal->status_label }}</span><h1>{{ $animal->name }}</h1><p class="muted">{{ $animal->species->name ?? '' }} / {{ $animal->breed->name ?? '' }}</p></div><a class="button button-ghost" href="{{ route('customer.animals.index') }}">بازگشت</a></div>
<div class="grid grid-3">
    <article class="card"><h2>مشخصات</h2><p>جنسیت: {{ $animal->gender === 'female' ? 'ماده' : ($animal->gender === 'male' ? 'نر' : 'نامشخص') }}</p><p>رنگ: {{ $animal->color ?: '—' }}</p><p>حساسیت‌ها: {{ $animal->allergies ?: '—' }}</p></article>
    <article class="card"><h2>عکس حیوان</h2><form method="POST" action="{{ route('customer.animals.photos.store', $animal) }}" enctype="multipart/form-data">@csrf<div class="field"><label for="photo">انتخاب تصویر</label><input id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp"></div><button class="button button-primary">بارگذاری</button></form></article>
    <article class="card"><h2>بیمه یا شناسنامه دامی</h2><form method="POST" action="{{ route('customer.animals.insurances.store', $animal) }}" class="stack-form">@csrf<div class="field"><label for="insurance-number">شماره</label><input id="insurance-number" name="number" required></div><div class="field"><label for="insurance-expiry">انقضا (شمسی)</label><input id="insurance-expiry" name="expiry_date" placeholder="1405/12/29"></div><button class="button button-primary">ثبت</button></form></article>
</div>
@endsection
