<?php

namespace App\Services;

use App\Models\Clinic;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Support\Settings;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

final class InstallerService
{
    private const PERMISSIONS = [
        'dashboard.view', 'settings.manage', 'customers.manage', 'animals.manage',
        'doctors.manage', 'schedules.manage', 'animals.own', 'medical.records.manage', 'appointments.manage',
        'appointments.book', 'vaccines.manage', 'reports.view', 'audit.view',
        'backups.manage',
    ];

    public static function isLocked(): bool
    {
        $lockFile = config('installer.lock_file', storage_path('app/installed.lock'));

        return is_file($lockFile) || filter_var(env('APP_INSTALLED', false), FILTER_VALIDATE_BOOL);
    }

    public static function requirements(): array
    {
        $extensions = [];
        foreach (['pdo_mysql', 'mbstring', 'openssl', 'fileinfo', 'zip', 'curl', 'intl', 'gd'] as $extension) {
            $extensions[$extension] = extension_loaded($extension);
        }

        return [
            'php' => version_compare(PHP_VERSION, '8.2.0', '>='),
            'extensions' => $extensions,
            'writable' => [
                'storage' => is_writable(storage_path()),
                'bootstrap_cache' => is_writable(base_path('bootstrap/cache')),
            ],
        ];
    }

    public function install(array $data): array
    {
        $connection = $data['db_connection'] ?? 'mysql';
        $this->configureDatabase($connection, $data);
        $this->assertConnection();

        $key = config('app.key');
        if (! $key) {
            $key = 'base64:' . base64_encode(random_bytes(32));
            config(['app.key' => $key]);
        }

        Artisan::call('migrate', ['--force' => true]);
        $this->seed($data);

        $envFile = config('installer.env_file', base_path('.env'));
        $lockFile = config('installer.lock_file', storage_path('app/installed.lock'));
        $this->ensureDirectory(dirname($envFile));
        $this->ensureDirectory(dirname($lockFile));
        $this->writeEnvironment($envFile, $data, $key, $connection);
        file_put_contents($lockFile, now()->toISOString() . "\n", LOCK_EX);

        return ['env_file' => $envFile, 'lock_file' => $lockFile];
    }

    private function configureDatabase(string $connection, array $data): void
    {
        if (! in_array($connection, ['mysql', 'mariadb', 'sqlite'], true)) {
            throw new RuntimeException('نوع پایگاه‌داده پشتیبانی نمی‌شود.');
        }

        if ($connection === 'sqlite') {
            $database = $data['db_database'];
            if (! is_file($database)) {
                $this->ensureDirectory(dirname($database));
                touch($database);
            }
            config([
                'database.default' => 'sqlite',
                'database.connections.sqlite' => [
                    'driver' => 'sqlite', 'database' => $database, 'prefix' => '',
                    'foreign_key_constraints' => true,
                ],
            ]);
            DB::purge('sqlite');

            return;
        }

        config([
            'database.default' => $connection,
            'database.connections.' . $connection => [
                'driver' => $connection,
                'host' => $data['db_host'] ?? 'localhost',
                'port' => (int) ($data['db_port'] ?? 3306),
                'database' => $data['db_database'],
                'username' => $data['db_username'] ?? '',
                'password' => $data['db_password'] ?? '',
                'charset' => 'utf8mb4',
                'collation' => 'utf8mb4_unicode_ci',
                'prefix' => '', 'strict' => true, 'engine' => null,
            ],
        ]);
        DB::purge($connection);
    }

    private function assertConnection(): void
    {
        try {
            DB::connection()->getPdo();
        } catch (Throwable $exception) {
            throw new RuntimeException('اتصال به پایگاه‌داده ناموفق بود.', 0, $exception);
        }
    }

