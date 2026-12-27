<?php

namespace Tests\Feature;

use Tests\Concerns\CreatesUsers;
use Tests\TestCase;

class AuthorizationTest extends TestCase
{
    use CreatesUsers;

    public function test_admin_can_open_settings(): void
    {
        $admin = $this->createUser('admin@example.com', ['settings.manage'], 'admin');

        $this->actingAs($admin)->get('/settings')->assertOk();
    }

    public function test_doctor_cannot_open_settings_without_permission(): void
    {
        $doctor = $this->createUser('doctor@example.com', ['calendar.view'], 'doctor');

        $this->actingAs($doctor)->get('/settings')->assertForbidden();
    }

    public function test_customer_cannot_list_all_customers(): void
    {
        $customer = $this->createUser('customer@example.com', ['dashboard.view'], 'customer');

        $this->actingAs($customer)->getJson('/api/customers')->assertForbidden();
    }
}
