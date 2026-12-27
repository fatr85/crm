<?php

namespace Tests\Feature;

use App\Models\BackupLog;
use App\Models\Clinic;
use App\Services\Backup\BackupMessengerInterface;
use App\Services\Backup\BackupService;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\CreatesUsers;
use Tests\TestCase;

class BackupTest extends TestCase
{
    use CreatesUsers;

    public function test_backup_creates_zip_and_backup_log(): void
    {
        Storage::fake('local');
        $clinic = Clinic::create(['name' => 'کلینیک']);
        $admin = $this->createUser('admin@example.com', ['backups.manage'], 'admin', ['clinic_id' => $clinic->id]);
        Storage::disk('local')->put('animal-photos/test.txt', 'private-image');

        $log = BackupService::run($admin, true);

        $this->assertSame('completed', $log->status);
        $this->assertTrue(Storage::disk('local')->exists($log->path));
        $zip = new \ZipArchive();
        $this->assertTrue($zip->open(Storage::disk('local')->path($log->path)) === true);
        $this->assertNotFalse($zip->locateName('database.sql'));
        $this->assertNotFalse($zip->locateName('files/animal-photos/test.txt'));
        $zip->close();
    }

    public function test_retention_removes_old_backups(): void
    {
        Storage::fake('local');
        $clinic = Clinic::create(['name' => 'کلینیک']);
        $admin = $this->createUser('admin@example.com', ['backups.manage'], 'admin', ['clinic_id' => $clinic->id]);
        \App\Support\Settings::set('backup_retention', 1, 'integer');
        Storage::disk('local')->put('backups/old.zip', 'old');

        BackupService::run($admin, true);

        $this->assertFalse(Storage::disk('local')->exists('backups/old.zip'));
    }

    public function test_messenger_is_not_called_without_configuration(): void
    {
        Storage::fake('local');
        $clinic = Clinic::create(['name' => 'کلینیک']);
        $admin = $this->createUser('admin@example.com', ['backups.manage'], 'admin', ['clinic_id' => $clinic->id]);
        $messenger = new class implements BackupMessengerInterface {
            public int $calls = 0;
            public function send(string $path): void { $this->calls++; }
        };
        $this->app->instance(BackupMessengerInterface::class, $messenger);

        BackupService::run($admin, true);
        $this->assertSame(0, $messenger->calls);
    }

    public function test_daily_backup_is_registered_with_laravel_scheduler(): void
    {
        $events = app(\Illuminate\Console\Scheduling\Schedule::class)->events();
        $this->assertTrue(collect($events)->contains(fn ($event) => str_contains($event->command, 'clinic:backup')));
    }

    public function test_manual_backup_requires_permission(): void
    {
        $clinic = Clinic::create(['name' => 'کلینیک']);
        $user = $this->createUser('customer@example.com', [], 'customer', ['clinic_id' => $clinic->id]);

        $this->actingAs($user)->post('/admin/backups')->assertForbidden();
    }
}
