<?php

namespace App\Services;

use App\Models\AuditLog;
use App\Models\User;
use App\Support\JalaliDate;
use Illuminate\Database\Eloquent\Builder;

final class AuditService
{
    public static function log(
        ?User $user,
        string $action,
        string $entityType,
        ?int $entityId = null,
        array $old = [],
        array $new = [],
        string $severity = 'info',
        ?string $ip = null,
    ): AuditLog {
        return AuditLog::create([
            'clinic_id' => $user?->clinic_id,
            'user_id' => $user?->id,
            'action' => $action,
            'entity_type' => $entityType,
            'entity_id' => $entityId,
            'ip_address' => $ip ?? (app()->bound('request') ? request()->ip() : null),
            'severity' => $severity,
            'old_values' => $old,
            'new_values' => $new,
            'created_at' => now(),
        ]);
    }

    public static function query(User $user, array $filters = []): Builder
    {
        return AuditLog::with('user')
            ->when($user->clinic_id, fn ($query, $clinicId) => $query->where('clinic_id', $clinicId))
            ->when($filters['user_id'] ?? null, fn ($query, $value) => $query->where('user_id', $value))
            ->when($filters['role'] ?? null, fn ($query, $value) => $query->whereHas('user.roles', fn ($query) => $query->where('name', $value)))
            ->when($filters['action'] ?? null, fn ($query, $value) => $query->where('action', $value))
            ->when($filters['entity_type'] ?? null, fn ($query, $value) => $query->where('entity_type', $value))
            ->when($filters['ip'] ?? null, fn ($query, $value) => $query->where('ip_address', $value))
            ->when($filters['severity'] ?? null, fn ($query, $value) => $query->where('severity', $value))
            ->when(! empty($filters['from']), fn ($query) => $query->where('created_at', '>=', JalaliDate::parse($filters['from'])->setTime(0, 0)))
            ->when(! empty($filters['to']), fn ($query) => $query->where('created_at', '<=', JalaliDate::parse($filters['to'])->setTime(23, 59, 59)))
            ->when(! empty($filters['search']), function ($query) use ($filters) {
                $search = $filters['search'];
                $query->where(function ($query) use ($search) {
                    $query->where('action', 'like', "%{$search}%")
                        ->orWhere('entity_type', 'like', "%{$search}%")
                        ->orWhere('ip_address', 'like', "%{$search}%")
                        ->orWhere('old_values', 'like', "%{$search}%")
                        ->orWhere('new_values', 'like', "%{$search}%");
                });
            });
    }
}
