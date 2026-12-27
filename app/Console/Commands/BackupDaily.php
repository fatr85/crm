<?php

namespace App\Console\Commands;

use App\Services\Backup\BackupService;
use Illuminate\Console\Command;

class BackupDaily extends Command
{
    protected $signature = 'clinic:backup {--manual}';

    protected $description = 'Create a PDO-based daily database and upload backup';

    public function handle(): int
    {
        try {
            BackupService::run();
            $this->info('Backup completed.');

            return self::SUCCESS;
        } catch (\Throwable $exception) {
            $this->error('Backup failed: ' . $exception->getMessage());

            return self::FAILURE;
        }
    }
}
