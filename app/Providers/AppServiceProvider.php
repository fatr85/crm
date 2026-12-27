<?php

namespace App\Providers;

use App\Models\User;
use App\Support\Settings;
use Illuminate\Support\Facades\Gate;
use App\Services\Backup\BackupMessengerInterface;
use App\Services\Backup\BaleMessenger;
use App\Services\Backup\TelegramMessenger;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        //
    }

    public function boot(): void
    {
        $this->app->bind(BackupMessengerInterface::class, function () {
            return Settings::get('messenger_driver', 'telegram') === 'bale'
                ? $this->app->make(BaleMessenger::class)
                : $this->app->make(TelegramMessenger::class);
        });
        Gate::before(function (User $user, string $ability): ?bool {
            return $user->hasPermissionTo($ability) ? true : null;
        });
    }
}