    private function seed(array $data): void
    {
        $clinic = Clinic::firstOrCreate(
            ['name' => $data['clinic_name']],
            ['address' => $data['clinic_address'] ?? null, 'phone' => $data['clinic_phone'] ?? null, 'active' => true],
        );

        $permissions = collect(self::PERMISSIONS)->map(fn (string $name) => Permission::firstOrCreate(['name' => $name]));
        $roles = [];
        foreach (['admin', 'doctor', 'customer', 'reception'] as $name) {
            $roles[$name] = Role::firstOrCreate(['name' => $name]);
        }
        $roles['admin']->permissions()->sync($permissions->pluck('id')->all());
        $roles['doctor']->permissions()->sync([
            Permission::where('name', 'dashboard.view')->value('id'),
            Permission::where('name', 'appointments.manage')->value('id'),
            Permission::where('name', 'medical.records.manage')->value('id'),
        ]);
        $roles['customer']->permissions()->sync([
            Permission::where('name', 'dashboard.view')->value('id'),
            Permission::where('name', 'animals.own')->value('id'),
            Permission::where('name', 'appointments.book')->value('id'),
        ]);
        $roles['reception']->permissions()->sync([
            Permission::where('name', 'dashboard.view')->value('id'),
            Permission::where('name', 'customers.manage')->value('id'),
            Permission::where('name', 'animals.manage')->value('id'),
            Permission::where('name', 'appointments.manage')->value('id'),
        ]);

        $user = User::firstOrCreate(
            ['email' => $data['admin_email']],
            [
                'clinic_id' => $clinic->id, 'name' => $data['admin_name'],
                'mobile' => $data['admin_mobile'] ?? null, 'password' => $data['admin_password'],
                'active' => true,
            ],
        );
        $user->roles()->syncWithoutDetaching($roles['admin']);

        $defaults = [
            'visit_duration' => 30, 'rest_duration' => 5, 'booking_daily_limit' => 2,
            'booking_weekly_limit' => 5, 'unvisited_animal_limit' => 3,
            'cancellation_deadline_minutes' => 120, 'messenger_driver' => 'telegram',
            'backup_schedule' => '0 2 * * *', 'backup_retention' => 7,
            'persian_digits' => true, 'timezone' => 'Asia/Tehran',
            'password_min_length' => 10, 'session_lifetime' => 120,
            'login_max_attempts' => 5, 'login_lockout_minutes' => 5,
        ];
        foreach ($defaults as $key => $value) {
            $type = is_bool($value) ? 'boolean' : (is_int($value) ? 'integer' : 'string');
            Settings::set($key, $value, $type);
        }
        Settings::set('clinic_name', $clinic->name);
        Settings::set('clinic_hours', '09:00–17:00');
    }

    private function writeEnvironment(string $path, array $data, string $key, string $connection): void
    {
        $values = [
            'APP_NAME' => $data['clinic_name'], 'APP_ENV' => 'production', 'APP_KEY' => $key,
            'APP_DEBUG' => 'false', 'APP_URL' => $data['app_url'] ?? url('/'),
            'APP_LOCALE' => 'fa', 'APP_FALLBACK_LOCALE' => 'fa', 'APP_INSTALLED' => 'true',
            'DB_CONNECTION' => $connection, 'DB_HOST' => $data['db_host'] ?? 'localhost',
            'DB_PORT' => $data['db_port'] ?? 3306, 'DB_DATABASE' => $data['db_database'],
            'DB_USERNAME' => $data['db_username'] ?? '', 'DB_PASSWORD' => $data['db_password'] ?? '',
            'SESSION_DRIVER' => 'database', 'SESSION_LIFETIME' => '120', 'SESSION_ENCRYPT' => 'false',
            'CACHE_STORE' => 'database', 'QUEUE_CONNECTION' => 'database', 'FILESYSTEM_DISK' => 'local',
            'LOG_CHANNEL' => 'single', 'LOG_LEVEL' => 'error', 'BCRYPT_ROUNDS' => '12',
        ];
        $lines = ["; Generated by the veterinary clinic web installer\n"];
        foreach ($values as $key => $value) {
            $lines[] = $key . '=' . $this->envValue((string) $value) . "\n";
        }
        if (file_put_contents($path, implode('', $lines), LOCK_EX) === false) {
            throw new RuntimeException('نوشتن فایل محیط ناموفق بود.');
        }
        @chmod($path, 0640);
    }

    private function envValue(string $value): string
    {
        return '"' . addcslashes($value, "\\\"\$") . '"';
    }

    private function ensureDirectory(string $directory): void
    {
        if (! is_dir($directory) && ! mkdir($directory, 0755, true) && ! is_dir($directory)) {
            throw new RuntimeException('ایجاد پوشه ناموفق بود.');
        }
    }
}
