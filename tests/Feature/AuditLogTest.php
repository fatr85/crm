<?php

namespace Tests\Feature;

use App\Models\Animal;
use App\Models\AnimalSpecies;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\Customer;
use App\Models\Doctor;
use App\Services\AppointmentService;
use App\Services\AuditService;
use Tests\Concerns\CreatesUsers;
use Tests\TestCase;

class AuditLogTest extends TestCase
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
        $doctor = Doctor::create(['clinic_id' => $clinic->id, 'name' => 'دکتر']);
        $doctor->schedules()->create(['day_of_week' => 3, 'start_time' => '09:00', 'end_time' => '17:00']);
        $doctor->customers()->attach($customer);
        $doctorUser = $this->createUser('doctor@example.com', ['appointments.manage'], 'doctor', ['clinic_id' => $clinic->id, 'doctor_id' => $doctor->id]);
        $admin = $this->createUser('admin@example.com', ['audit.view'], 'admin', ['clinic_id' => $clinic->id]);
        $this->context = compact('clinic', 'customer', 'animal', 'doctor', 'doctorUser', 'admin');
    }

    public function test_audit_log_is_append_only(): void
    {
        $log = AuditService::log($this->context['admin'], 'test.event', 'test', 1);
        $this->expectException(\LogicException::class);
        $log->update(['action' => 'changed']);
    }

    public function test_appointment_changes_are_logged(): void
    {
        $appointment = AppointmentService::create($this->context['doctorUser'], [
            'doctor_id' => $this->context['doctor']->id,
            'customer_id' => $this->context['customer']->id,
            'animal_id' => $this->context['animal']->id,
            'starts_at' => '1403/01/01 09:00',
        ]);
        AppointmentService::confirm($this->context['doctorUser'], $appointment);

        $this->assertDatabaseHas('audit_logs', ['action' => 'appointment.created', 'entity_id' => $appointment->id]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'appointment.confirmed', 'entity_id' => $appointment->id]);
    }

    public function test_audit_filters_and_csv_export(): void
    {
        AuditService::log($this->context['admin'], 'security.login_failed', 'user', null, [], ['login' => 'admin@example.com'], 'warning', '127.0.0.1');
        AuditService::log($this->context['admin'], 'appointment.created', 'appointment', 123);

        $this->actingAs($this->context['admin'])->get('/admin/audit?search=login_failed&severity=warning')
            ->assertOk()->assertSee('security.login_failed')->assertDontSee('appointment.created');
        $response = $this->actingAs($this->context['admin'])->get('/admin/audit/export?search=login_failed');
        $response->assertOk();
        $this->assertStringContainsString('security.login_failed', $response->getContent());
    }

    public function test_customer_and_doctor_timelines_are_separate(): void
    {
        AuditService::log($this->context['admin'], 'customer.updated', 'customer', $this->context['customer']->id);
        AuditService::log($this->context['admin'], 'doctor.updated', 'doctor', $this->context['doctor']->id);

        $this->actingAs($this->context['admin'])->get('/admin/audit/customers')
            ->assertOk()->assertSee('customer.updated')->assertDontSee('doctor.updated');
        $this->actingAs($this->context['admin'])->get('/admin/audit/doctors')
            ->assertOk()->assertSee('doctor.updated')->assertDontSee('customer.updated');
    }
}
