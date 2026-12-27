<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

class EnsureCurrentSession
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if (! $user) {
            return $next($request);
        }

        $currentVersion = (int) $user->auth_version;
        $sessionVersion = $request->session()->get('auth_version');

        // Sessions created before this hardening feature have version zero.
        if ($sessionVersion === null && $currentVersion === 0) {
            $request->session()->put('auth_version', 0);

            return $next($request);
        }

        if ((int) $sessionVersion !== $currentVersion) {
            Auth::logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();

            return redirect()->route('login')->withErrors([
                'login' => 'نشست شما به دلیل خروج از دستگاه‌های دیگر باطل شده است. دوباره وارد شوید.',
            ]);
        }

        return $next($request);
    }
}
