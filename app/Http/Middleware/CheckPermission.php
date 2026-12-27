<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class CheckPermission
{
    public function handle(Request $request, Closure $next, string $permission): Response
    {
        $user = $request->user();
        if (! $user) {
            return $request->expectsJson()
                ? response()->json(['message' => 'احراز هویت لازم است.'], 401)
                : redirect()->route('login');
        }

        abort_unless($user->can($permission), 403, 'مجوز لازم برای این عملیات وجود ندارد.');

        return $next($request);
    }
}
