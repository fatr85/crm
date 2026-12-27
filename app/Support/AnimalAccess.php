<?php

namespace App\Support;

use App\Models\Animal;
use App\Models\Customer;
use App\Models\User;

final class AnimalAccess
{
    public static function findForUser(User $user, int $animalId): Animal
    {
        $query = Animal::query()->where('id', $animalId);

        if ($user->can('animals.manage')) {
            if ($user->clinic_id) {
                $query->where('clinic_id', $user->clinic_id);
            }
        } elseif ($user->customer_id) {
            $query->where('customer_id', $user->customer_id);
        } else {
            $query->whereRaw('1 = 0');
        }

        return $query->firstOrFail();
    }

    public static function customerForUser(User $user, ?int $customerId = null): Customer
    {
        if ($user->can('animals.manage') && $customerId) {
            $query = Customer::query()->where('id', $customerId);
            if ($user->clinic_id) {
                $query->where('clinic_id', $user->clinic_id);
            }

            return $query->firstOrFail();
        }

        if ($user->customer_id) {
            return Customer::query()->where('id', $user->customer_id)->firstOrFail();
        }

        abort(403, 'مشتری برای این کاربر تعریف نشده است.');
    }
}
