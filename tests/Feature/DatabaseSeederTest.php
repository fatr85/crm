<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

class DatabaseSeederTest extends TestCase
{
    public function test_default_seeder_does_not_create_a_test_user(): void
    {
        Artisan::call('db:seed', ['--force' => true]);

        $this->assertSame(0, User::count());
        $this->assertDatabaseHas('roles', ['name' => 'admin']);
        $this->assertDatabaseHas('permissions', ['name' => 'appointments.manage']);
    }
}
