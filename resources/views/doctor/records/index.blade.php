@extends('layouts.app')
@section('title', 'پرونده ' . $animal->name)
@section('content')
<div class="page-heading"><div><span class="eyebrow">پرونده درمانی</span><h1>{{ $animal->name }}</h1><p class="muted">{{ $animal->customer->name ?? '' }}</p></div><a class="button button-ghost" href="{{ url('/doctor') }}">بازگشت</a></div>
<div class="grid grid-3">
    <section class="card"><h2>تاریخچه پرونده</h2>
        <div class="timeline">
        @forelse($records as $record)
            <article class="timeline-item"><span class="timeline-dot"></span><div><strong>{{ $record->title }}</strong><div class="muted small">{{ \App\Support\JalaliDate::formatDate($record->record_date) }} · {{ $record->doctor->name ?? '' }}</div><p>{{ $record->diagnosis ?: $record->symptoms }}</p>
                <form method="POST" action="{{ route('doctor.records.destroy', $record) }}">@csrf @method('DELETE')<button class="button button-ghost" type="submit">حذف نرم</button></form>
            </div></article>
        @empty
            <p class="empty-state">هنوز پرونده‌ای ثبت نشده است.</p>
        @endforelse
        </div>
    </section>
    <section class="card" style="grid-column:span 2"><h2>ثبت بیماری یا تشخیص جدید</h2>
        <form method="POST" action="{{ route('doctor.records.store', $animal) }}" class="stack-form">@csrf
            <div class="field"><label for="record-title">عنوان</label><input id="record-title" name="title" required></div>
            <div class="field"><label for="record-date">تاریخ ویزیت (شمسی)</label><input id="record-date" name="record_date" required placeholder="1403/01/01" dir="ltr"></div>
            <div class="field"><label for="catalog">از کاتالوگ بیماری</label><select id="catalog" name="diagnosis_catalog_id"><option value="">مورد جدید</option>@foreach($catalog as $item)<option value="{{ $item->id }}">{{ $item->title }}</option>@endforeach</select></div>
            <div class="field"><label for="new-diagnosis">تعریف بیماری جدید</label><input id="new-diagnosis" name="new_diagnosis_title"></div>
            <div class="field"><label for="symptoms">علائم</label><textarea id="symptoms" name="symptoms"></textarea></div>
            <div class="field"><label for="diagnosis">تشخیص</label><textarea id="diagnosis" name="diagnosis"></textarea></div>
            <div class="field"><label for="treatment">درمان</label><textarea id="treatment" name="treatment"></textarea></div>
            <div class="field"><label for="prescription">نسخه</label><textarea id="prescription" name="prescription"></textarea></div>
            <div class="field"><label for="follow-up">تاریخ پیگیری (شمسی)</label><input id="follow-up" name="follow_up" dir="ltr"></div>
            <button class="button button-primary" type="submit">ثبت پرونده</button>
        </form>
    </section>
</div>
@endsection
