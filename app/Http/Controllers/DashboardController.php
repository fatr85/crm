<?php

namespace App\Http\Controllers;

use App\Models\Animal;
use App\Models\Appointment;
use App\Models\AppointmentSeries;
use App\Models\Customer;
use App\Models\Doctor;
use Illuminate\Http\Request;
use Illuminate\View\View;

class DashboardController extends Controller
{
    public function admin(Request $request): View
    {
        $clinicId = $request->user()->clinic_id;
        $scope = fn ($query) => $query->when($clinicId, fn ($query, $id) => $query->where('clinic_id', $id));

        return view('dashboards.admin', [
            'customersCount' => $scope(Customer::query())->count(),
            'doctorsCount' => $scope(Doctor::query())->count(),
            'appointmentsCount' => $scope(Appointment::query())->count(),
            'todayAppointments' => $scope(Appointment::query())->with(['doctor', 'customer'])->whereDate('starts_at', today())->orderBy('starts_at')->limit(8)->get(),
        ]);
    }

    public function doctor(Request $request): View
    {
        $appointments = Appointment::with(['customer', 'animal'])
            ->where('doctor_id', $request->user()->doctor_id)
            ->where('starts_at', '>=', now()->subDay())
            ->orderBy('starts_at')->limit(10)->get();

        return view('dashboards.doctor', compact('appointments'));
    }

    public function customer(Request $request): View
    {
        $customer = $request->user()->customer;
        $upcoming = $customer ? Appointment::with(['doctor', 'animal'])
            ->where('customer_id', $customer->id)
            ->where('starts_at', '>=', now()->subHour())
            ->where('status', '!=', Appointment::CANCELLED)
            ->orderBy('starts_at')->limit(5)->get() : collect();
        $animals = $customer ? Animal::with(['species', 'breed'])->where('customer_id', $customer->id)->get() : collect();
        $vaccines = $customer ? AppointmentSeries::with(['vaccineType', 'animal'])
            ->where('customer_id', $customer->id)->where('active', true)
            ->whereNotNull('vaccine_type_id')->orderBy('end_date')->limit(5)->get() : collect();

        return view('dashboards.customer', compact('upcoming', 'animals', 'vaccines'));
    }

    public function reception(Request $request): View
    {
        return view('dashboards.reception', [
            'appointmentsCount' => Appointment::when($request->user()->clinic_id, fn ($query, $id) => $query->where('clinic_id', $id))->count(),
        ]);
    }
}
