<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\AuditService;
use App\Support\Settings;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\View\View;

class AuthenticatedSessionController extends Controller
{
    public function create(Request $request): View|RedirectResponse
    {
        if ($request->user()) {
            return redirect($request->user()->dashboardPath());
        }

        return view('auth.login');
    }

    public function store(Request $request): RedirectResponse|\Illuminate\Http\Response
    {
        $credentials = $request->validate([
            'login' => ['required', 'string', 'max:190'],
            'password' => ['required', 'string'],
        ], [
            'login.required' => 'ایمیل یا شماره موبایل را وارد کنید.',
            'password.required' => 'رمز عبور را وارد کنید.',
        ]);

        $login = Str::lower($credentials['login']);
        $key = Str::lower($request->ip() . '|' . $login);
        $maxAttempts = (int) Settings::get('login_max_attempts', 5);
        $lockoutMinutes = (int) Settings::get('login_lockout_minutes', 5);

        if (RateLimiter::tooManyAttempts($key, $maxAttempts)) {
            return response()->view('auth.login', [
                'error' => 'تعداد تلاش‌های ناموفق بیش از حد مجاز است. چند دقیقه بعد دوباره تلاش کنید.',
            ], 429);
        }

        $user = User::query()
            ->where('email', $credentials['login'])
            ->orWhere('mobile', $credentials['login'])
            ->first();

        if (! $user || ! $user->active || ! Hash::check($credentials['password'], $user->password)) {
            RateLimiter::hit($key, $lockoutMinutes * 60);
            AuditService::log(null, 'security.login_failed', 'user', $user?->id, [], [
                'login' => $login,
            ], 'warning', $request->ip());

            return back()->withInput($request->only('login'))->withErrors([
                'login' => 'اطلاعات ورود صحیح نیست یا حساب غیرفعال است.',
            ]);
        }

        RateLimiter::clear($key);
        Auth::login($user, $request->boolean('remember'));
        $request->session()->regenerate();
        $request->session()->put('auth_version', (int) $user->auth_version);
        $user->forceFill(['last_login_at' => now()])->save();
        AuditService::log($user, 'security.login_succeeded', 'user', $user->id, [], [], 'info', $request->ip());

        return redirect()->intended($user->dashboardPath());
    }

    public function destroy(Request $request): RedirectResponse
    {
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('login');
    }

    public function logoutAllDevices(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'password' => ['required', 'string'],
        ], ['password.required' => 'برای خروج از همه دستگاه‌ها رمز عبور را وارد کنید.']);
        $user = $request->user();

        if (! Hash::check($data['password'], $user->password)) {
            return back()->withErrors(['password' => 'رمز عبور صحیح نیست.']);
        }

        $user->forceFill(['auth_version' => (int) $user->auth_version + 1])->save();
        AuditService::log($user, 'security.logout_all_devices', 'user', $user->id);
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('login')->with('status', 'از همه دستگاه‌ها خارج شدید.');
    }
}
