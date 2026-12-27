<?php

namespace App\Http\Controllers;

use App\Models\Animal;
use App\Models\AnimalPhoto;
use App\Services\AnimalPhotoService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\Response;

class AnimalPhotoController extends Controller
{
    public function show(Request $request, AnimalPhoto $photo): Response
    {
        $photo = AnimalPhotoService::show($request->user(), $photo);

        return Storage::disk('local')->response($photo->path, $photo->original_name, [
            'Content-Type' => $photo->mime_type,
            'Cache-Control' => 'private, max-age=60',
        ]);
    }

    public function replace(Request $request, Animal $animal, AnimalPhoto $photo): RedirectResponse
    {
        $request->validate(['photo' => ['required', 'file', 'max:2048']]);
        AnimalPhotoService::replace($request->user(), $animal, $photo, $request->file('photo'));

        return back()->with('status', 'تصویر با نسخه جدید جایگزین شد.');
    }

    public function destroy(Request $request, Animal $animal, AnimalPhoto $photo): RedirectResponse
    {
        AnimalPhotoService::delete($request->user(), $animal, $photo);

        return back()->with('status', 'تصویر حذف شد.');
    }
}
