@extends('layouts.app')
@section('title', 'داشبورد مدیریت')
@section('content')
<div class="page-heading"><div><span class="eyebrow">پنل مدیریت</span><h1>داشبورد کلینیک</h1></div></div>
<div class="grid grid-3">
    <article class="card stat-card"><span>مشتریان</span><strong>{{ $customersCount }}</strong></article>
    <article class="card stat-card"><span>پزشکان</span><strong>{{ $doctorsCount }}</strong></article>
    <article class="card stat-card"><span>نوبت‌ها</span><strong>{{ $appointmentsCount ?? 0 }}</strong></article>
</div>
@endsection
