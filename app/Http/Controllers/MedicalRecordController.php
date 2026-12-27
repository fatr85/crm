<?php

namespace App\Http\Controllers;

use App\Models\Animal;
use App\Models\DiagnosisCatalog;
use App\Models\MedicalRecord;
use App\Services\MedicalRecordService;
use App\Support\JalaliDate;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\View\View;

class MedicalRecordController extends Controller
{
    public function index(Request $request, Animal $animal): View
    {
        $animal = MedicalRecordService::findAnimalForActor($request->user(), $animal->id);
        $records = MedicalRecord::with(['doctor', 'diagnosis'])
            ->where('animal_id', $animal->id)->orderBy('record_date')->orderBy('id')->get();
        $catalog = DiagnosisCatalog::where('clinic_id', $animal->clinic_id)->orderBy('title')->get();

        return view('doctor.records.index', compact('animal', 'records', 'catalog'));
    }

    public function store(Request $request, Animal $animal): RedirectResponse
    {
        $animal = MedicalRecordService::findAnimalForActor($request->user(), $animal->id);
        $data = $request->validate([
            'title' => ['required', 'string', 'max:190'],
            'record_date' => ['required', 'string'],
            'diagnosis_catalog_id' => ['nullable', 'integer', 'exists:diagnosis_catalog,id'],
            'new_diagnosis_title' => ['nullable', 'string', 'max:190'],
            'symptoms' => ['nullable', 'string'],
            'diagnosis' => ['nullable', 'string'],
            'treatment' => ['nullable', 'string'],
            'prescription' => ['nullable', 'string'],
            'follow_up' => ['nullable', 'string'],
        ], [
            'title.required' => 'عنوان بیماری یا تشخیص الزامی است.',
            'record_date.required' => 'تاریخ ویزیت الزامی است.',
        ]);

        foreach (['record_date', 'follow_up'] as $field) {
            if (! empty($data[$field])) {
                $data[$field] = JalaliDate::parse($data[$field])->format('Y-m-d');
            }
        }

        if (empty($data['diagnosis_catalog_id']) && ! empty($data['new_diagnosis_title'])) {
            $catalog = DiagnosisCatalog::create([
                'clinic_id' => $animal->clinic_id,
                'title' => $data['new_diagnosis_title'],
            ]);
            $data['diagnosis_catalog_id'] = $catalog->id;
        }
        unset($data['new_diagnosis_title']);
        $data['doctor_id'] = $request->user()->doctor_id;

        MedicalRecordService::store($request->user(), $animal, $data);

        return redirect()->route('doctor.records.index', $animal)->with('status', 'پرونده درمانی ثبت شد.');
    }

    public function destroy(Request $request, MedicalRecord $record): RedirectResponse
    {
        $animalId = $record->animal_id;
        MedicalRecordService::destroy($request->user(), $record);

        return redirect()->route('doctor.records.index', ['animal' => $animalId])->with('status', 'پرونده به‌صورت نرم حذف شد.');
    }
}
