@extends('layouts.app')
@section('title', 'مدیریت مشتریان')
@section('content')
<div class="page-heading"><div><span class="eyebrow">مشتریان</span><h1>مدیریت مشتریان</h1></div><a class="button button-primary" href="{{ route('admin.customers.create') }}">افزودن مشتری</a></div>
<div class="card">
    @forelse($customers as $customer)
        <article class="list-row">
            <div><strong>{{ $customer->name }}</strong><div class="muted small" dir="ltr">{{ $customer->mobile }}</div></div>
            <div class="row-actions"><a href="{{ route('admin.customers.edit', $customer) }}">ویرایش</a>
                <form method="POST" action="{{ route('admin.customers.destroy', $customer) }}">@csrf @method('DELETE')<button class="button button-ghost" type="submit">حذف</button></form>
            </div>
        </article>
    @empty
        <p class="empty-state">مشتری ثبت نشده است.</p>
    @endforelse
    {{ $customers->links() }}
</div>
@endsection
