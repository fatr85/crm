<?php

namespace App\Http\Controllers;

use App\Models\AnimalBreed;
use App\Models\AnimalSpecies;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\View\View;

class LookupController extends Controller
{
    public function index(Request $request): View
    {
        $species = AnimalSpecies::with('breeds')
            ->when($request->user()->clinic_id, fn ($query, $clinicId) => $query->where('clinic_id', $clinicId))
            ->get();

        return view('admin.lookups.index', compact('species'));
    }

    public function storeSpecies(Request $request): RedirectResponse
    {
        $data = $request->validate(['name' => ['required', 'string', 'max:100']]);
        AnimalSpecies::create([
            ...$data,
            'clinic_id' => $request->user()->clinic_id,
        ]);

        return back()->with('status', 'گونه حیوان اضافه شد.');
    }

    public function storeBreed(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'species_id' => ['required', 'exists:animal_species,id'],
            'name' => ['required', 'string', 'max:100'],
        ]);
        $species = AnimalSpecies::where('id', $data['species_id'])
            ->when($request->user()->clinic_id, fn ($query, $clinicId) => $query->where('clinic_id', $clinicId))
            ->firstOrFail();
        AnimalBreed::create(['species_id' => $species->id, 'name' => $data['name']]);

        return back()->with('status', 'نژاد حیوان اضافه شد.');
    }
}
