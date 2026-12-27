<?php

namespace App\Services;

use App\Models\Appointment;
use App\Models\AppointmentSeries;
use App\Models\User;
use App\Support\JalaliDate;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class AppointmentSeriesService
{
    public static function create(User $user, array $data): AppointmentSeries
    {
        $frequency = $data['frequency'] ?? 'monthly';
        if (! in_array($frequency, ['monthly', 'yearly', 'custom'], true)) {
            throw ValidationException::withMessages(['frequency' => 'تکرار دوره‌ای معتبر نیست.']);
        }

        $startDate = JalaliDate::parse($data['start_date']);
        $endDate = ! empty($data['end_date']) ? JalaliDate::parse($data['end_date']) : null;
        $intervalDays = isset($data['interval_days']) ? (int) $data['interval_days'] : null;
        if ($frequency === 'custom' && (! $intervalDays || $intervalDays < 1 || ! $endDate)) {
            throw ValidationException::withMessages(['interval_days' => 'برای بازه سفارشی، فاصله روز و تاریخ پایان الزامی است.']);
        }
        $endDate ??= $frequency === 'yearly'
            ? Carbon::instance($startDate)->addYears(5)->toDateTime()
            : Carbon::instance($startDate)->addMonths(12)->toDateTime();

        $time = '09:00';
        if (preg_match('/\s+(\d{1,2}:\d{2})/', $data['starts_at'] ?? '', $matches)) {
            $time = $matches[1];
        }

        return DB::transaction(function () use ($user, $data, $frequency, $startDate, $endDate, $intervalDays, $time) {
            $series = AppointmentSeries::create([
                'clinic_id' => $data['clinic_id'] ?? $user->clinic_id,
                'doctor_id' => $data['doctor_id'] ?? $user->doctor_id,
                'customer_id' => $data['customer_id'] ?? $user->customer_id,
                'animal_id' => $data['animal_id'],
                'vaccine_type_id' => $data['vaccine_type_id'] ?? null,
                'frequency' => $frequency,
                'interval_days' => $intervalDays,
                'start_date' => $startDate->format('Y-m-d'),
                'end_date' => $endDate->format('Y-m-d'),
                'active' => true,
            ]);

            $occurrences = self::occurrences($frequency, $startDate, $endDate, $intervalDays);
            foreach ($occurrences as $date) {
                $jalali = JalaliDate::fromGregorian($date);
                AppointmentService::create($user, [
                    ...$data,
                    'appointment_series_id' => $series->id,
                    'starts_at' => $jalali->format('Y/m/d') . ' ' . $time,
                ], false);
            }

            return $series;
        });
    }

    public static function cancel(User $user, AppointmentSeries $series): void
    {
        if ($user->doctor_id) {
            abort_unless((int) $user->doctor_id === (int) $series->doctor_id, 404);
        } else {
            abort_unless($user->can('appointments.manage'), 403);
            if ($user->clinic_id) {
                abort_unless((int) $user->clinic_id === (int) $series->clinic_id, 404);
            }
        }

        DB::transaction(function () use ($series) {
            $series->update(['active' => false]);
            $series->appointments()->active()->update(['status' => Appointment::CANCELLED]);
        });
    }

    private static function occurrences(string $frequency, \DateTimeInterface $start, \DateTimeInterface $end, ?int $intervalDays): array
    {
        $dates = [];
        $limit = $frequency === 'custom' ? 104 : ($frequency === 'yearly' ? 10 : 24);
        for ($index = 0; $index < $limit; $index++) {
            $date = match ($frequency) {
                'yearly' => Carbon::instance($start)->addYearsNoOverflow($index),
                'custom' => Carbon::instance($start)->addDays($index * $intervalDays),
                default => Carbon::instance($start)->addMonthsNoOverflow($index),
            };
            if ($date->greaterThan($end)) {
                break;
            }
            $dates[] = $date;
        }

        if (! $dates) {
            throw ValidationException::withMessages(['start_date' => 'هیچ نوبتی در بازه دوره‌ای ایجاد نمی‌شود.']);
        }

        return $dates;
    }
}
