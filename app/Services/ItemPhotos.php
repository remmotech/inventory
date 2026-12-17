<?php

namespace App\Services;

use App\Models\Item;
use App\Models\ItemPhoto;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

/**
 * Saves an item's photos from the form.
 *
 * The form sends `photo_order`: the photos you want, in order (first = cover),
 * each as a token:
 *   e:12  keep existing photo #12
 *   n:0   the first newly uploaded file (photos[0])
 *   o:2   the third online image the lookup found for this barcode
 * Existing photos not in the list are deleted. At most 5 are kept.
 *
 * Online images are taken from our own cached lookup for the barcode,
 * never from a URL the browser sends.
 */
class ItemPhotos
{
    /** Most photos an item can have. */
    public const MAX = 5;

    public function __construct(private ProductLookup $lookup) {}

    public function sync(Item $item, Request $request): void
    {
        if (! $request->boolean('photos_submitted')) {
            return; // form didn't touch photos
        }

        $order = array_values(array_filter((array) $request->input('photo_order', []), 'is_string'));
        $uploads = array_values((array) $request->file('photos', []));
        $online = $item->barcode
            ? array_values($this->lookup->cachedOnly($item->barcode)['product']['image_urls'] ?? [])
            : [];

        $existing = $item->photos()->get()->keyBy('id');
        $keptIds = [];
        $position = 0;

        foreach ($order as $token) {
            if ($position >= ItemPhoto::MAX_PER_ITEM) {
                break;
            }

            [$kind, $ref] = array_pad(explode(':', $token, 2), 2, '');
            $index = (int) $ref;

            if ($kind === 'e' && isset($existing[$index])) {
                $existing[$index]->update(['position' => $position++]);
                $keptIds[] = $index;
            } elseif ($kind === 'n' && isset($uploads[$index])) {
                $path = $uploads[$index]->store('items', 'public');
                $keptIds[] = $item->photos()->create(['path' => $path, 'position' => $position++])->id;
            } elseif ($kind === 'o' && isset($online[$index]) && ($path = $this->lookup->downloadImage($online[$index]))) {
                $keptIds[] = $item->photos()->create(['path' => $path, 'position' => $position++])->id;
            }
        }

        foreach ($existing as $id => $photo) {
            if (! in_array($id, $keptIds, true)) {
                Storage::disk('public')->delete($photo->path);
                $photo->delete();
            }
        }

        $this->syncCover($item);
    }

    /** items.photo_path mirrors the cover, so lists stay a single query. */
    public function syncCover(Item $item): void
    {
        $cover = $item->photos()->first();
        $item->forceFill(['photo_path' => $cover?->path])->save();
    }

    public function deleteAll(Item $item): void
    {
        foreach ($item->photos()->get() as $photo) {
            Storage::disk('public')->delete($photo->path);
        }

        if ($item->photo_path && ! $item->photos()->where('path', $item->photo_path)->exists()) {
            Storage::disk('public')->delete($item->photo_path);
        }
    }
}
