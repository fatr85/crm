<?php

namespace App\Services;

use App\Models\Appointment;
use App\Models\Animal;
use App\Models\BookingLimit;
use App\Models\Closure;
use App\Models\Customer;
use App\Models\Doctor;
use App\Models\Holiday;
use App\Models\User;
use App\Support\Settings;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class AppointmentService
{
    public static function create(User $user, array $data, bool $enforceLimits = true): Appointment
    {
        $start = self::parseStart($data['starts_at']);
        $doctor = Doctor::query()->findOrFail($data['doctor_id'] ?? $user->doctor_id);
        $customer = Customer::query()->findOrFail($data['customer_id'] ?? $user->customer_id);
        $animal = Animal::query()->findOrFail($data['animal_id']);
        self::authorizeBooking($user, $doctor, $customer, $animal);

        $duration = (int) ($data['visit_duration'] ?? $doctor->visit_duration ?? 30);
        $rest = (int) ($data['rest_duration'] ?? $doctor->rest_duration ?? 5);
        $end = $start->copy()->addMinutes($duration);

        return DB::transaction(function () use ($user, $doctor, $customer, $animal, $start, $end, $rest, $data, $enforceLimits) {
            $doctor = Doctor::query()->where('id', $doctor->id)->lockForUpdate()->firstOrFail();
            self::assertWithinSchedule($doctor, $start, $end);
            self::assertNotClosed($doctor, $start);
            self::assertNoOverlap($doctor, $start, $end, $rest);
            if ($enforceLimits) {
                self::assertBookingLimits($customer, $start);
            }

            $appointment = Appointment::create([
                'clinic_id' => $doctor->clinic_id,
                'doctor_id' => $doctor->id,
                'customer_id' => $customer->id,
                'animal_id' => $animal->id,
                'appointment_series_id' => $data['appointment_series_id'] ?? null,
                'starts_at' => $start,
                'ends_at' => $end,
                'rest_duration' => $rest,
                'status' => Appointment::PENDING,
                'notes' => $data['notes'] ?? null,
                'created_by' => $user->id,
            ]);
            AuditService::log($user, 'appointment.created', 'appointment', $appointment->id, [], $appointment->toArray());

            return $appointment;
        });
    }

    public static function confirm(User $user, Appointment $appointment): Appointment
    {
        self::authorizeDoctor($user, $appointment);
        if ($appointment->status !== Appointment::PENDING) {
            throw ValidationException::withMessages(['status' => 'فقط نوبت در انتظار تایید قابل تایید است.']);
        }
        $oldStatus = $appointment->status;
        $appointment->update(['status' => Appointment::CONFIRMED]);
        AuditService::log($user, 'appointment.confirmed', 'appointment', $appointment->id, ['status' => $oldStatus], ['status' => Appointment::CONFIRMED]);

        return $appointment->fresh();
    }

    public static function cancel(User $user, Appointment $appointment): Appointment
    {
        if ($user->customer_id) {
            if ((int) $appointment->customer_id !== (int) $user->customer_id) {
                abort(404);
            }
            $limit = self::limitFor($appointment->customer, $appointment->clinic_id);
            $deadline = $limit->cancellation_deadline_minutes;
            if ($appointment->starts_at->lessThanOrEqualTo(now()->addMinutes($deadline))) {
                throw ValidationException::withMessages([
                    'cancellation_deadline' => 'لغو نوبت توسط مشتری تا مهلت تعیین‌شده امکان‌پذیر نیست.',
                ]);
            }
        } else {
            self::authorizeDoctor($user, $appointment);
        }

        $oldStatus = $appointment->status;
        $appointment->update(['status' => Appointment::CANCELLED]);
        AuditService::log($user, 'appointment.cancelled', 'appointment', $appointment->id, ['status' => $oldStatus], ['status' => Appointment::CANCELLED]);

        return $appointment->fresh();
    }

    public static function complete(User $user, Appointment $appointment): Appointment
    {
        self::authorizeDoctor($user, $appointment);
        $oldStatus = $appointment->status;
        $appointment->update(['status' => Appointment::COMPLETED]);
        AuditService::log($user, 'appointment.completed', 'appointment', $appointment->id, ['status' => $oldStatus], ['status' => Appointment::COMPLETED]);
        $animal = $appointment->animal;
        if (! $animal->visited_at) {
            $animal->forceFill(['visited_at' => now()])->save();
        }

        return $appointment->fresh();
    }

    public static function noShow(User $user, Appointment $appointment): Appointment
    {
        self::authorizeDoctor($user, $appointment);
        $oldStatus = $appointment->status;
        $appointment->update(['status' => Appointment::NO_SHOW]);
        AuditService::log($user, 'appointment.no_show', 'appointment', $appointment->id, ['status' => $oldStatus], ['status' => Appointment::NO_SHOW]);

        return $appointment->fresh();
    }

    private static function authorizeBooking(User $user, Doctor $doctor, Customer $customer, Animal $animal): void
    {
        if ($animal->customer_id !== $customer->id) {
            abort(422, 'حیوان به مشتری انتخاب‌شده تعلق ندارد.');
        }

        if ($user->customer_id) {
            if ((int) $user->customer_id !== (int) $customer->id) {
                abort(403);
            }
            if (! $doctor->customers()->where('customers.id', $customer->id)->exists()) {
                abort(403, 'این پزشک به مشتری اختصاص نیافته است.');
            }

            return;
        }

        if ($user->doctor_id) {
            if ((int) $user->doctor_id !== (int) $doctor->id) {
                abort(403);
            }
            if (! $doctor->customers()->where('customers.id', $customer->id)->exists()) {
                abort(404);
            }

            return;
        }

        if (! $user->can('appointments.manage')) {
            abort(403);
        }
        if ($user->clinic_id && $user->clinic_id !== $doctor->clinic_id) {
            abort(404);
        }
    }

    private static function authorizeDoctor(User $user, Appointment $appointment): void
    {
        if ($user->doctor_id) {
            if ((int) $user->doctor_id !== (int) $appointment->doctor_id) {
                abort(404);
            }

            return;
        }
        if (! $user->can('appointments.manage')) {
            abort(403);
        }
        if ($user->clinic_id && $user->clinic_id !== $appointment->clinic_id) {
            abort(404);
        }
    }

    private static function parseStart(string $value): Carbon
    {
        $value = trim($value);
        if (preg_match('/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/', $value, $matches)) {
            $date = \App\Support\JalaliDate::toGregorian((int) $matches[1], (int) $matches[2], (int) $matches[3]);
            $date = $date->setTime((int) $matches[4], (int) $matches[5], (int) ($matches[6] ?? 0));

            return Carbon::instance($date)->setTimezone('Asia/Tehran');
        }

        try {
            return Carbon::parse($value, 'Asia/Tehran');
        } catch (\Throwable $exception) {
            throw ValidationException::withMessages(['starts_at' => 'تاریخ و ساعت نوبت معتبر نیست.']);
        }
    }

    private static function assertWithinSchedule(Doctor $doctor, Carbon $start, Carbon $end): void
    {
        $startMinutes = (int) $start->format('H') * 60 + (int) $start->format('i');
        $endMinutes = (int) $end->format('H') * 60 + (int) $end->format('i');
        $valid = $doctor->schedules()->where('day_of_week', $start->dayOfWeekIso)->get()->contains(function ($schedule) use ($startMinutes, $endMinutes) {
            [$sh, $sm] = array_map('intval', explode(':', $schedule->start_time));
            [$eh, $em] = array_map('intval', explode(':', $schedule->end_time));

            return $startMinutes >= $sh * 60 + $sm && $endMinutes <= $eh * 60 + $em;
        });

        if (! $valid) {
            throw ValidationException::withMessages(['schedule' => 'نوبت خارج از ساعات کاری پزشک است.']);
        }
    }

    private static function assertNotClosed(Doctor $doctor, Carbon $start): void
    {
        $date = $start->toDateString();
        $holiday = Holiday::where('clinic_id', $doctor->clinic_id)->whereDate('date', $date)
            ->where(fn ($query) => $query->whereNull('doctor_id')->orWhere('doctor_id', $doctor->id))->exists();
        if ($holiday) {
            throw ValidationException::withMessages(['holiday' => 'این روز تعطیل رسمی یا تعطیلی پزشک است.']);
        }

        $closed = Closure::where('clinic_id', $doctor->clinic_id)
            ->whereDate('start_date', '<=', $date)->whereDate('end_date', '>=', $date)
            ->where(fn ($query) => $query->whereNull('doctor_id')->orWhere('doctor_id', $doctor->id))->exists();
        if ($closed) {
            throw ValidationException::withMessages(['holiday' => 'کلینیک یا پزشک در این بازه بسته است.']);
        }
    }

    private static function assertNoOverlap(Doctor $doctor, Carbon $start, Carbon $end, int $rest): void
    {
        $newBusyEnd = $end->copy()->addMinutes($rest);
        $candidates = Appointment::where('doctor_id', $doctor->id)
            ->where('status', '!=', Appointment::CANCELLED)
            ->where('starts_at', '<', $newBusyEnd)->get();

        foreach ($candidates as $candidate) {
            $existingBusyEnd = $candidate->ends_at->copy()->addMinutes($candidate->rest_duration);
            if ($start->lessThan($existingBusyEnd) && $candidate->starts_at->lessThan($newBusyEnd)) {
                throw ValidationException::withMessages(['overlap' => 'این بازه با نوبت دیگری هم‌پوشانی دارد یا فاصله استراحت رعایت نشده است.']);
            }
        }
    }

    private static function assertBookingLimits(Customer $customer, Carbon $start): void
    {
        $limit = self::limitFor($customer, $customer->clinic_id);
        $customerUser = User::where('customer_id', $customer->id)->first();
        $active = fn ($from, $to) => Appointment::where('customer_id', $customer->id)
            ->active()->whereBetween('starts_at', [$from, $to])->count();

        $daily = $active($start->copy()->startOfDay(), $start->copy()->endOfDay());
        if ($daily >= $limit->daily_limit) {
            throw ValidationException::withMessages(['booking_limit' => 'سقف رزرو روزانه این مشتری تکمیل است.']);
        }

        $weekStart = $start->copy()->startOfWeek(Carbon::SATURDAY);
        $weekEnd = $weekStart->copy()->endOfWeek(Carbon::SATURDAY);
        $weekly = $active($weekStart, $weekEnd);
        if ($weekly >= $limit->weekly_limit) {
            throw ValidationException::withMessages(['booking_limit' => 'سقف رزرو هفتگی این مشتری تکمیل است.']);
        }
    }

    private static function limitFor(Customer $customer, int $clinicId): BookingLimit
    {
        $customerUser = User::where('customer_id', $customer->id)->first();
        if ($customerUser) {
            $custom = BookingLimit::where('clinic_id', $clinicId)->where('user_id', $customerUser->id)->first();
            if ($custom) {
                return $custom;
            }
        }

        $limit = BookingLimit::where('clinic_id', $clinicId)->whereNull('user_id')->first()
            ?? new BookingLimit(['clinic_id' => $clinicId]);
        $limit->daily_limit = (int) Settings::get('booking_daily_limit', $limit->daily_limit ?? 2);
        $limit->weekly_limit = (int) Settings::get('booking_weekly_limit', $limit->weekly_limit ?? 5);
        $limit->unvisited_animal_limit = (int) Settings::get('unvisited_animal_limit', $limit->unvisited_animal_limit ?? 3);
        $limit->cancellation_deadline_minutes = (int) Settings::get('cancellation_deadline_minutes', $limit->cancellation_deadline_minutes ?? 120);

        return $limit;
    }
}
