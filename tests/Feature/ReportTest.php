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

class ReportTest extends TestCase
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
        $doctor = Doctor::create(['clinic_id' => $clinic->id, 'name' => 'دکتر گزارش']);
        $admin = $this->createUser('admin@example.com', ['reports.view'], 'admin', ['clinic_id' => $clinic->id]);
        $this->context = compact('clinic', 'customer', 'species', 'animal', 'doctor', 'admin');

        foreach ([
            ['2024-03-20 09:00:00', Appointment::COMPLETED],
            ['2024-03-20 10:00:00', Appointment::CANCELLED],
            ['2024-03-21 09:00:00', Appointment::NO_SHOW],
        ] as [$startsAt, $status]) {
            Appointment::create([
                'clinic_id' => $clinic->id, 'doctor_id' => $doctor->id,
                'customer_id' => $customer->id, 'animal_id' => $animal->id,
                'starts_at' => $startsAt, 'ends_at' => $startsAt, 'status' => $status,
            ]);
        }
    }

    public function test_report_contains_daily_and_doctor_performance_with_filters(): void
    {
        $this->actingAs($this->context['admin'])->get('/admin/reports?from=1403/01/01&to=1403/01/02&doctor_id=' . $this->context['doctor']->id . '&species_id=' . $this->context['species']->id)
            ->assertOk()->assertSee('دکتر گزارش')->assertSee('سگ')->assertSee('مراجعین روزانه');
    }

    public function test_report_csv_export_contains_filtered_rows(): void
    {
        $response = $this->actingAs($this->context['admin'])->get('/admin/reports/export?from=1403/01/01&to=1403/01/02');
        $response->assertOk()->assertHeader('content-type', 'text/csv; charset=UTF-8');
        $this->assertStringContainsString('دکتر گزارش', $response->getContent());
    }

    public function test_report_pdf_is_a_valid_pdf_document(): void
    {
        $response = $this->actingAs($this->context['admin'])->get('/admin/reports/pdf');
        $response->assertOk()->assertHeader('content-type', 'application/pdf');
        $this->assertStringStartsWith('%PDF-', $response->getContent());
    }
}
