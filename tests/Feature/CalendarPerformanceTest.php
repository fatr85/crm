<?php

namespace Tests\Feature;

use App\Models\Animal;
use App\Models\AnimalSpecies;
use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\Customer;
use App\Models\Doctor;
use Tests\Concerns\CreatesUsers;
use Tests\TestCase;

class CalendarPerformanceTest extends TestCase
{
    use CreatesUsers;

    public function test_calendar_loads_500_appointments_within_target_in_test_runtime(): void
    {
        $clinic = Clinic::create(['name' => 'کلینیک']);
        $customer = Customer::create(['clinic_id' => $clinic->id, 'name' => 'مشتری', 'mobile' => '09121111111']);
        $species = AnimalSpecies::create(['clinic_id' => $clinic->id, 'name' => 'سگ']);
        $animal = Animal::create(['clinic_id' => $clinic->id, 'customer_id' => $customer->id, 'species_id' => $species->id, 'name' => 'میلو', 'gender' => 'male']);
        $doctor = Doctor::create(['clinic_id' => $clinic->id, 'name' => 'دکتر']);
        $admin = $this->createUser('admin@example.com', ['appointments.manage'], 'admin', ['clinic_id' => $clinic->id]);
        $rows = [];
        for ($index = 0; $index < 500; $index++) {
            $start = \Carbon\Carbon::create(2024, 3, 20, 9, 0, 0, 'Asia/Tehran')->addMinutes($index * 35);
            $rows[] = [
                'clinic_id' => $clinic->id, 'doctor_id' => $doctor->id, 'customer_id' => $customer->id,
                'animal_id' => $animal->id, 'starts_at' => $start->format('Y-m-d H:i:s'),
                'ends_at' => $start->copy()->addMinutes(30)->format('Y-m-d H:i:s'), 'rest_duration' => 5,
                'status' => $index % 3 === 0 ? Appointment::PENDING : Appointment::CONFIRMED,
                'created_at' => now(), 'updated_at' => now(),
            ];
        }
        Appointment::insert($rows);

        $started = microtime(true);
        $response = $this->actingAs($admin)->get('/admin/appointments?view=month&date=1403/01/01');
        $elapsed = microtime(true) - $started;

        $response->assertOk()->assertSee('1403/01')->assertSee('data-calendar-view="month"', false);
        $this->assertLessThan(2.0, $elapsed, 'Calendar took ' . round($elapsed, 3) . ' seconds for 500 appointments.');
    }

    public function test_calendar_supports_day_and_week_views(): void
    {
        $clinic = Clinic::create(['name' => 'کلینیک']);
        $customer = Customer::create(['clinic_id' => $clinic->id, 'name' => 'مشتری', 'mobile' => '09121111111']);
        $species = AnimalSpecies::create(['clinic_id' => $clinic->id, 'name' => 'سگ']);
        $animal = Animal::create(['clinic_id' => $clinic->id, 'customer_id' => $customer->id, 'species_id' => $species->id, 'name' => 'میلو', 'gender' => 'male']);
        $doctor = Doctor::create(['clinic_id' => $clinic->id, 'name' => 'دکتر']);
        $admin = $this->createUser('admin@example.com', ['appointments.manage'], 'admin', ['clinic_id' => $clinic->id]);

        $this->actingAs($admin)->get('/admin/appointments?view=day&date=1403/01/01')
            ->assertOk()->assertSee('data-calendar-view="day"', false);
        $this->actingAs($admin)->get('/admin/appointments?view=week&date=1403/01/01')
            ->assertOk()->assertSee('data-calendar-view="week"', false);
    }
}
