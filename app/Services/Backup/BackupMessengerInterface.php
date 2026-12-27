<?php

namespace App\Services\Backup;

interface BackupMessengerInterface
{
    public function send(string $path): void;
}
