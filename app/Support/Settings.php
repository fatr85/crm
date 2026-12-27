<?php

namespace App\Support;

use App\Models\Setting;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Crypt;

final class Settings
{
    private const SECRET_KEYS = ['backup_bot_token', 'backup_chat_id', 'backup_encryption_key'];

    public static function get(string $key, mixed $default = null): mixed
    {
        try {
            $setting = Setting::query()->where('key', $key)->first();
        } catch (QueryException) {
            // The web installer can render before the database exists.
            return $default;
        }
        if (! $setting) {
            return $default;
        }

        if ($setting->type === 'encrypted') {
            if ($setting->value === null || $setting->value === '') {
                return $default;
            }

            return Crypt::decryptString($setting->value);
        }

        return match ($setting->type) {
            'integer' => (int) $setting->value,
            'float' => (float) $setting->value,
            'boolean' => filter_var($setting->value, FILTER_VALIDATE_BOOL),
            'json', 'array' => json_decode((string) $setting->value, true),
            default => $setting->value,
        };
    }

    public static function all(): array
    {
        try {
            return Setting::query()->pluck('value', 'key')->all();
        } catch (QueryException) {
            return [];
        }
    }

    public static function set(string $key, mixed $value, string $type = 'string'): Setting
    {
        if (in_array($key, self::SECRET_KEYS, true)) {
            $type = 'encrypted';
            $value = $value === null || $value === '' ? '' : Crypt::encryptString((string) $value);
        } elseif (in_array($type, ['json', 'array'], true)) {
            $value = json_encode($value, JSON_UNESCAPED_UNICODE);
        } elseif (is_bool($value)) {
            $value = $value ? '1' : '0';
        }

        return Setting::updateOrCreate(['key' => $key], ['value' => $value, 'type' => $type]);
    }
}
