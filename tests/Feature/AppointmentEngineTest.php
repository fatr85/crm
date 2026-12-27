<?php

namespace Tests\Feature;

use App\Models\Animal;
use App\Models\AnimalSpecies;
use App\Models\Appointment;
use App\Models\BookingLimit;
use App\Models\Clinic;
use App\Models\Customer;
use App\Models\Doctor;
use App\Models\Holiday;
use App\Services\AppointmentService;
use Carbon\Carbon;
use Illuminate\Validation\ValidationException;
use Tests\Concerns\CreatesUsers;
use Tests\TestCase;

class AppointmentEngineTest extends TestCase
{
    use CreatesUsers;

    private array $context;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::create(2024, 3, 20, 8, 0, 0, 'Asia/Tehran'));
        $clinic = Clinic::create(['name' => 'کلینیک آزمایشی']);
        $customer = Customer::create(['clinic_id' => $clinic->id, 'name' => 'مشتری', 'mobile' => '09121111111']);
        $species = AnimalSpecies::create(['clinic_id' => $clinic->id, 'name' => 'سگ']);
        $animal = Animal::create([
            'clinic_id' => $clinic->id, 'customer_id' => $customer->id,
            'species_id' => $species->id, 'name' => 'میلو', 'gender' => 'male',
        ]);
        $doctor = Doctor::create([
            'clinic_id' => $clinic->id, 'name' => 'دکتر', 'visit_duration' => 30, 'rest_duration' => 5,
        ]);
        $doctor->customers()->attach($customer);
        $doctor->schedules()->create([
            'day_of_week' => 3, 'start_time' => '09:00', 'end_time' => '17:00',
            'visit_duration' => 30, 'rest_duration' => 5,
        ]);
        $doctorUser = $this->createUser('doctor@example.com', ['appointments.manage'], 'doctor', [
            'clinic_id' => $clinic->id, 'doctor_id' => $doctor->id,
        ]);
        $customerUser = $this->createUser('customer@example.com', ['appointments.book'], 'customer', [
            'clinic_id' => $clinic->id, 'customer_id' => $customer->id,
        ]);
        $this->context = compact('clinic', 'customer', 'animal', 'doctor', 'doctorUser', 'customerUser');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function payload(string $time = '09:00'): array
    {
        return [
            'doctor_id' => $this->context['doctor']->id,
            'customer_id' => $this->context['customer']->id,
            'animal_id' => $this->context['animal']->id,
            'starts_at' => '1403/01/01 ' . $time,
            'notes' => 'ویزیت آزمایشی',
        ];
    }

    public function test_appointment_outside_doctor_shift_is_rejected(): void
    {
        $this->actingAs($this->context['doctorUser'])->post('/doctor/appointments', $this->payload('08:00'))
            ->assertSessionHasErrors('schedule');
        $this->assertSame(0, Appointment::count());
    }

    public function test_overlap_including_rest_is_rejected_but_rest_boundary_is_allowed(): void
    {
        $this->actingAs($this->context['doctorUser'])->post('/doctor/appointments', $this->payload('09:00'))
            ->assertSessionHasNoErrors();
        $this->actingAs($this->context['doctorUser'])->post('/doctor/appointments', $this->payload('09:30'))
            ->assertSessionHasErrors('overlap');
        $this->assertSame(1, Appointment::count());

        $this->actingAs($this->context['doctorUser'])->post('/doctor/appointments', $this->payload('09:35'))
            ->assertSessionHasNoErrors();
        $this->assertSame(2, Appointment::count());
    }

    public function test_holiday_blocks_booking(): void
    {
        Holiday::create([
            'clinic_id' => $this->context['clinic']->id,
            'title' => 'تعطیلی آزمایشی', 'date' => '2024-03-20',
        ]);

        $this->actingAs($this->context['doctorUser'])->post('/doctor/appointments', $this->payload())
            ->assertSessionHasErrors('holiday');
        $this->assertSame(0, Appointment::count());
    }

    public function test_daily_limit_ignores_cancelled_appointments(): void
    {
        BookingLimit::create([
            'clinic_id' => $this->context['clinic']->id,
            'daily_limit' => 1, 'weekly_limit' => 5,
            'unvisited_animal_limit' => 3, 'cancellation_deadline_minutes' => 120,
        ]);
        $this->actingAs($this->context['doctorUser'])->post('/doctor/appointments', $this->payload('09:00'));
        $this->actingAs($this->context['doctorUser'])->post('/doctor/appointments', $this->payload('10:00'))
            ->assertSessionHasErrors('booking_limit');

        $appointment = Appointment::first();
        AppointmentService::cancel($this->context['doctorUser'], $appointment);
        $this->actingAs($this->context['doctorUser'])->post('/doctor/appointments', $this->payload('10:00'))
            ->assertSessionHasNoErrors();
        $this->assertSame(2, Appointment::count());
    }

    public function test_customer_cancellation_respects_deadline(): void
    {
        $appointment = AppointmentService::create($this->context['doctorUser'], $this->payload('11:00'));
        Carbon::setTestNow(Carbon::create(2024, 3, 20, 9, 30, 0, 'Asia/Tehran'));

        try {
            AppointmentService::cancel($this->context['customerUser'], $appointment);
            $this->fail('Cancellation before the deadline should fail.');
        } catch (ValidationException $exception) {
            $this->assertArrayHasKey('cancellation_deadline', $exception->errors());
        }

        Carbon::setTestNow(Carbon::create(2024, 3, 20, 8, 30, 0, 'Asia/Tehran'));
        AppointmentService::cancel($this->context['customerUser'], $appointment);
        $this->assertSame('cancelled', $appointment->fresh()->status);
    }

    public function test_doctor_can_confirm_and_customer_cannot_confirm(): void
    {
        $appointment = AppointmentService::create($this->context['doctorUser'], $this->payload());

        $this->actingAs($this->context['customerUser'])->post('/appointments/' . $appointment->id . '/confirm')
            ->assertForbidden();
        $this->actingAs($this->context['doctorUser'])->post('/appointments/' . $appointment->id . '/confirm')
            ->assertRedirect();
        $this->assertSame('confirmed', $appointment->fresh()->status);
    }
}
