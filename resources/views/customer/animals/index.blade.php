@extends('layouts.app')
@section('title', 'حیوانات من')
@section('content')
<div class="page-heading"><div><span class="eyebrow">حیوانات من</span><h1>حیوانات من</h1></div><button class="button button-primary" type="button" data-modal-open="animal-modal">افزودن حیوان</button></div>
<div class="grid grid-3">
    @forelse($animals as $animal)
        <a class="card animal-card {{ $animal->isVisited() ? 'is-visited' : 'is-unvisited' }}" href="{{ route('customer.animals.show', $animal) }}">
            <div class="animal-card-top"><span class="badge {{ $animal->isVisited() ? 'badge-info' : 'badge-warning' }}">{{ $animal->status_label }}</span><span>{{ $animal->species->name ?? '' }}</span></div>
            <h2>{{ $animal->name }}</h2><p class="muted">{{ $animal->breed->name ?? 'نژاد نامشخص' }}</p>
        </a>
    @empty
        <div class="card empty-state"><h2>هنوز حیوانی اضافه نشده است</h2><p>با دکمه «افزودن حیوان» اولین حیوان خود را ثبت کنید.</p></div>
    @endforelse
</div>

<dialog id="animal-modal" class="modal" aria-labelledby="animal-modal-title">
    <div class="modal-header"><h2 id="animal-modal-title">افزودن حیوان</h2><button type="button" class="button button-ghost" data-modal-close aria-label="بستن">×</button></div>
    <form method="POST" action="{{ route('customer.animals.store') }}" class="stack-form">@csrf
        <div class="field"><label for="animal-name">نام حیوان</label><input id="animal-name" name="name" required></div>
        <div class="field"><label for="animal-species">گونه</label><select id="animal-species" name="species_id" required><option value="">انتخاب کنید</option>@foreach($species as $item)<option value="{{ $item->id }}">{{ $item->name }}</option>@endforeach</select></div>
        <div class="field"><label for="animal-breed">نژاد</label><select id="animal-breed" name="breed_id"><option value="">انتخاب کنید</option>@foreach($species as $item)@foreach($item->breeds as $breed)<option value="{{ $breed->id }}" data-species="{{ $item->id }}">{{ $item->name }} — {{ $breed->name }}</option>@endforeach @endforeach</select></div>
        <div class="field"><label for="animal-gender">جنسیت</label><select id="animal-gender" name="gender" required><option value="unknown">نامشخص</option><option value="female">ماده</option><option value="male">نر</option></select></div>
        <div class="field"><label for="animal-birth">تاریخ تولد (شمسی)</label><input id="animal-birth" name="birth_date" placeholder="1403/01/01" dir="ltr"></div>
        <div class="field"><label for="animal-weight">وزن (کیلوگرم)</label><input id="animal-weight" name="weight" type="number" step="0.01" min="0" dir="ltr"></div>
        <div class="field"><label for="animal-color">رنگ</label><input id="animal-color" name="color"></div>
        <div class="field"><label for="animal-allergies">حساسیت‌ها</label><textarea id="animal-allergies" name="allergies"></textarea></div>
        <button class="button button-primary" type="submit">ثبت حیوان</button>
    </form>
</dialog>
@endsection
