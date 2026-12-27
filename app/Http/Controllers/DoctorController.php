<?php

namespace App\Http\Controllers;

use App\Models\Customer;
use App\Models\Doctor;
use App\Services\AuditService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\View\View;

class DoctorController extends Controller
{
    public function index(Request $request): View
    {
        $doctors = Doctor::with('customers')->when($request->user()->clinic_id, fn ($query, $clinicId) => $query->where('clinic_id', $clinicId))->latest()->get();

        return view('admin.doctors.index', compact('doctors'));
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:190'],
            'mobile' => ['nullable', 'string', 'max:30', Rule::unique('doctors', 'mobile')],
            'email' => ['nullable', 'email', 'max:190', Rule::unique('doctors', 'email')],
            'specialization' => ['nullable', 'string', 'max:190'],
            'active' => ['sometimes', 'boolean'],
            'visit_duration' => ['sometimes', 'integer', 'min:5', 'max:240'],
            'rest_duration' => ['sometimes', 'integer', 'min:0', 'max:120'],
            'customer_ids' => ['sometimes', 'array'],
            'customer_ids.*' => ['integer', 'exists:customers,id'],
        ]);
        $clinicId = $request->user()->clinic_id ?? $request->user()->clinic?->id;
        if (! $clinicId) {
            abort(422, 'ابتدا کلینیک را در نصب‌کننده بسازید.');
        }
        $data['clinic_id'] = $clinicId;
        $data['created_by'] = $request->user()->id;
        $data['active'] = $request->boolean('active', true);
        $customerIds = $data['customer_ids'] ?? [];
        unset($data['customer_ids']);
        $doctor = Doctor::create($data);
        $doctor->customers()->sync(Customer::where('clinic_id', $clinicId)->whereIn('id', $customerIds)->pluck('id'));
        AuditService::log($request->user(), 'doctor.created', 'doctor', $doctor->id, [], $doctor->toArray());

        return redirect()->route('admin.doctors.index')->with('status', 'پزشک با موفقیت ثبت شد.');
    }

    public function schedule(Request $request, Doctor $doctor): RedirectResponse
    {
        $this->ensureClinic($request, $doctor);
        $data = $request->validate([
            'day_of_week' => ['required', 'integer', 'min:1', 'max:7'],
            'start_time' => ['required', 'date_format:H:i'],
            'end_time' => ['required', 'date_format:H:i', 'after:start_time'],
            'visit_duration' => ['sometimes', 'integer', 'min:5', 'max:240'],
            'rest_duration' => ['sometimes', 'integer', 'min:0', 'max:120'],
        ]);
        $doctor->schedules()->create($data);
        AuditService::log($request->user(), 'doctor.schedule_created', 'doctor', $doctor->id, [], $data);

        return back()->with('status', 'شیفت هفتگی ثبت شد.');
    }

    public function destroy(Request $request, Doctor $doctor): RedirectResponse
    {
        $this->ensureClinic($request, $doctor);
        $doctor->delete();
        AuditService::log($request->user(), 'doctor.deleted', 'doctor', $doctor->id, $doctor->toArray(), []);

        return back()->with('status', 'پزشک به‌صورت نرم حذف شد.');
    }

    private function ensureClinic(Request $request, Doctor $doctor): void
    {
        if ($request->user()->clinic_id && (int) $request->user()->clinic_id !== (int) $doctor->clinic_id) {
            abort(404);
        }
    }
}
