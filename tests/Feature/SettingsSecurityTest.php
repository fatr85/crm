<?php

namespace Tests\Feature;

use App\Http\Middleware\EnsureCurrentSession;
use App\Models\Clinic;
use App\Models\Setting;
use App\Support\Settings;
use Illuminate\Support\Facades\Crypt;
use Tests\Concerns\CreatesUsers;
use Tests\TestCase;

class SettingsSecurityTest extends TestCase
{
    use CreatesUsers;

    public function test_only_permission_holder_can_manage_settings(): void
    {
        $clinic = Clinic::create(['name' => 'کلینیک']);
        $customer = $this->createUser('customer@example.com', [], 'customer', ['clinic_id' => $clinic->id]);
        $admin = $this->createUser('admin@example.com', ['settings.manage'], 'admin', ['clinic_id' => $clinic->id]);

        $this->actingAs($customer)->get('/settings')->assertForbidden();
        $this->actingAs($customer)->post('/settings', [])->assertForbidden();
        $this->actingAs($admin)->get('/settings')->assertOk()->assertSee('تنظیمات کلینیک');
    }

    public function test_admin_updates_clinic_branding_and_booking_defaults(): void
    {
        $clinic = Clinic::create(['name' => 'قدیمی']);
        $admin = $this->createUser('admin@example.com', ['settings.manage'], 'admin', ['clinic_id' => $clinic->id]);

        $this->actingAs($admin)->post('/settings', [
            'clinic_name' => 'کلینیک حیوانات', 'clinic_address' => 'تهران', 'clinic_phone' => '02112345678',
            'app_name' => 'پت‌کلینیک', 'primary_color' => '#123456', 'footer_text' => 'با محبت',
            'visit_duration' => 30, 'rest_duration' => 5, 'booking_daily_limit' => 2,
            'booking_weekly_limit' => 5, 'unvisited_animal_limit' => 3, 'cancellation_deadline_minutes' => 120,
            'persian_digits' => '1', 'timezone' => 'Asia/Tehran', 'password_min_length' => 10,
            'session_lifetime' => 60, 'login_max_attempts' => 5, 'login_lockout_minutes' => 5,
        ])->assertRedirect()->assertSessionHas('status');

        $this->assertSame('کلینیک حیوانات', $clinic->fresh()->name);
        $this->assertSame(30, Settings::get('visit_duration'));
        $this->assertSame('پت‌کلینیک', Settings::get('app_name'));
        $this->actingAs($admin)->get('/settings')->assertSee('پت‌کلینیک');
    }

    public function test_messenger_secrets_are_encrypted_at_rest(): void
    {
        $admin = $this->createUser('admin@example.com', ['settings.manage'], 'admin');
        $token = 'secret-telegram-token';

        $this->actingAs($admin)->post('/settings', [
            'clinic_name' => 'کلینیک', 'messenger_driver' => 'telegram',
            'backup_bot_token' => $token, 'backup_chat_id' => '12345',
            'backup_encryption_key' => 'backup-secret-key',
        ])->assertSessionHasNoErrors();

        $stored = Setting::where('key', 'backup_bot_token')->firstOrFail();
        $this->assertNotSame($token, $stored->value);
        $this->assertSame($token, Crypt::decryptString($stored->value));
        $this->assertSame($token, Settings::get('backup_bot_token'));
    }

    public function test_logout_all_devices_invalidates_other_session_versions(): void
    {
        $user = $this->createUser('admin@example.com', ['dashboard.view'], 'admin');
        $otherVersion = $user->auth_version;

        $this->actingAs($user)->withSession(['auth_version' => $otherVersion])
            ->post('/account/logout-all-devices', ['password' => 'secret'])
            ->assertRedirect('/login');

        $this->assertNotSame($otherVersion, $user->fresh()->auth_version);
        $request = \Illuminate\Http\Request::create('/admin');
        $request->setLaravelSession(app('session.store'));
        $session = new \Illuminate\Session\Store('test', new \Illuminate\Session\ArraySessionHandler(120));
        $session->start();
        $session->put('auth_version', $otherVersion);
        $request->setLaravelSession($session);
        $request->setUserResolver(fn () => $user->fresh());
        $middleware = new EnsureCurrentSession();
        $response = $middleware->handle($request, fn () => response('ok'));
        $this->assertTrue($response->isRedirection());
    }

    public function test_security_headers_and_failed_login_audit_are_present(): void
    {
        $this->createUser('admin@example.com', ['dashboard.view'], 'admin');

        $response = $this->post('/login', ['login' => 'admin@example.com', 'password' => 'wrong']);
        $response->assertSessionHasErrors();
        $this->assertDatabaseHas('audit_logs', ['action' => 'security.login_failed', 'entity_type' => 'user']);

        $this->get('/login')->assertOk()
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    }
}
