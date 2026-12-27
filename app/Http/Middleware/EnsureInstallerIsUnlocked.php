<?php

namespace App\Http\Middleware;

use App\Services\InstallerService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureInstallerIsUnlocked
{
    public function handle(Request $request, Closure $next): Response
    {
        if (InstallerService::isLocked()) {
            abort(404);
        }

        return $next($request);
    }
}
