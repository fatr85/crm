<?php

namespace Tests\Feature;

use App\Models\Animal;
use App\Models\AnimalSpecies;
use App\Models\Clinic;
use App\Models\Customer;
use App\Models\Doctor;
use App\Models\MedicalRecord;
use Tests\Concerns\CreatesUsers;
use Tests\TestCase;

class MedicalRecordTest extends TestCase
{
    use CreatesUsers;

    private function context(): array
    {
        $clinic = Clinic::create(['name' => 'کلینیک آزمایشی']);
        $customer = Customer::create(['clinic_id' => $clinic->id, 'name' => 'مشتری', 'mobile' => '09121111111']);
        $species = AnimalSpecies::create(['clinic_id' => $clinic->id, 'name' => 'گربه']);
        $animal = Animal::create([
            'clinic_id' => $clinic->id, 'customer_id' => $customer->id,
            'species_id' => $species->id, 'name' => 'میلو', 'gender' => 'female',
        ]);
        $doctor = Doctor::create(['clinic_id' => $clinic->id, 'name' => 'دکتر آزمایشی']);
        $doctor->customers()->attach($customer);
        $user = $this->createUser('doctor@example.com', ['medical.records.manage'], 'doctor', [
            'clinic_id' => $clinic->id, 'doctor_id' => $doctor->id,
        ]);

        return [$clinic, $customer, $animal, $doctor, $user];
    }

    public function test_doctor_can_record_diagnosis_and_first_visit_marks_animal_visited(): void
    {
        [, , $animal, , $user] = $this->context();

        $this->actingAs($user)->post('/doctor/animals/' . $animal->id . '/records', [
            'title' => 'عفونت پوست',
            'record_date' => '1403/01/02',
            'symptoms' => 'خارش و قرمزی',
            'diagnosis' => 'درماتیت',
            'treatment' => 'شامپو درمانی',
            'prescription' => 'داروی موضعی',
            'follow_up' => '1403/01/10',
        ])->assertRedirect('/doctor/animals/' . $animal->id . '/records');

        $record = MedicalRecord::first();
        $this->assertNotNull($record);
        $this->assertSame('2024-03-21', $record->record_date->format('Y-m-d'));
        $this->assertNotNull($animal->fresh()->visited_at);
        $this->assertSame('ویزیت‌شده', $animal->fresh()->status_label);
    }

    public function test_animal_timeline_contains_records_in_order(): void
    {
        [, , $animal, , $user] = $this->context();
        MedicalRecord::create([
            'clinic_id' => $animal->clinic_id, 'animal_id' => $animal->id,
            'doctor_id' => $user->doctor_id, 'title' => 'ویزیت اول',
            'record_date' => '2024-03-20', 'created_by' => $user->id,
        ]);
        MedicalRecord::create([
            'clinic_id' => $animal->clinic_id, 'animal_id' => $animal->id,
            'doctor_id' => $user->doctor_id, 'title' => 'ویزیت دوم',
            'record_date' => '2024-03-22', 'created_by' => $user->id,
        ]);

        $this->actingAs($user)->get('/doctor/animals/' . $animal->id . '/records')
            ->assertOk()->assertSeeInOrder(['ویزیت اول', 'ویزیت دوم']);
    }

    public function test_doctor_cannot_access_unrelated_animal(): void
    {
        [$clinic, , $animal, , $user] = $this->context();
        $otherCustomer = Customer::create(['clinic_id' => $clinic->id, 'name' => 'دیگر', 'mobile' => '09123333333']);
        $other = Animal::create([
            'clinic_id' => $clinic->id, 'customer_id' => $otherCustomer->id,
            'species_id' => $animal->species_id, 'name' => 'نامرتبط', 'gender' => 'male',
        ]);

        $this->actingAs($user)->get('/doctor/animals/' . $other->id . '/records')->assertNotFound();
        $this->actingAs($user)->post('/doctor/animals/' . $other->id . '/records', [
            'title' => 'ممنوع', 'record_date' => '1403/01/01',
        ])->assertNotFound();
    }

    public function test_customer_cannot_create_medical_record(): void
    {
        [, $customer, $animal, , ] = $this->context();
        $customerUser = $this->createUser('client@example.com', ['animals.own'], 'customer', [
            'clinic_id' => $customer->clinic_id, 'customer_id' => $customer->id,
        ]);

        $this->actingAs($customerUser)->post('/doctor/animals/' . $animal->id . '/records', [
            'title' => 'تلاش غیرمجاز', 'record_date' => '1403/01/01',
        ])->assertForbidden();
    }

    public function test_medical_record_can_be_soft_deleted(): void
    {
        [, , $animal, , $user] = $this->context();
        $record = MedicalRecord::create([
            'clinic_id' => $animal->clinic_id, 'animal_id' => $animal->id,
            'doctor_id' => $user->doctor_id, 'title' => 'قابل حذف',
            'record_date' => '2024-03-20', 'created_by' => $user->id,
        ]);

        $this->actingAs($user)->delete('/doctor/records/' . $record->id)
            ->assertRedirect('/doctor/animals/' . $animal->id . '/records');
        $this->assertSoftDeleted('medical_records', ['id' => $record->id]);
    }
}
