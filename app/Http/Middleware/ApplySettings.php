<?php

namespace App\Http\Middleware;

use App\Support\Settings;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class ApplySettings
{
    public function handle(Request $request, Closure $next): Response
    {
        $name = Settings::get('app_name', config('app.name'));
        $timezone = Settings::get('timezone', 'Asia/Tehran');
        config([
            'app.name' => $name,
            'app.timezone' => $timezone,
            'session.lifetime' => (int) Settings::get('session_lifetime', config('session.lifetime', 120)),
        ]);
        date_default_timezone_set($timezone);

        return $next($request);
    }
}
