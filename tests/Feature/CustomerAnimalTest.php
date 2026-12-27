<?php

namespace Tests\Feature;

use App\Models\Animal;
use App\Models\AnimalBreed;
use App\Models\AnimalSpecies;
use App\Models\Clinic;
use App\Models\Customer;
use Illuminate\Http\UploadedFile;
use Tests\Concerns\CreatesUsers;
use Tests\TestCase;

class CustomerAnimalTest extends TestCase
{
    use CreatesUsers;

    private function context(array $permissions = ['animals.own']): array
    {
        $clinic = Clinic::create(['name' => 'کلینیک آزمایشی', 'active' => true]);
        $customer = Customer::create([
            'clinic_id' => $clinic->id,
            'name' => 'مشتری آزمایشی',
            'mobile' => '09121111111',
        ]);
        $user = $this->createUser('customer@example.com', $permissions, 'customer', [
            'clinic_id' => $clinic->id,
            'customer_id' => $customer->id,
        ]);
        $species = AnimalSpecies::create(['clinic_id' => $clinic->id, 'name' => 'سگ']);
        $breed = AnimalBreed::create(['species_id' => $species->id, 'name' => 'نژاد مخلوط']);

        return [$clinic, $customer, $user, $species, $breed];
    }

    public function test_customer_can_add_an_animal_and_jalali_birth_date_is_stored_as_gregorian(): void
    {
        [, , $user, $species, $breed] = $this->context();

        $this->actingAs($user)->post('/customer/animals', [
            'name' => 'میلو',
            'species_id' => $species->id,
            'breed_id' => $breed->id,
            'gender' => 'female',
            'birth_date' => '1403/01/01',
            'weight' => 12.5,
            'color' => 'سفید',
            'allergies' => 'مرغ',
        ])->assertRedirect('/customer/animals');

        $animal = Animal::first();
        $this->assertNotNull($animal);
        $this->assertSame('2024-03-20', $animal->birth_date->format('Y-m-d'));
        $this->assertNull($animal->visited_at);
        $this->assertSame('ویزیت‌نشده', $animal->status_label);
    }

    public function test_animal_form_has_persian_required_validation(): void
    {
        [, , $user] = $this->context();

        $this->actingAs($user)->from('/customer/animals')->post('/customer/animals', [])
            ->assertRedirect('/customer/animals')
            ->assertSessionHasErrors(['name', 'species_id']);
    }

    public function test_unvisited_animal_limit_is_enforced(): void
    {
        [, $customer, $user, $species] = $this->context();
        foreach (['یک', 'دو', 'سه'] as $name) {
            Animal::create([
                'clinic_id' => $customer->clinic_id,
                'customer_id' => $customer->id,
                'species_id' => $species->id,
                'name' => $name,
                'gender' => 'male',
            ]);
        }

        $this->actingAs($user)->post('/customer/animals', [
            'name' => 'چهار', 'species_id' => $species->id, 'gender' => 'male',
        ])->assertSessionHasErrors('animal_limit');

        $this->assertSame(3, Animal::count());
    }

    public function test_customer_cannot_view_another_customers_animal(): void
    {
        [, $customer, $user, $species] = $this->context();
        $other = Customer::create([
            'clinic_id' => $customer->clinic_id,
            'name' => 'مشتری دیگر',
            'mobile' => '09122222222',
        ]);
        $animal = Animal::create([
            'clinic_id' => $customer->clinic_id,
            'customer_id' => $other->id,
            'species_id' => $species->id,
            'name' => 'حیوان دیگر',
            'gender' => 'female',
        ]);

        $this->actingAs($user)->get('/customer/animals/' . $animal->id)->assertNotFound();
    }

    public function test_admin_can_soft_delete_a_customer(): void
    {
        [$clinic, $customer] = $this->context(['customers.manage']);
        $admin = $this->createUser('admin@example.com', ['customers.manage'], 'admin', ['clinic_id' => $clinic->id]);

        $this->actingAs($admin)->delete('/admin/customers/' . $customer->id)
            ->assertRedirect('/admin/customers');

        $this->assertSoftDeleted('customers', ['id' => $customer->id]);
    }

    public function test_animal_photo_requires_a_real_supported_image(): void
    {
        [, $customer, $user, $species] = $this->context();
        $animal = Animal::create([
            'clinic_id' => $customer->clinic_id,
            'customer_id' => $customer->id,
            'species_id' => $species->id,
            'name' => 'میلو', 'gender' => 'male',
        ]);

        $this->actingAs($user)->post('/customer/animals/' . $animal->id . '/photos', [
            'photo' => UploadedFile::fake()->create('fake.jpg', 10, 'image/jpeg'),
        ])->assertSessionHasErrors('photo');
    }
}
