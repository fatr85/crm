<?php

namespace Tests\Feature;

use App\Models\Animal;
use App\Models\AnimalPhoto;
use App\Models\AnimalSpecies;
use App\Models\Clinic;
use App\Models\Customer;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\CreatesUsers;
use Tests\TestCase;

class SecurityHardeningTest extends TestCase
{
    use CreatesUsers;

    private array $context;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $clinic = Clinic::create(['name' => 'کلینیک']);
        $customer = Customer::create(['clinic_id' => $clinic->id, 'name' => 'مشتری', 'mobile' => '09121111111']);
        $species = AnimalSpecies::create(['clinic_id' => $clinic->id, 'name' => 'سگ']);
        $animal = Animal::create(['clinic_id' => $clinic->id, 'customer_id' => $customer->id, 'species_id' => $species->id, 'name' => 'میلو', 'gender' => 'male']);
        $user = $this->createUser('customer@example.com', ['animals.own'], 'customer', ['clinic_id' => $clinic->id, 'customer_id' => $customer->id]);
        $admin = $this->createUser('admin@example.com', ['customers.manage'], 'admin', ['clinic_id' => $clinic->id]);
        $this->context = compact('clinic', 'customer', 'species', 'animal', 'user', 'admin');
    }

    public function test_sensitive_api_is_rate_limited(): void
    {
        for ($index = 0; $index < 61; $index++) {
            $response = $this->actingAs($this->context['admin'])->getJson('/api/customers');
        }
        $response->assertStatus(429);
    }

    public function test_private_photo_requires_owner_and_can_be_replaced_and_deleted(): void
    {
        $animal = $this->context['animal'];
        Storage::disk('local')->put('animal-photos/private.jpg', 'secret-image');
        $photo = AnimalPhoto::create([
            'animal_id' => $animal->id, 'path' => 'animal-photos/private.jpg',
            'original_name' => 'private.jpg', 'mime_type' => 'image/jpeg', 'size' => 12,
        ]);

        $this->get('/customer/animals/photos/' . $photo->id)->assertRedirect('/login');
        $this->actingAs($this->context['user'])->get('/customer/animals/photos/' . $photo->id)->assertOk();

        $this->actingAs($this->context['user'])->post('/customer/animals/' . $animal->id . '/photos/' . $photo->id . '/replace', [
            'photo' => UploadedFile::fake()->image('new.png', 80, 80),
        ])->assertRedirect();
        $replacement = AnimalPhoto::where('animal_id', $animal->id)->latest('id')->firstOrFail();
        $this->assertNotSame($photo->path, $replacement->path);
        $this->assertFalse(Storage::disk('local')->exists('animal-photos/private.jpg'));

        $this->actingAs($this->context['user'])->delete('/customer/animals/' . $animal->id . '/photos/' . $replacement->id)
            ->assertRedirect();
        $this->assertDatabaseMissing('animal_photos', ['id' => $replacement->id]);
        $this->assertFalse(Storage::disk('local')->exists($replacement->path));
    }
}
