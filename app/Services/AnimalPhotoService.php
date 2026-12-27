<?php

namespace App\Services;

use App\Models\Animal;
use App\Models\AnimalPhoto;
use App\Models\User;
use App\Support\AnimalAccess;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class AnimalPhotoService
{
    public static function store(User $user, Animal $animal, UploadedFile $file): AnimalPhoto
    {
        AnimalAccess::findForUser($user, $animal->id);
        [$contents, $mime, $extension] = self::normalize($file);
        $path = 'animal-photos/' . $animal->id . '/' . Str::random(40) . '.' . $extension;
        Storage::disk('local')->put($path, $contents);

        return AnimalPhoto::create([
            'animal_id' => $animal->id, 'path' => $path,
            'original_name' => $file->getClientOriginalName(), 'mime_type' => $mime,
            'size' => strlen($contents), 'created_by' => $user->id,
        ]);
    }

    public static function show(User $user, AnimalPhoto $photo): AnimalPhoto
    {
        AnimalAccess::findForUser($user, $photo->animal_id);

        return $photo;
    }

    public static function replace(User $user, Animal $animal, AnimalPhoto $photo, UploadedFile $file): AnimalPhoto
    {
        AnimalAccess::findForUser($user, $animal->id);
        abort_unless((int) $photo->animal_id === (int) $animal->id, 404);
        [$contents, $mime, $extension] = self::normalize($file);
        $path = 'animal-photos/' . $animal->id . '/' . Str::random(40) . '.' . $extension;
        Storage::disk('local')->put($path, $contents);
        $oldPath = $photo->path;

        return DB::transaction(function () use ($user, $animal, $photo, $file, $path, $contents, $mime, $oldPath) {
            $replacement = AnimalPhoto::create([
                'animal_id' => $animal->id, 'path' => $path,
                'original_name' => $file->getClientOriginalName(), 'mime_type' => $mime,
                'size' => strlen($contents), 'created_by' => $user->id,
            ]);
            $photo->delete();
            Storage::disk('local')->delete($oldPath);
            AuditService::log($user, 'animal_photo.replaced', 'animal_photo', $replacement->id, ['old_path' => $oldPath], ['path' => $path]);

            return $replacement;
        });
    }

    public static function delete(User $user, Animal $animal, AnimalPhoto $photo): void
    {
        AnimalAccess::findForUser($user, $animal->id);
        abort_unless((int) $photo->animal_id === (int) $animal->id, 404);
        $path = $photo->path;
        DB::transaction(function () use ($user, $photo, $path) {
            $photo->delete();
            Storage::disk('local')->delete($path);
            AuditService::log($user, 'animal_photo.deleted', 'animal_photo', $photo->id, ['path' => $path], []);
        });
    }

    private static function normalize(UploadedFile $file): array
    {
        $path = $file->getPathname();
        $mime = (new \finfo(FILEINFO_MIME_TYPE))->file($path);
        $size = @getimagesize($path);
        if (! $size || ! in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true)) {
            throw ValidationException::withMessages(['photo' => 'فقط تصویر واقعی JPEG، PNG یا WebP با حجم حداکثر ۲ مگابایت مجاز است.']);
        }

        $contents = file_get_contents($path);
        $maxDimension = 1200;
        if ($size[0] > $maxDimension || $size[1] > $maxDimension) {
            $image = match ($mime) {
                'image/png' => imagecreatefrompng($path),
                'image/webp' => imagecreatefromwebp($path),
                default => imagecreatefromjpeg($path),
            };
            if (! $image) {
                throw ValidationException::withMessages(['photo' => 'خواندن تصویر ممکن نشد.']);
            }
            $scale = min(1, $maxDimension / max($size[0], $size[1]));
            $resized = imagescale($image, max(1, (int) round($size[0] * $scale)), max(1, (int) round($size[1] * $scale)));
            $temporary = tempnam(sys_get_temp_dir(), 'animal-photo-');
            $written = match ($mime) {
                'image/png' => imagepng($resized, $temporary),
                'image/webp' => imagewebp($resized, $temporary, 85),
                default => imagejpeg($resized, $temporary, 85),
            };
            imagedestroy($image);
            imagedestroy($resized);
            if (! $written) {
                @unlink($temporary);
                throw ValidationException::withMessages(['photo' => 'تغییر اندازه تصویر ممکن نشد.']);
            }
            $contents = file_get_contents($temporary);
            @unlink($temporary);
        }
        $extension = match ($mime) {
            'image/png' => 'png', 'image/webp' => 'webp', default => 'jpg',
        };

        return [$contents, $mime, $extension];
    }
}
