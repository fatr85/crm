<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class DiagnosisCatalog extends Model
{
    protected $table = 'diagnosis_catalog';

    protected $fillable = ['clinic_id', 'title', 'description'];

    public function clinic(): BelongsTo
    {
        return $this->belongsTo(Clinic::class);
    }

    public function records(): HasMany
    {
        return $this->hasMany(MedicalRecord::class, 'diagnosis_catalog_id');
    }
}
