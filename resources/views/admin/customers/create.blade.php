@extends('layouts.app')
@section('title', 'افزودن مشتری')
@section('content')
<div class="page-heading"><div><span class="eyebrow">مشتریان</span><h1>افزودن مشتری</h1></div></div>
<form class="card stack-form" method="POST" action="{{ route('admin.customers.store') }}">@csrf
    @include('admin.customers._form')
    <button class="button button-primary" type="submit">ثبت مشتری</button>
</form>
@endsection
