<?php

namespace Tests\Feature;

use Tests\Concerns\CreatesUsers;
use Tests\TestCase;

class AuthenticationTest extends TestCase
{
    use CreatesUsers;

    public function test_guest_cannot_access_protected_pages_or_api(): void
    {
        $this->get('/admin')->assertRedirect('/login');
        $this->getJson('/api/customers')->assertUnauthorized();
    }

    public function test_user_can_login_with_mobile_and_is_redirected_to_own_panel(): void
    {
        $user = $this->createUser('09120000000', ['dashboard.view'], 'customer');

        $this->post('/login', ['login' => '09120000000', 'password' => 'secret'])
            ->assertRedirect('/customer');

        $this->assertAuthenticatedAs($user);
    }

    public function test_user_can_login_with_email(): void
    {
        $user = $this->createUser('admin@example.com', ['dashboard.view'], 'admin');

        $this->post('/login', ['login' => 'admin@example.com', 'password' => 'secret'])
            ->assertRedirect('/admin');

        $this->assertAuthenticatedAs($user);
    }

    public function test_failed_login_attempts_are_rate_limited(): void
    {
        $this->createUser('admin@example.com', ['dashboard.view'], 'admin');

        for ($i = 0; $i < 5; $i++) {
            $this->post('/login', ['login' => 'admin@example.com', 'password' => 'wrong']);
        }

        $this->post('/login', ['login' => 'admin@example.com', 'password' => 'wrong'])
            ->assertStatus(429);
    }

    public function test_logout_invalidates_the_session(): void
    {
        $user = $this->createUser('customer@example.com', ['dashboard.view'], 'customer');

        $this->actingAs($user)->post('/logout')->assertRedirect('/login');
        $this->assertGuest();
    }

    public function test_customer_panel_is_persian_and_rtl(): void
    {
        $user = $this->createUser('customer@example.com', ['dashboard.view'], 'customer');

        $this->actingAs($user)->get('/customer')
            ->assertOk()
            ->assertSee('dir="rtl"', false)
            ->assertSee('داشبورد مشتری');
    }
}
