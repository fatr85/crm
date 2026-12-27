<?php

namespace App\Services\Backup;

class BaleMessenger extends TelegramMessenger
{
    protected function endpoint(string $token): string
    {
        return 'https://bot.bale.ai/bot' . $token . '/sendDocument';
    }
}
