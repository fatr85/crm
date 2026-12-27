<?php

namespace App\Http\Controllers;

use App\Models\Closure as ClinicClosure;
use App\Models\Doctor;
use App\Models\Holiday;
use App\Services\AuditService;
use App\Support\JalaliDate;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\View\View;

class ScheduleController extends Controller
{
    public function index(Request $request): View
    {
        $query = fn ($model) => $model::query()->when($request->user()->clinic_id, fn ($query, $clinicId) => $query->where('clinic_id', $clinicId));

        return view('admin.schedules.index', [
            'holidays' => $query(Holiday::class)->with('doctor')->orderBy('date')->get(),
            'closures' => $query(ClinicClosure::class)->with('doctor')->orderBy('start_date')->get(),
            'doctors' => Doctor::when($request->user()->clinic_id, fn ($query, $clinicId) => $query->where('clinic_id', $clinicId))->get(),
        ]);
    }

    public function holiday(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:190'],
            'date' => ['required', 'string'],
            'doctor_id' => ['nullable', 'integer', 'exists:doctors,id'],
        ]);
        $this->ensureDoctorClinic($request, $data['doctor_id'] ?? null);
        $data['clinic_id'] = $request->user()->clinic_id;
        $data['date'] = JalaliDate::parse($data['date'])->format('Y-m-d');
        $holiday = Holiday::create($data);
        AuditService::log($request->user(), 'holiday.created', 'holiday', $holiday->id, [], $holiday->toArray());

        return back()->with('status', 'تعطیلی ثبت شد.');
    }

    public function closure(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:190'],
            'start_date' => ['required', 'string'],
            'end_date' => ['required', 'string', 'after_or_equal:start_date'],
            'doctor_id' => ['nullable', 'integer', 'exists:doctors,id'],
        ]);
        $this->ensureDoctorClinic($request, $data['doctor_id'] ?? null);
        $data['clinic_id'] = $request->user()->clinic_id;
        $data['start_date'] = JalaliDate::parse($data['start_date'])->format('Y-m-d');
        $data['end_date'] = JalaliDate::parse($data['end_date'])->format('Y-m-d');
        $closure = ClinicClosure::create($data);
        AuditService::log($request->user(), 'closure.created', 'closure', $closure->id, [], $closure->toArray());

        return back()->with('status', 'بازه تعطیلی ثبت شد.');
    }

    private function ensureDoctorClinic(Request $request, ?int $doctorId): void
    {
        if ($doctorId && $request->user()->clinic_id) {
            abort_unless(Doctor::where('id', $doctorId)->where('clinic_id', $request->user()->clinic_id)->exists(), 404);
        }
    }
}
