<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Animal extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'clinic_id', 'customer_id', 'species_id', 'breed_id', 'name', 'gender',
        'birth_date', 'weight', 'color', 'microchip', 'allergies', 'notes',
        'visited_at', 'created_by',
    ];

    protected $appends = ['status_label'];

    protected function casts(): array
    {
        return [
            'birth_date' => 'date',
            'visited_at' => 'datetime',
            'weight' => 'decimal:2',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function species(): BelongsTo
    {
        return $this->belongsTo(AnimalSpecies::class, 'species_id');
    }

    public function breed(): BelongsTo
    {
        return $this->belongsTo(AnimalBreed::class, 'breed_id');
    }

    public function photos(): HasMany
    {
        return $this->hasMany(AnimalPhoto::class);
    }

    public function insurances(): HasMany
    {
        return $this->hasMany(AnimalInsurance::class);
    }

    public function medicalRecords(): HasMany
    {
        return $this->hasMany(MedicalRecord::class);
    }

    public function getStatusLabelAttribute(): string
    {
        return $this->visited_at ? 'ویزیت‌شده' : 'ویزیت‌نشده';
    }

    public function isVisited(): bool
    {
        return $this->visited_at !== null;
    }
}
