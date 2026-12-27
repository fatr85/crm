<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class Appointment extends Model
{
    use SoftDeletes;

    public const PENDING = 'pending';
    public const CONFIRMED = 'confirmed';
    public const COMPLETED = 'completed';
    public const CANCELLED = 'cancelled';
    public const NO_SHOW = 'no_show';

    protected $fillable = [
        'clinic_id', 'doctor_id', 'customer_id', 'animal_id', 'appointment_series_id',
        'starts_at', 'ends_at', 'rest_duration', 'status', 'notes', 'created_by',
    ];

    protected $appends = ['status_label'];

    protected function casts(): array
    {
        return [
            'starts_at' => 'datetime', 'ends_at' => 'datetime',
            'rest_duration' => 'integer',
        ];
    }

    public function clinic(): BelongsTo
    {
        return $this->belongsTo(Clinic::class);
    }

    public function doctor(): BelongsTo
    {
        return $this->belongsTo(Doctor::class);
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function animal(): BelongsTo
    {
        return $this->belongsTo(Animal::class);
    }

    public function series(): BelongsTo
    {
        return $this->belongsTo(AppointmentSeries::class, 'appointment_series_id');
    }

    public function scopeActive($query)
    {
        return $query->where('status', '!=', self::CANCELLED);
    }

    public function getStatusLabelAttribute(): string
    {
        return [
            self::PENDING => 'در انتظار تایید',
            self::CONFIRMED => 'تایید شده',
            self::COMPLETED => 'انجام شده',
            self::CANCELLED => 'لغو شده',
            self::NO_SHOW => 'عدم حضور',
        ][$this->status] ?? $this->status;
    }
}
