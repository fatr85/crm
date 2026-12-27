<?php

namespace App\Services;

use App\Models\Appointment;
use App\Models\Doctor;
use App\Models\User;
use App\Support\JalaliDate;

final class ReportService
{
    public static function data(User $user, array $filters = []): array
    {
        $from = ! empty($filters['from']) ? JalaliDate::parse($filters['from'])->setTime(0, 0) : null;
        $to = ! empty($filters['to']) ? JalaliDate::parse($filters['to'])->setTime(23, 59, 59) : null;
        $doctorId = $filters['doctor_id'] ?? null;
        $speciesId = $filters['species_id'] ?? null;

        $base = Appointment::query()
            ->when($user->clinic_id, fn ($query, $clinicId) => $query->where('appointments.clinic_id', $clinicId))
            ->when($doctorId, fn ($query, $value) => $query->where('appointments.doctor_id', $value))
            ->when($speciesId, fn ($query, $value) => $query->whereHas('animal.species', fn ($query) => $query->where('animal_species.id', $value)))
            ->when($from, fn ($query, $value) => $query->where('appointments.starts_at', '>=', $value))
            ->when($to, fn ($query, $value) => $query->where('appointments.starts_at', '<=', $value));

        $daily = (clone $base)->where('appointments.status', Appointment::COMPLETED)
            ->selectRaw('DATE(appointments.starts_at) as date, COUNT(*) as total')
            ->groupByRaw('DATE(appointments.starts_at)')->orderBy('date')->get();

        $doctors = Doctor::query()
            ->when($user->clinic_id, fn ($query, $clinicId) => $query->where('clinic_id', $clinicId))
            ->when($doctorId, fn ($query, $value) => $query->where('id', $value))->get()
            ->map(function (Doctor $doctor) use ($base) {
                $appointments = clone $base;
                $appointments->where('appointments.doctor_id', $doctor->id);
                return [
                    'doctor' => $doctor,
                    'visits' => (clone $appointments)->where('appointments.status', Appointment::COMPLETED)->count(),
                    'cancelled' => (clone $appointments)->where('appointments.status', Appointment::CANCELLED)->count(),
                    'no_show' => (clone $appointments)->where('appointments.status', Appointment::NO_SHOW)->count(),
                ];
            })->values();

        $species = (clone $base)->where('appointments.status', Appointment::COMPLETED)
            ->join('animals', 'appointments.animal_id', '=', 'animals.id')
            ->join('animal_species', 'animals.species_id', '=', 'animal_species.id')
            ->selectRaw('animal_species.id as id, animal_species.name as name, COUNT(*) as total')
            ->groupBy('animal_species.id', 'animal_species.name')->orderByDesc('total')->get();

        return compact('daily', 'doctors', 'species', 'from', 'to', 'doctorId', 'speciesId');
    }
}
