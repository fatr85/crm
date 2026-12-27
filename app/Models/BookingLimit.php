<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class BookingLimit extends Model
{
    protected $fillable = ['clinic_id', 'user_id', 'daily_limit', 'weekly_limit', 'unvisited_animal_limit', 'cancellation_deadline_minutes'];

    public function clinic(): BelongsTo
    {
        return $this->belongsTo(Clinic::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
