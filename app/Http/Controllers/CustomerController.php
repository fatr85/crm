<?php

namespace App\Http\Controllers;

use App\Models\Clinic;
use App\Models\Customer;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\View\View;

class CustomerController extends Controller
{
    public function index(Request $request): View
    {
        $customers = Customer::query()
            ->when($request->user()->clinic_id, fn ($query, $clinicId) => $query->where('clinic_id', $clinicId))
            ->latest()->paginate(20);

        return view('admin.customers.index', compact('customers'));
    }

    public function create(): View
    {
        return view('admin.customers.create');
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $this->validated($request);
        $data['clinic_id'] = $request->user()->clinic_id ?? Clinic::query()->value('id');
        $data['created_by'] = $request->user()->id;
        $customer = Customer::create($data);

        return redirect()->route('admin.customers.index')->with('status', 'مشتری با موفقیت ثبت شد.');
    }

    public function show(Request $request, Customer $customer): RedirectResponse
    {
        $this->ensureClinic($request, $customer);

        return redirect()->route('admin.customers.edit', $customer);
    }

    public function edit(Request $request, Customer $customer): View
    {
        $this->ensureClinic($request, $customer);

        return view('admin.customers.edit', compact('customer'));
    }

    public function update(Request $request, Customer $customer): RedirectResponse
    {
        $this->ensureClinic($request, $customer);
        $customer->update($this->validated($request, $customer));

        return redirect()->route('admin.customers.index')->with('status', 'اطلاعات مشتری به‌روزرسانی شد.');
    }

    public function destroy(Request $request, Customer $customer): RedirectResponse
    {
        $this->ensureClinic($request, $customer);
        $customer->delete();

        return redirect()->route('admin.customers.index')->with('status', 'مشتری به‌صورت نرم حذف شد.');
    }

    private function validated(Request $request, ?Customer $customer = null): array
    {
        return $request->validate([
            'name' => ['required', 'string', 'max:190'],
            'mobile' => ['required', 'string', 'max:30', Rule::unique('customers', 'mobile')->ignore($customer?->id)],
            'email' => ['nullable', 'email', 'max:190', Rule::unique('customers', 'email')->ignore($customer?->id)],
            'address' => ['nullable', 'string', 'max:1000'],
            'national_code' => ['nullable', 'string', 'max:20', Rule::unique('customers', 'national_code')->ignore($customer?->id)],
            'notes' => ['nullable', 'string'],
        ], [
            'name.required' => 'نام مشتری الزامی است.',
            'mobile.required' => 'شماره موبایل الزامی است.',
            'mobile.unique' => 'این شماره موبایل قبلاً ثبت شده است.',
            'email.email' => 'فرمت ایمیل صحیح نیست.',
        ]);
    }

    private function ensureClinic(Request $request, Customer $customer): void
    {
        if ($request->user()->clinic_id && $request->user()->clinic_id !== $customer->clinic_id) {
            abort(404);
        }
    }
}
