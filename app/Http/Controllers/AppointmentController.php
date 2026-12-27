<?php

namespace App\Http\Controllers;

use App\Models\Animal;
use App\Models\Appointment;
use App\Models\Customer;
use App\Models\Doctor;
use App\Services\AppointmentService;
use App\Support\JalaliDate;
use Carbon\Carbon;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\View\View;

class AppointmentController extends Controller
{
    public function doctorIndex(Request $request): View
    {
        return $this->calendar($request, 'doctor');
    }

    public function adminIndex(Request $request): View
    {
        return $this->calendar($request, 'admin');
    }

    public function customerIndex(Request $request): View
    {
        return $this->calendar($request, 'customer');
    }

    public function store(Request $request): RedirectResponse
    {
        AppointmentService::create($request->user(), $request->all());

        return back()->with('status', 'نوبت در انتظار تایید ثبت شد.');
    }

    public function confirm(Request $request, Appointment $appointment): RedirectResponse
    {
        AppointmentService::confirm($request->user(), $appointment);

        return back()->with('status', 'نوبت تایید شد.');
    }

    public function cancel(Request $request, Appointment $appointment): RedirectResponse
    {
        AppointmentService::cancel($request->user(), $appointment);

        return back()->with('status', 'نوبت لغو شد.');
    }

    public function complete(Request $request, Appointment $appointment): RedirectResponse
    {
        AppointmentService::complete($request->user(), $appointment);

        return back()->with('status', 'وضعیت نوبت به انجام‌شده تغییر کرد.');
    }

    public function noShow(Request $request, Appointment $appointment): RedirectResponse
    {
        AppointmentService::noShow($request->user(), $appointment);

        return back()->with('status', 'وضعیت نوبت به عدم حضور تغییر کرد.');
    }

    private function calendar(Request $request, string $scope): View
    {
        $view = in_array($request->query('view'), ['day', 'week', 'month'], true) ? $request->query('view') : 'month';
        try {
            $date = $request->filled('date') ? JalaliDate::parse($request->query('date')) : now();
        } catch (\Throwable) {
            $date = now();
        }
        [$start, $end] = $this->range($date, $view);

        $appointments = Appointment::with(['customer', 'animal', 'doctor'])
            ->whereBetween('starts_at', [$start, $end])
            ->when($scope === 'doctor', fn ($query) => $query->where('doctor_id', $request->user()->doctor_id))
            ->when($scope === 'customer', fn ($query) => $query->where('customer_id', $request->user()->customer_id))
            ->when($request->user()->clinic_id, fn ($query, $clinicId) => $query->where('clinic_id', $clinicId))
            ->orderBy('starts_at')->limit(1000)->get();

        $doctorQuery = Doctor::query()->when($request->user()->clinic_id, fn ($query, $clinicId) => $query->where('clinic_id', $clinicId));
        if ($scope === 'doctor') {
            $doctorQuery->where('id', $request->user()->doctor_id);
        } elseif ($scope === 'customer') {
            $doctorQuery->whereHas('customers', fn ($query) => $query->where('customers.id', $request->user()->customer_id));
        }
        $doctors = $doctorQuery->get();

        $customerQuery = Customer::query()->when($request->user()->clinic_id, fn ($query, $clinicId) => $query->where('clinic_id', $clinicId));
        if ($scope === 'doctor') {
            $customerQuery->whereHas('doctors', fn ($query) => $query->where('doctors.id', $request->user()->doctor_id));
        } elseif ($scope === 'customer') {
            $customerQuery->where('id', $request->user()->customer_id);
        }
        $customers = $customerQuery->get();
        $animalQuery = Animal::query()->when($request->user()->clinic_id, fn ($query, $clinicId) => $query->where('clinic_id', $clinicId));
        if ($scope === 'customer') {
            $animalQuery->where('customer_id', $request->user()->customer_id);
        } elseif ($scope === 'doctor') {
            $animalQuery->whereHas('customer.doctors', fn ($query) => $query->where('doctors.id', $request->user()->doctor_id));
        }
        $animals = $animalQuery->with('customer')->get();
        $bookingRoute = match ($scope) {
            'customer' => 'customer.appointments.store',
            'doctor' => 'doctor.appointments.store',
            default => 'admin.appointments.store',
        };
        $calendar = [
            'view' => $view,
            'date' => JalaliDate::fromGregorian(Carbon::instance($date))->format('Y/m/d'),
            'start' => $start,
            'end' => $end,
            'label' => JalaliDate::formatDate($start, 'Y/m/d') . ' تا ' . JalaliDate::formatDate($end, 'Y/m/d'),
        ];

        return view('appointments.index', compact('appointments', 'doctors', 'customers', 'animals', 'bookingRoute', 'calendar'));
    }

    private function range(\DateTimeInterface $date, string $view): array
    {
        $date = Carbon::instance($date)->setTimezone('Asia/Tehran');
        if ($view === 'day') {
            return [$date->copy()->startOfDay(), $date->copy()->endOfDay()];
        }
        if ($view === 'week') {
            $start = $date->copy()->startOfWeek(Carbon::SATURDAY)->startOfDay();

            return [$start, $start->copy()->addDays(6)->endOfDay()];
        }

        [$year, $month] = JalaliDate::fromGregorian($date)->parts();
        $start = JalaliDate::toGregorian($year, $month, 1);
        $next = $month === 12 ? JalaliDate::toGregorian($year + 1, 1, 1) : JalaliDate::toGregorian($year, $month + 1, 1);
        $end = $next->modify('-1 day')->setTime(23, 59, 59);

        return [Carbon::instance($start), Carbon::instance($end)];
    }
}
