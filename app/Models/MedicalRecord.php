<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class MedicalRecord extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'clinic_id', 'animal_id', 'doctor_id', 'diagnosis_catalog_id', 'title',
        'record_date', 'symptoms', 'diagnosis', 'treatment', 'prescription',
        'follow_up', 'created_by',
    ];

    protected function casts(): array
    {
        return ['record_date' => 'date', 'follow_up' => 'date'];
    }

    public function animal(): BelongsTo
    {
        return $this->belongsTo(Animal::class);
    }

    public function doctor(): BelongsTo
    {
        return $this->belongsTo(Doctor::class);
    }

    public function diagnosis(): BelongsTo
    {
        return $this->belongsTo(DiagnosisCatalog::class, 'diagnosis_catalog_id');
    }
}
