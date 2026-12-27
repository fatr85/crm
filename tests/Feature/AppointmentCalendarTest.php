<?php

namespace Tests\Feature;

use App\Models\Animal;
use App\Models\AnimalSpecies;
use App\Models\Appointment;
use App\Models\AppointmentSeries;
use App\Models\Clinic;
use App\Models\Customer;
use App\Models\Doctor;
use App\Models\VaccineType;
use App\Services\AppointmentSeriesService;
use App\Services\AppointmentService;
use Carbon\Carbon;
use Tests\Concerns\CreatesUsers;
use Tests\TestCase;

class AppointmentCalendarTest extends TestCase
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
        $animal = Animal::create(['clinic_id' => $clinic->id, 'customer_id' => $customer->id, 'species_id' => $species->id, 'name' => 'میلو', 'gender' => 'male']);
        $doctor = Doctor::create(['clinic_id' => $clinic->id, 'name' => 'دکتر', 'visit_duration' => 30, 'rest_duration' => 5]);
        $doctor->customers()->attach($customer);
        foreach (range(1, 7) as $day) {
            $doctor->schedules()->create(['day_of_week' => $day, 'start_time' => '09:00', 'end_time' => '20:00', 'visit_duration' => 30, 'rest_duration' => 5]);
        }
        $doctorUser = $this->createUser('doctor@example.com', ['appointments.manage'], 'doctor', ['clinic_id' => $clinic->id, 'doctor_id' => $doctor->id]);
        $customerUser = $this->createUser('customer@example.com', ['appointments.book'], 'customer', ['clinic_id' => $clinic->id, 'customer_id' => $customer->id]);
        $admin = $this->createUser('admin@example.com', ['appointments.manage', 'vaccines.manage'], 'admin', ['clinic_id' => $clinic->id]);
        $this->context = compact('clinic', 'customer', 'animal', 'doctor', 'doctorUser', 'customerUser', 'admin');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function payload(): array
    {
        return [
            'doctor_id' => $this->context['doctor']->id,
            'customer_id' => $this->context['customer']->id,
            'animal_id' => $this->context['animal']->id,
            'starts_at' => '1403/01/01 09:00',
        ];
    }

    public function test_customer_can_book_for_own_animal_and_pending_status_is_distinct_in_calendar(): void
    {
        $this->actingAs($this->context['customerUser'])->from('/customer/appointments')->post('/customer/appointments', $this->payload())
            ->assertRedirect('/customer/appointments')->assertSessionHasNoErrors();
        $appointment = Appointment::first();
        $this->assertSame(Appointment::PENDING, $appointment->status);

        $this->actingAs($this->context['doctorUser'])->get('/doctor/appointments')
            ->assertOk()->assertSee('در انتظار تایید')->assertSee('badge-warning');
    }

    public function test_customer_cannot_book_for_another_customers_animal(): void
    {
        $other = Customer::create(['clinic_id' => $this->context['clinic']->id, 'name' => 'دیگر', 'mobile' => '09124444444']);
        $otherAnimal = Animal::create(['clinic_id' => $this->context['clinic']->id, 'customer_id' => $other->id, 'species_id' => $this->context['animal']->species_id, 'name' => 'دیگر', 'gender' => 'female']);
        $payload = [...$this->payload(), 'animal_id' => $otherAnimal->id, 'customer_id' => $other->id];

        $this->actingAs($this->context['customerUser'])->post('/customer/appointments', $payload)->assertForbidden();
    }

    public function test_recurring_vaccine_series_is_created_and_can_be_cancelled_as_a_whole(): void
    {
        $vaccine = VaccineType::create(['clinic_id' => $this->context['clinic']->id, 'name' => 'هاری', 'repeat_interval_months' => 12]);
        $series = AppointmentSeriesService::create($this->context['doctorUser'], [
            ...$this->payload(),
            'vaccine_type_id' => $vaccine->id,
            'frequency' => 'monthly',
            'start_date' => '1403/01/01',
            'end_date' => '1403/03/01',
        ]);

        $this->assertSame(3, $series->appointments()->count());
        AppointmentSeriesService::cancel($this->context['doctorUser'], $series);
        $this->assertFalse((bool) $series->fresh()->active);
        $this->assertSame(3, Appointment::where('appointment_series_id', $series->id)->where('status', Appointment::CANCELLED)->count());
    }

    public function test_one_appointment_in_series_can_be_cancelled_independently(): void
    {
        $series = AppointmentSeriesService::create($this->context['doctorUser'], [
            ...$this->payload(), 'frequency' => 'custom', 'interval_days' => 7,
            'start_date' => '1403/01/01', 'end_date' => '1403/01/15',
        ]);
        $appointment = $series->appointments()->first();
        AppointmentService::cancel($this->context['doctorUser'], $appointment);

        $this->assertSame(Appointment::CANCELLED, $appointment->fresh()->status);
        $this->assertTrue((bool) $series->fresh()->active);
        $this->assertSame(2, Appointment::where('appointment_series_id', $series->id)->where('status', '!=', Appointment::CANCELLED)->count());
    }

    public function test_admin_calendar_contains_all_doctors(): void
    {
        AppointmentService::create($this->context['doctorUser'], $this->payload());
        $otherDoctor = Doctor::create(['clinic_id' => $this->context['clinic']->id, 'name' => 'دکتر دوم']);
        $otherDoctor->schedules()->create(['day_of_week' => 3, 'start_time' => '09:00', 'end_time' => '17:00']);
        $otherCustomer = Customer::create(['clinic_id' => $this->context['clinic']->id, 'name' => 'دیگر', 'mobile' => '09125555555']);
        $otherAnimal = Animal::create(['clinic_id' => $this->context['clinic']->id, 'customer_id' => $otherCustomer->id, 'species_id' => $this->context['animal']->species_id, 'name' => 'دیگر', 'gender' => 'male']);
        $otherDoctor->customers()->attach($otherCustomer);
        $otherUser = $this->createUser('doctor2@example.com', ['appointments.manage'], 'doctor', ['clinic_id' => $this->context['clinic']->id, 'doctor_id' => $otherDoctor->id]);
        AppointmentService::create($otherUser, [...$this->payload(), 'doctor_id' => $otherDoctor->id, 'customer_id' => $otherCustomer->id, 'animal_id' => $otherAnimal->id, 'starts_at' => '1403/01/01 10:00']);

        $this->actingAs($this->context['admin'])->get('/admin/appointments')
            ->assertOk()->assertSee('دکتر')->assertSee('دکتر دوم');
    }
}
