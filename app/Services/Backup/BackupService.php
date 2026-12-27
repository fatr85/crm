<?php

namespace App\Services\Backup;

use App\Models\BackupLog;
use App\Models\User;
use App\Support\Settings;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use PDO;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use Throwable;
use ZipArchive;

final class BackupService
{
    public static function run(?User $user = null, bool $manual = false): BackupLog
    {
        $log = BackupLog::create([
            'clinic_id' => $user?->clinic_id,
            'user_id' => $user?->id,
            'status' => 'running',
            'type' => $manual ? 'manual' : 'daily',
            'started_at' => now(),
        ]);

        try {
            $relativePath = 'backups/clinic-' . now()->format('Ymd-His') . '.zip';
            $absolutePath = Storage::disk('local')->path($relativePath);
            if (! is_dir(dirname($absolutePath))) {
                mkdir(dirname($absolutePath), 0755, true);
            }
            $zip = new ZipArchive();
            $zip->open($absolutePath, ZipArchive::CREATE | ZipArchive::OVERWRITE);
            $zip->addFromString('database.sql', self::databaseDump());
            self::addUploadedFiles($zip);
            $zip->close();

            $key = (string) Settings::get('backup_encryption_key', '');
            if ($key !== '') {
                $encryptedPath = $relativePath . '.enc';
                Storage::disk('local')->put($encryptedPath, self::encrypt(file_get_contents($absolutePath), $key));
                Storage::disk('local')->delete($relativePath);
                $relativePath = $encryptedPath;
            }

            $log->update([
                'status' => 'completed', 'path' => $relativePath, 'finished_at' => now(),
            ]);
            self::applyRetention();
            self::deliver(Storage::disk('local')->path($relativePath));

            return $log->fresh();
        } catch (Throwable $exception) {
            $log->update([
                'status' => 'failed', 'message' => $exception->getMessage(), 'finished_at' => now(),
            ]);
            throw $exception;
        }
    }

    private static function databaseDump(): string
    {
        $pdo = DB::connection()->getPdo();
        $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
        $sql = "-- Veterinary clinic backup generated with PDO\nSET NAMES utf8mb4;\n";

        if ($driver === 'sqlite') {
            $tables = $pdo->query("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")->fetchAll(PDO::FETCH_ASSOC);
            foreach ($tables as $table) {
                $name = $table['name'];
                $sql .= "\n" . $table['sql'] . ";\n";
                self::appendRows($pdo, $name, $sql, 'sqlite');
            }

            return $sql;
        }

        $tables = $pdo->query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")->fetchAll(PDO::FETCH_NUM);
        foreach ($tables as $row) {
            $name = $row[0];
            $quoted = '`' . str_replace('`', '``', $name) . '`';
            $create = $pdo->query('SHOW CREATE TABLE ' . $quoted)->fetch(PDO::FETCH_NUM);
            $sql .= "\n" . $create[1] . ";\n";
            self::appendRows($pdo, $name, $sql, 'mysql');
        }

        return $sql;
    }

    private static function appendRows(PDO $pdo, string $table, string &$sql, string $driver): void
    {
        $quoted = $driver === 'sqlite' ? '"' . str_replace('"', '""', $table) . '"' : '`' . str_replace('`', '``', $table) . '`';
        $rows = $pdo->query('SELECT * FROM ' . $quoted);
        while ($row = $rows->fetch(PDO::FETCH_ASSOC)) {
            $columns = implode(', ', array_map(fn ($column) => $driver === 'sqlite' ? '"' . $column . '"' : '`' . $column . '`', array_keys($row)));
            $values = implode(', ', array_map(fn ($value) => $value === null ? 'NULL' : $pdo->quote((string) $value), array_values($row)));
            $sql .= 'INSERT INTO ' . $quoted . ' (' . $columns . ') VALUES (' . $values . ");\n";
        }
    }

    private static function addUploadedFiles(ZipArchive $zip): void
    {
        foreach (['animal-photos', 'uploads'] as $directory) {
            $root = Storage::disk('local')->path($directory);
            if (! is_dir($root)) {
                continue;
            }
            $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, RecursiveDirectoryIterator::SKIP_DOTS));
            foreach ($iterator as $file) {
                if (! $file->isFile()) {
                    continue;
                }
                $relative = $directory . '/' . ltrim(substr($file->getPathname(), strlen($root)), '/');
                $zip->addFile($file->getPathname(), 'files/' . $relative);
            }
        }
    }

    private static function applyRetention(): void
    {
        $retention = max(1, (int) Settings::get('backup_retention', 7));
        $files = Storage::disk('local')->files('backups');
        usort($files, fn ($a, $b) => Storage::disk('local')->lastModified($b) <=> Storage::disk('local')->lastModified($a));
        foreach (array_slice($files, $retention) as $oldFile) {
            Storage::disk('local')->delete($oldFile);
        }
    }

    private static function deliver(string $path): void
    {
        if ((string) Settings::get('backup_bot_token', '') === '' || (string) Settings::get('backup_chat_id', '') === '') {
            return;
        }
        $messenger = app(BackupMessengerInterface::class);
        $messenger->send($path);
    }

    private static function encrypt(string $contents, string $key): string
    {
        $iv = random_bytes(16);
        $encrypted = openssl_encrypt($contents, 'aes-256-cbc', hash('sha256', $key, true), OPENSSL_RAW_DATA, $iv);
        if ($encrypted === false) {
            throw new \RuntimeException('رمزنگاری بکاپ ناموفق بود.');
        }

        return $iv . $encrypted;
    }
}
