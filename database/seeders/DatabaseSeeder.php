<?php

namespace Database\Seeders;

use App\Models\Permission;
use App\Models\Role;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $permissions = collect([
            'dashboard.view', 'settings.manage', 'customers.manage', 'animals.manage',
            'doctors.manage', 'schedules.manage', 'animals.own', 'medical.records.manage',
            'appointments.manage', 'appointments.book', 'vaccines.manage', 'reports.view',
            'audit.view', 'backups.manage',
        ])->map(fn (string $name) => Permission::firstOrCreate(['name' => $name]));

        $roles = [];
        foreach (['admin', 'doctor', 'customer', 'reception'] as $name) {
            $roles[$name] = Role::firstOrCreate(['name' => $name]);
        }
        $roles['admin']->permissions()->sync($permissions->pluck('id')->all());
        $roles['doctor']->permissions()->sync($permissions->whereIn('name', ['dashboard.view', 'appointments.manage', 'medical.records.manage'])->pluck('id'));
        $roles['customer']->permissions()->sync($permissions->whereIn('name', ['dashboard.view', 'animals.own', 'appointments.book'])->pluck('id'));
        $roles['reception']->permissions()->sync($permissions->whereIn('name', ['dashboard.view', 'customers.manage', 'animals.manage', 'appointments.manage'])->pluck('id'));
    }
}
