@extends('layouts.app')
@section('title', 'گونه و نژاد حیوانات')
@section('content')
<div class="page-heading"><div><span class="eyebrow">Lookup</span><h1>گونه و نژاد حیوانات</h1></div></div>
<div class="grid grid-3">
    @foreach($species as $item)
        <article class="card"><h2>{{ $item->name }}</h2><p class="muted">{{ $item->breeds->pluck('name')->join('، ') ?: 'نژادی ثبت نشده' }}</p></article>
    @empty
        <p class="empty-state">گونه‌ای تعریف نشده است.</p>
    @endforeach
</div>
<div class="grid grid-3" style="margin-top:20px">
    <form class="card stack-form" method="POST" action="{{ route('admin.lookups.species.store') }}">@csrf<h2>افزودن گونه</h2><div class="field"><label for="species-name">نام گونه</label><input id="species-name" name="name" required></div><button class="button button-primary">ثبت</button></form>
    <form class="card stack-form" method="POST" action="{{ route('admin.lookups.breeds.store') }}">@csrf<h2>افزودن نژاد</h2><div class="field"><label for="breed-species">گونه</label><select id="breed-species" name="species_id">@foreach($species as $item)<option value="{{ $item->id }}">{{ $item->name }}</option>@endforeach</select></div><div class="field"><label for="breed-name">نام نژاد</label><input id="breed-name" name="name" required></div><button class="button button-primary">ثبت</button></form>
</div>
@endsection
