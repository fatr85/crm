<?php

namespace App\Http\Controllers;

use App\Models\DiagnosisCatalog;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

class DiagnosisCatalogController extends Controller
{
    public function store(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:190'],
            'description' => ['nullable', 'string'],
        ]);
        DiagnosisCatalog::create([
            ...$data,
            'clinic_id' => $request->user()->clinic_id,
        ]);

        return back()->with('status', 'بیماری به کاتالوگ اضافه شد.');
    }
}
