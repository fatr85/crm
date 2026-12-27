<?php

namespace Tests\Concerns;

use App\Models\Permission;
use App\Models\Role;
use App\Models\User;

trait CreatesUsers
{
    protected function createUser(string $login = 'user@example.com', array $permissions = [], string $role = 'customer', array $attributes = []): User
    {
        $user = User::create([
            'name' => 'کاربر آزمایشی',
            'email' => str_contains($login, '@') ? $login : null,
            'mobile' => str_contains($login, '@') ? null : $login,
            'password' => 'secret',
            'active' => true,
            ...$attributes,
        ]);

        $roleModel = Role::firstOrCreate(['name' => $role]);
        $permissionIds = [];
        foreach ($permissions as $permission) {
            $permissionIds[] = Permission::firstOrCreate(['name' => $permission])->id;
        }
        $roleModel->permissions()->syncWithoutDetaching($permissionIds);
        $user->roles()->syncWithoutDetaching($roleModel);

        return $user->fresh();
    }
}
