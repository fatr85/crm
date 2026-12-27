@extends('layouts.app')
@section('title', 'گزارش‌های کلینیک')
@section('content')
<div class="page-heading"><div><span class="eyebrow">گزارش‌گیری</span><h1>گزارش‌های کلینیک</h1></div><div class="row-actions"><a class="button button-ghost" href="{{ route('admin.reports.export', request()->query()) }}">خروجی CSV</a><a class="button button-ghost" href="{{ route('admin.reports.pdf', request()->query()) }}">خروجی PDF</a></div></div>
<form class="card stack-form" method="GET" action="{{ route('admin.reports.index') }}">
    <div class="grid grid-3"><div class="field"><label for="from">از تاریخ (شمسی)</label><input id="from" name="from" value="{{ $filters['from'] ?? '' }}" placeholder="1403/01/01"></div><div class="field"><label for="to">تا تاریخ (شمسی)</label><input id="to" name="to" value="{{ $filters['to'] ?? '' }}" placeholder="1403/01/31"></div><div class="field"><label for="doctor">پزشک</label><select id="doctor" name="doctor_id"><option value="">همه پزشکان</option>@foreach(\App\Models\Doctor::all() as $doctor)<option value="{{ $doctor->id }}" {{ ($filters['doctor_id'] ?? null) == $doctor->id ? 'selected' : '' }}>{{ $doctor->name }}</option>@endforeach</select></div></div>
    <button class="button button-primary" type="submit">اعمال فیلتر</button>
</form>
<div class="grid grid-3" style="margin-top:20px">
    <section class="card"><h2>مراجعین روزانه</h2>@forelse($report['daily'] as $day)<div class="list-row"><span>{{ \App\Support\JalaliDate::formatDate(\Carbon\Carbon::parse($day->date)) }}</span><strong>{{ $day->total }}</strong></div>@empty<p class="empty-state">داده‌ای برای این بازه وجود ندارد.</p>@endforelse</section>
    <section class="card" style="grid-column:span 2"><h2>عملکرد پزشکان</h2><table class="data-table"><thead><tr><th>پزشک</th><th>ویزیت</th><th>لغو</th><th>عدم حضور</th></tr></thead><tbody>@foreach($report['doctors'] as $row)<tr><td>{{ $row['doctor']->name }}</td><td>{{ $row['visits'] }}</td><td>{{ $row['cancelled'] }}</td><td>{{ $row['no_show'] }}</td></tr>@endforeach</tbody></table></section>
</div>
<section class="card" style="margin-top:20px"><h2>بیشترین مراجعین به تفکیک نوع حیوان</h2>@foreach($report['species'] as $item)<div class="list-row"><span>{{ $item->name }}</span><strong>{{ $item->total }}</strong></div>@endforeach</section>
@endsection
