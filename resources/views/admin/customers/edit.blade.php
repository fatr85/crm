@extends('layouts.app')
@section('title', 'ویرایش مشتری')
@section('content')
<div class="page-heading"><div><span class="eyebrow">مشتریان</span><h1>ویرایش مشتری</h1></div></div>
<form class="card stack-form" method="POST" action="{{ route('admin.customers.update', $customer) }}">@csrf @method('PUT')
    @include('admin.customers._form')
    <button class="button button-primary" type="submit">ذخیره تغییرات</button>
</form>
@endsection
