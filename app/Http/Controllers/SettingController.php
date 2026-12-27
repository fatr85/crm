<?php

namespace App\Http\Controllers;

use App\Models\Clinic;
use App\Services\AuditService;
use App\Support\Settings;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\View\View;

class SettingController extends Controller
{
    private const SECRET_KEYS = [
        'backup_bot_token', 'backup_chat_id', 'backup_encryption_key',
    ];

    public function index(Request $request): View
    {
        return view('settings.index', [
            'settings' => Settings::all(),
            'clinic' => $request->user()->clinic,
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'clinic_name' => ['sometimes', 'required', 'string', 'max:190'],
            'clinic_address' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'clinic_phone' => ['sometimes', 'nullable', 'string', 'max:30'],
            'clinic_hours' => ['sometimes', 'nullable', 'string', 'max:190'],
            'app_name' => ['sometimes', 'required', 'string', 'max:190'],
            'primary_color' => ['sometimes', 'nullable', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'footer_text' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'visit_duration' => ['sometimes', 'integer', 'min:5', 'max:240'],
            'rest_duration' => ['sometimes', 'integer', 'min:0', 'max:120'],
            'booking_daily_limit' => ['sometimes', 'integer', 'min:1', 'max:100'],
            'booking_weekly_limit' => ['sometimes', 'integer', 'min:1', 'max:700'],
            'unvisited_animal_limit' => ['sometimes', 'integer', 'min:1', 'max:100'],
            'cancellation_deadline_minutes' => ['sometimes', 'integer', 'min:0', 'max:10080'],
            'messenger_driver' => ['sometimes', 'in:telegram,bale'],
            'backup_bot_token' => ['sometimes', 'nullable', 'string', 'max:500'],
            'backup_chat_id' => ['sometimes', 'nullable', 'string', 'max:190'],
            'backup_encryption_key' => ['sometimes', 'nullable', 'string', 'min:16', 'max:500'],
            'backup_schedule' => ['sometimes', 'nullable', 'string', 'max:100'],
            'backup_retention' => ['sometimes', 'integer', 'min:1', 'max:365'],
            'persian_digits' => ['sometimes', 'boolean'],
            'timezone' => ['sometimes', 'in:Asia/Tehran,UTC,America/New_York,Europe/London'],
            'password_min_length' => ['sometimes', 'integer', 'min:8', 'max:72'],
            'session_lifetime' => ['sometimes', 'integer', 'min:5', 'max:10080'],
            'login_max_attempts' => ['sometimes', 'integer', 'min:1', 'max:20'],
            'login_lockout_minutes' => ['sometimes', 'integer', 'min:1', 'max:1440'],
        ], [
            'clinic_name.required' => 'نام کلینیک الزامی است.',
            'primary_color.regex' => 'رنگ اصلی باید کد شش‌رقمی مانند #123456 باشد.',
            'backup_encryption_key.min' => 'کلید رمزنگاری بکاپ دست‌کم ۱۶ کاراکتر باشد.',
        ]);

        $clinicData = [];
        foreach (['clinic_name' => 'name', 'clinic_address' => 'address', 'clinic_phone' => 'phone'] as $input => $column) {
            if (array_key_exists($input, $data)) {
                $clinicData[$column] = $data[$input];
            }
        }
        if ($clinicData !== []) {
            $clinic = $request->user()->clinic;
            if ($clinic) {
                $clinic->update($clinicData);
            } else {
                $clinic = Clinic::create($clinicData + ['name' => 'کلینیک']);
                $request->user()->forceFill(['clinic_id' => $clinic->id])->save();
            }
        }

        $settingFields = array_diff_key($data, array_flip(['clinic_name', 'clinic_address', 'clinic_phone']));
        foreach ($settingFields as $key => $value) {
            $type = match (true) {
                in_array($key, self::SECRET_KEYS, true) => 'encrypted',
                in_array($key, ['visit_duration', 'rest_duration', 'booking_daily_limit', 'booking_weekly_limit', 'unvisited_animal_limit', 'cancellation_deadline_minutes', 'backup_retention', 'password_min_length', 'session_lifetime', 'login_max_attempts', 'login_lockout_minutes'], true) => 'integer',
                in_array($key, ['persian_digits'], true) => 'boolean',
                default => 'string',
            };
            Settings::set($key, $value, $type);
        }

        AuditService::log($request->user(), 'settings.updated', 'setting', null, [], array_keys($settingFields));

        return back()->with('status', 'تنظیمات با موفقیت ذخیره شد.');
    }
}
