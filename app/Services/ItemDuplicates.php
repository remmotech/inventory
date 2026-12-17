<?php

namespace App\Services;

use App\Models\Item;
use App\Models\ItemBarcode;
use App\Models\ItemPhoto;
use App\Support\Barcode;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Finding and merging items that are really the same product.
 */
class ItemDuplicates
{
    public function __construct(private ItemPhotos $photos) {}

    /** "Intellinet 5-Port Gigabit PoE+ Switch!" → "intellinet 5 port gigabit poe switch" */
    public static function normalize(string $name): string
    {
        $name = Str::lower(Str::ascii($name));
        $name = preg_replace('/[^a-z0-9]+/', ' ', $name) ?? $name;

        return trim(preg_replace('/\s+/', ' ', $name) ?? $name);
    }

    /**
     * Items whose name is the same or nearly the same.
     *
     * @return Collection<int, Item>
     */
    public function similarTo(string $name, ?int $exceptId = null, int $limit = 5): Collection
    {
        $target = self::normalize($name);

        if (mb_strlen($target) < 3) {
            return collect();
        }

        // Narrow down in SQL by the longest word, then score in PHP.
        $words = collect(explode(' ', $target))->sortByDesc(fn ($w) => mb_strlen($w))->values();
        $key = $words->first();

        return Item::query()
            ->when($exceptId, fn ($q) => $q->whereKeyNot($exceptId))
            ->where('name', 'like', '%'.str_replace(['%', '_'], ['\\%', '\\_'], $key).'%')
            ->limit(200)
            ->get(['id', 'name', 'quantity', 'barcode', 'sku', 'type', 'photo_path'])
            ->map(function (Item $item) use ($target) {
                $other = self::normalize($item->name);
                similar_text($target, $other, $percent);
                $item->setAttribute('similarity', $other === $target ? 100 : (int) round($percent));
                $item->setAttribute('match', 'name');

                return $item;
            })
            ->filter(fn (Item $i) => $i->similarity >= 85)
            ->sortByDesc('similarity')
            ->take($limit)
            ->values();
    }

    /**
     * Items whose barcode is this code, in any format (UPC-A / EAN-13 / GTIN-14).
     *
     * @return Collection<int, Item>
     */
    public function sameBarcode(?string $code, ?int $exceptId = null): Collection
    {
        $variants = $code ? Barcode::variants($code) : [];

        if (! $variants) {
            return collect();
        }

        $ids = Item::whereIn('barcode', $variants)->pluck('id')
            ->concat(ItemBarcode::whereIn('code', $variants)->pluck('item_id'))
            ->unique()
            ->reject(fn ($id) => $id === $exceptId);

        return Item::whereKey($ids)->get(['id', 'name', 'quantity', 'barcode', 'sku', 'type', 'photo_path'])
            ->each(function (Item $item) {
                $item->setAttribute('similarity', 100);
                $item->setAttribute('match', 'barcode');
            })
            ->values();
    }

    /** Remember another barcode for an item (unless it already has it, in any format, or another item does). */
    public function addBarcode(Item $item, ?string $code): void
    {
        $code = $code ? Barcode::clean($code) : null;

        if (! $code || Barcode::same($item->barcode, $code) || $code === $item->sku
            || $item->barcodes()->whereIn('code', Barcode::variants($code))->exists()) {
            return;
        }

        $variants = Barcode::variants($code);

        if (Item::whereIn('barcode', $variants)->whereKeyNot($item->id)->exists()
            || ItemBarcode::whereIn('code', $variants)->where('item_id', '!=', $item->id)->exists()) {
            return; // belongs to another item
        }

        if (! $item->barcode) {
            $item->forceFill(['barcode' => $code])->save();

            return;
        }

        ItemBarcode::firstOrCreate(['code' => $code], ['item_id' => $item->id]);
    }

    /**
     * Fold $duplicate into $keep: quantities add up; photos (up to the 5 limit), trackers,
     * rentals, sales and barcodes move over; then the duplicate is deleted.
     */
    public function merge(Item $keep, Item $duplicate): void
    {
        if ($keep->is($duplicate)) {
            throw ValidationException::withMessages(['duplicate_id' => 'Pick a different item to merge.']);
        }

        DB::transaction(function () use ($keep, $duplicate) {
            $keep->quantity += $duplicate->quantity;
            $keep->min_quantity = max((int) $keep->min_quantity, (int) $duplicate->min_quantity);

            foreach (['sku', 'brand', 'model_number', 'category_id', 'location_id', 'serial_number', 'purchase_date', 'purchase_price'] as $field) {
                if (blank($keep->{$field}) && filled($duplicate->{$field})) {
                    $keep->{$field} = $duplicate->{$field};
                }
            }

            if (filled($duplicate->notes) && trim((string) $duplicate->notes) !== trim((string) $keep->notes)) {
                $keep->notes = trim(($keep->notes ? $keep->notes."\n\n" : '').'From merged item: '.$duplicate->notes);
            }

            // The duplicate's SKU must go before $keep can take it (unique).
            $dupBarcode = $duplicate->barcode;
            $dupSku = $duplicate->sku;
            $duplicate->forceFill(['barcode' => null, 'sku' => null])->save();
            $keep->save();

            foreach (array_filter([$dupBarcode, $keep->sku === $dupSku ? null : $dupSku]) as $code) {
                $this->addBarcode($keep, $code);
            }
            ItemBarcode::where('item_id', $duplicate->id)->update(['item_id' => $keep->id]);

            // Photos: move as many as fit; delete the files of the rest.
            $free = max(0, ItemPhotos::MAX - $keep->photos()->count());
            $position = (int) $keep->photos()->max('position');
            foreach ($duplicate->photos()->get() as $photo) {
                if ($free-- > 0) {
                    $photo->forceFill(['item_id' => $keep->id, 'position' => ++$position])->save();
                }
            }
            // Don't let the cleanup delete a cover photo that now belongs to $keep.
            $duplicate->refresh();
            if ($duplicate->photo_path && ItemPhoto::where('path', $duplicate->photo_path)->exists()) {
                $duplicate->forceFill(['photo_path' => null])->save();
            }
            $this->photos->deleteAll($duplicate);

            $duplicate->trackers()->update(['item_id' => $keep->id]);
            $duplicate->rentals()->update(['item_id' => $keep->id]);
            $duplicate->sales()->update(['item_id' => $keep->id]);

            $duplicate->delete();
            $this->photos->syncCover($keep);
        });
    }
}
