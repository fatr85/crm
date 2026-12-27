<?php

namespace App\Http\Controllers;

use App\Models\Animal;
use App\Models\AnimalBreed;
use App\Models\AnimalInsurance;
use App\Models\AnimalPhoto;
use App\Models\AnimalSpecies;
use App\Support\AnimalAccess;
use App\Support\JalaliDate;
use App\Support\Settings;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Illuminate\View\View;

class AnimalController extends Controller
{
    public function customerIndex(Request $request): View
    {
        $customer = AnimalAccess::customerForUser($request->user());
        $animals = Animal::with(['species', 'breed', 'photos'])
            ->where('customer_id', $customer->id)->latest()->get();
        $species = AnimalSpecies::with('breeds')->where('clinic_id', $customer->clinic_id)->get();

        return view('customer.animals.index', compact('customer', 'animals', 'species'));
    }

    public function customerStore(Request $request): RedirectResponse
    {
        $customer = AnimalAccess::customerForUser($request->user(), $request->integer('customer_id'));
        $data = $request->validate([
            'name' => ['required', 'string', 'max:190'],
            'species_id' => ['required', 'integer', 'exists:animal_species,id'],
            'breed_id' => ['nullable', 'integer', 'exists:animal_breeds,id'],
            'gender' => ['required', 'in:male,female,unknown'],
            'birth_date' => ['nullable', 'string'],
            'weight' => ['nullable', 'numeric', 'min:0', 'max:500'],
            'color' => ['nullable', 'string', 'max:100'],
            'microchip' => ['nullable', 'string', 'max:100', 'unique:animals,microchip'],
            'allergies' => ['nullable', 'string'],
            'notes' => ['nullable', 'string'],
        ], [
            'name.required' => 'نام حیوان الزامی است.',
            'species_id.required' => 'گونه حیوان را انتخاب کنید.',
            'gender.required' => 'جنسیت حیوان را مشخص کنید.',
        ]);

        $species = AnimalSpecies::where('id', $data['species_id'])->where('clinic_id', $customer->clinic_id)->firstOrFail();
        if (! empty($data['breed_id'])) {
            AnimalBreed::where('id', $data['breed_id'])->where('species_id', $species->id)->firstOrFail();
        }

        $limit = (int) Settings::get('unvisited_animal_limit', 3);
        $unvisited = Animal::where('customer_id', $customer->id)->whereNull('visited_at')->count();
        if ($unvisited >= $limit) {
            throw ValidationException::withMessages([
                'animal_limit' => 'سقف حیوانات ویزیت‌نشده تکمیل است؛ ابتدا پرونده یکی از حیوانات را کامل کنید.',
            ]);
        }

        $data['birth_date'] = isset($data['birth_date']) && $data['birth_date'] !== ''
            ? JalaliDate::parse($data['birth_date'])->format('Y-m-d')
            : null;
        $animal = Animal::create([
            ...$data,
            'clinic_id' => $customer->clinic_id,
            'customer_id' => $customer->id,
            'created_by' => $request->user()->id,
        ]);

        return redirect()->route('customer.animals.index')->with('status', 'حیوان با وضعیت «ویزیت‌نشده» ثبت شد.');
    }

    public function show(Request $request, Animal $animal): View
    {
        $animal = AnimalAccess::findForUser($request->user(), $animal->id);
        $animal->load(['species', 'breed', 'photos', 'insurances', 'customer']);

        return view('customer.animals.show', compact('animal'));
    }

    public function storePhoto(Request $request, Animal $animal): RedirectResponse
    {
        $animal = AnimalAccess::findForUser($request->user(), $animal->id);
        $request->validate(['photo' => ['required', 'file', 'max:2048']]);
        $file = $request->file('photo');
        $mime = (new \finfo(FILEINFO_MIME_TYPE))->file($file->getPathname());
        $imageSize = @getimagesize($file->getPathname());

        if (! $imageSize || ! in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true)) {
            throw ValidationException::withMessages(['photo' => 'فقط تصویر واقعی JPEG، PNG یا WebP با حجم حداکثر ۲ مگابایت مجاز است.']);
        }

        $extension = match ($mime) {
            'image/png' => 'png',
            'image/webp' => 'webp',
            default => 'jpg',
        };
        $path = 'animal-photos/' . $animal->id . '/' . Str::random(40) . '.' . $extension;
        Storage::disk('local')->put($path, file_get_contents($file->getPathname()));
        AnimalPhoto::create([
            'animal_id' => $animal->id,
            'path' => $path,
            'original_name' => $file->getClientOriginalName(),
            'mime_type' => $mime,
            'size' => $file->getSize(),
            'created_by' => $request->user()->id,
        ]);

        return back()->with('status', 'تصویر حیوان بارگذاری شد.');
    }

    public function storeInsurance(Request $request, Animal $animal): RedirectResponse
    {
        $animal = AnimalAccess::findForUser($request->user(), $animal->id);
        $data = $request->validate([
            'number' => ['required', 'string', 'max:100'],
            'type' => ['nullable', 'string', 'max:100'],
            'insurer' => ['nullable', 'string', 'max:190'],
            'start_date' => ['nullable', 'string'],
            'expiry_date' => ['nullable', 'string'],
        ]);
        foreach (['start_date', 'expiry_date'] as $field) {
            if (! empty($data[$field])) {
                $data[$field] = JalaliDate::parse($data[$field])->format('Y-m-d');
            }
        }
        AnimalInsurance::create([...$data, 'animal_id' => $animal->id]);

        return back()->with('status', 'بیمه یا شناسنامه دامی ثبت شد.');
    }
}
