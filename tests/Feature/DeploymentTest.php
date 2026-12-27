<?php

namespace Tests\Feature;

use App\Services\InstallerService;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class DeploymentTest extends TestCase
{
    private string $directory;

    protected function setUp(): void
    {
        parent::setUp();
        $this->directory = sys_get_temp_dir() . '/crm-deployment-' . bin2hex(random_bytes(6));
        mkdir($this->directory, 0755, true);
        config([
            'installer.lock_file' => $this->directory . '/installed.lock',
            'installer.env_file' => $this->directory . '/.env',
        ]);
    }

    protected function tearDown(): void
    {
        foreach (glob($this->directory . '/*') ?: [] as $file) {
            @unlink($file);
        }
        @rmdir($this->directory);
        parent::tearDown();
    }

    public function test_installer_is_public_before_lock_and_locked_after(): void
    {
        $this->get('/install')->assertOk()->assertSee('نصب سامانه');
        file_put_contents(config('installer.lock_file'), 'locked');
        $this->get('/install')->assertNotFound();
        $this->post('/install', [])->assertNotFound();
    }

    public function test_installer_validates_required_input(): void
    {
        $this->post('/install', [])->assertSessionHasErrors(['db_host', 'db_database', 'admin_email', 'admin_password']);
    }

    public function test_installer_initializes_sqlite_database_and_creates_lock(): void
    {
        $database = $this->directory . '/database.sqlite';
        touch($database);
        $originalDefault = config('database.default');
        $originalSqlite = config('database.connections.sqlite');

        try {
            $result = (new InstallerService())->install([
                'db_connection' => 'sqlite', 'db_database' => $database,
                'admin_name' => 'مدیر کلینیک', 'admin_email' => 'admin@example.com',
                'admin_password' => 'StrongPassword123!', 'clinic_name' => 'کلینیک آزمایشی',
            ]);

            $this->assertFileExists($result['env_file']);
            $this->assertFileExists($result['lock_file']);
            $this->assertSame('sqlite', config('database.default'));
            $this->assertDatabaseHas('users', ['email' => 'admin@example.com']);
            $this->assertDatabaseHas('roles', ['name' => 'admin']);
            $this->assertDatabaseHas('permissions', ['name' => 'doctors.manage']);
            $this->assertDatabaseHas('permissions', ['name' => 'schedules.manage']);
            $this->assertDatabaseHas('clinics', ['name' => 'کلینیک آزمایشی']);
            $this->get('/install')->assertNotFound();
        } finally {
            config(['database.default' => $originalDefault, 'database.connections.sqlite' => $originalSqlite]);
            DB::purge();
        }
    }

    public function test_deployment_rules_deny_sensitive_files(): void
    {
        $root = file_get_contents(base_path('.htaccess'));
        $public = file_get_contents(public_path('.htaccess'));

        $this->assertStringContainsString('.env', $root);
        $this->assertStringContainsString('storage', $root);
        $this->assertStringContainsString('Require all denied', $root);
        $this->assertStringContainsString('Options -Indexes', $public);
    }
}
