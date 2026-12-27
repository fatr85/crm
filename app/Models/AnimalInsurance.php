<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class AnimalInsurance extends Model
{
    use SoftDeletes;

    protected $fillable = ['animal_id', 'number', 'type', 'insurer', 'start_date', 'expiry_date'];

    protected function casts(): array
    {
        return ['start_date' => 'date', 'expiry_date' => 'date'];
    }

    public function animal(): BelongsTo
    {
        return $this->belongsTo(Animal::class);
    }
}
