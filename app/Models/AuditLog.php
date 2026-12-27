<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use LogicException;

class AuditLog extends Model
{
    public $timestamps = false;

    protected $fillable = [
        'clinic_id', 'user_id', 'action', 'entity_type', 'entity_id',
        'ip_address', 'severity', 'old_values', 'new_values', 'created_at',
    ];

    protected function casts(): array
    {
        return [
            'old_values' => 'array', 'new_values' => 'array', 'created_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::updating(fn () => throw new LogicException('لاگ‌های ممیزی فقط‌افزودنی هستند و قابل ویرایش نیستند.'));
        static::deleting(fn () => throw new LogicException('لاگ‌های ممیزی فقط‌افزودنی هستند و قابل حذف نیستند.'));
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function clinic(): BelongsTo
    {
        return $this->belongsTo(Clinic::class);
    }
}
