<?php

namespace App\Services\Backup;

use App\Support\Settings;
use GuzzleHttp\Client;

class TelegramMessenger implements BackupMessengerInterface
{
    public function __construct(protected ?Client $client = null)
    {
        $this->client ??= new Client(['timeout' => 60]);
    }

    public function send(string $path): void
    {
        $token = (string) Settings::get('backup_bot_token', '');
        $chatId = (string) Settings::get('backup_chat_id', '');
        if ($token === '' || $chatId === '') {
            return;
        }

        $chunkSize = max(1024 * 1024, (int) Settings::get('backup_chunk_size', 45 * 1024 * 1024));
        $handle = fopen($path, 'rb');
        $part = 1;
        while (! feof($handle)) {
            $contents = fread($handle, $chunkSize);
            if ($contents === false || $contents === '') {
                break;
            }
            $this->client->post($this->endpoint($token), ['multipart' => [
                ['name' => 'chat_id', 'contents' => $chatId],
                ['name' => 'document', 'filename' => basename($path) . '.part' . $part, 'contents' => $contents],
            ]]);
            $part++;
        }
        fclose($handle);
    }

    protected function endpoint(string $token): string
    {
        return 'https://api.telegram.org/bot' . $token . '/sendDocument';
    }
}
