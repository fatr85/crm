<?php

namespace App\Http\Controllers;

use App\Models\VaccineType;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

class VaccineTypeController extends Controller
{
    public function store(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:190'],
            'repeat_interval_months' => ['nullable', 'integer', 'min:1'],
            'description' => ['nullable', 'string'],
        ]);
        VaccineType::create([...$data, 'clinic_id' => $request->user()->clinic_id]);

        return back()->with('status', 'نوع واکسن تعریف شد.');
    }
}
