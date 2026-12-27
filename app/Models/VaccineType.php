<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class VaccineType extends Model
{
    protected $fillable = ['clinic_id', 'name', 'repeat_interval_months', 'description'];

    public function clinic(): BelongsTo
    {
        return $this->belongsTo(Clinic::class);
    }

    public function series(): HasMany
    {
        return $this->hasMany(AppointmentSeries::class, 'vaccine_type_id');
    }
}
