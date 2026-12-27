<?php

namespace App\Services;

use App\Models\Animal;
use App\Models\MedicalRecord;
use App\Models\User;
use Illuminate\Support\Facades\DB;

final class MedicalRecordService
{
    public static function findAnimalForActor(User $user, int $animalId): Animal
    {
        $query = Animal::query()->where('id', $animalId);

        if ($user->doctor_id) {
            $query->where('clinic_id', $user->clinic_id)
                ->whereHas('customer.doctors', fn ($query) => $query->where('doctors.id', $user->doctor_id));
        } elseif ($user->can('medical.records.manage')) {
            if ($user->clinic_id) {
                $query->where('clinic_id', $user->clinic_id);
            }
        } else {
            $query->whereRaw('1 = 0');
        }

        return $query->firstOrFail();
    }

    public static function store(User $user, Animal $animal, array $data): MedicalRecord
    {
        return DB::transaction(function () use ($user, $animal, $data) {
            $record = MedicalRecord::create([
                ...$data,
                'clinic_id' => $animal->clinic_id,
                'animal_id' => $animal->id,
                'doctor_id' => $user->doctor_id ?? $data['doctor_id'],
                'created_by' => $user->id,
            ]);

            if (! $animal->visited_at) {
                $animal->forceFill(['visited_at' => now()])->save();
            }
            AuditService::log($user, 'medical_record.created', 'medical_record', $record->id, [], $record->toArray());

            return $record;
        });
    }

    public static function destroy(User $user, MedicalRecord $record): void
    {
        self::findAnimalForActor($user, $record->animal_id);
        $record->delete();
        AuditService::log($user, 'medical_record.deleted', 'medical_record', $record->id, $record->toArray(), []);
    }
}
