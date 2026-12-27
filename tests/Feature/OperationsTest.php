<?php

namespace Tests\Feature;

use App\Models\Animal;
use App\Models\AnimalSpecies;
use App\Models\Appointment;
use App\Models\BookingLimit;
use App\Models\Clinic;
use App\Models\Customer;
use App\Models\Doctor;
use App\Services\AppointmentService;
use App\Support\Settings;
use Illuminate\Validation\ValidationException;
use Tests\Concerns\CreatesUsers;
use Tests\TestCase;

class OperationsTest extends TestCase
{
    use CreatesUsers;

    private array $context;

    protected function setUp(): void
    {
        parent::setUp();
        $clinic = Clinic::create(['name' => 'کلینیک']);
        $customer = Customer::create(['clinic_id' => $clinic->id, 'name' => 'مشتری', 'mobile' => '09121111111']);
        $species = AnimalSpecies::create(['clinic_id' => $clinic->id, 'name' => 'سگ']);
        $animal = Animal::create(['clinic_id' => $clinic->id, 'customer_id' => $customer->id, 'species_id' => $species->id, 'name' => 'میلو', 'gender' => 'male']);
        $doctor = Doctor::create(['clinic_id' => $clinic->id, 'name' => 'دکتر آزمایشی']);
        $doctor->schedules()->create(['day_of_week' => 3, 'start_time' => '09:00', 'end_time' => '17:00']);
        $doctor->customers()->attach($customer);
        $admin = $this->createUser('admin@example.com', ['dashboard.view', 'doctors.manage', 'schedules.manage', 'appointments.manage'], 'admin', ['clinic_id' => $clinic->id]);
        $doctorUser = $this->createUser('doctor@example.com', ['dashboard.view', 'appointments.manage'], 'doctor', ['clinic_id' => $clinic->id, 'doctor_id' => $doctor->id]);
        $customerUser = $this->createUser('customer@example.com', ['dashboard.view', 'animals.own', 'appointments.book'], 'customer', ['clinic_id' => $clinic->id, 'customer_id' => $customer->id]);
        $this->context = compact('clinic', 'customer', 'species', 'animal', 'doctor', 'admin', 'doctorUser', 'customerUser');
    }

    public function test_global_booking_limit_setting_is_used_by_appointment_engine(): void
    {
        Settings::set('booking_daily_limit', 1, 'integer');
        $data = [
            'doctor_id' => $this->context['doctor']->id,
            'customer_id' => $this->context['customer']->id,
            'animal_id' => $this->context['animal']->id,
            'starts_at' => '1403/01/01 09:00',
        ];
        AppointmentService::create($this->context['admin'], $data);

        $this->expectException(ValidationException::class);
        AppointmentService::create($this->context['admin'], [...$data, 'starts_at' => '1403/01/01 10:00']);
    }

    public function test_admin_can_create_doctor_and_weekly_schedule(): void
    {
        $this->actingAs($this->context['admin'])->post('/admin/doctors', [
            'name' => 'دکتر جدید', 'mobile' => '09123333333', 'specialization' => 'داخلی',
            'visit_duration' => 30, 'rest_duration' => 5,
        ])->assertRedirect();
        $doctor = Doctor::where('name', 'دکتر جدید')->firstOrFail();

        $this->actingAs($this->context['admin'])->post('/admin/doctors/' . $doctor->id . '/schedules', [
            'day_of_week' => 3, 'start_time' => '08:00', 'end_time' => '16:00',
        ])->assertRedirect();
        $this->assertDatabaseHas('doctor_schedules', ['doctor_id' => $doctor->id, 'day_of_week' => 3]);
    }

    public function test_admin_can_manage_holidays_and_closures(): void
    {
        $this->actingAs($this->context['admin'])->post('/admin/holidays', [
            'title' => 'تعطیل رسمی', 'date' => '1403/01/02', 'doctor_id' => '',
        ])->assertRedirect();
        $this->actingAs($this->context['admin'])->post('/admin/closures', [
            'title' => 'تعمیر کلینیک', 'start_date' => '1403/01/03', 'end_date' => '1403/01/04', 'doctor_id' => '',
        ])->assertRedirect();

        $this->assertDatabaseHas('holidays', ['title' => 'تعطیل رسمی']);
        $this->assertDatabaseHas('closures', ['title' => 'تعمیر کلینیک']);
    }

    public function test_customer_dashboard_contains_real_appointment_and_animal_status(): void
    {
        Appointment::create([
            'clinic_id' => $this->context['clinic']->id, 'doctor_id' => $this->context['doctor']->id,
            'customer_id' => $this->context['customer']->id, 'animal_id' => $this->context['animal']->id,
            'starts_at' => now()->addDay(), 'ends_at' => now()->addDay()->addMinutes(30), 'status' => Appointment::CONFIRMED,
        ]);

        $this->actingAs($this->context['customerUser'])->get('/customer')
            ->assertOk()->assertSee('میلو')->assertSee('نوبت‌های پیش‌رو')->assertSee('تایید شده');
    }

    public function test_unvisited_limit_setting_overrides_default(): void
    {
        Settings::set('unvisited_animal_limit', 1, 'integer');

        $this->actingAs($this->context['customerUser'])->post('/customer/animals', [
            'name' => 'حیوان دوم', 'species_id' => $this->context['species']->id, 'gender' => 'male',
        ])->assertSessionHasErrors('animal_limit');
    }
}
