<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Location extends Model
{
    use RecordsActivity;

    protected $fillable = ['name', 'parent_id', 'description'];

    /** @return BelongsTo<Location, $this> */
    public function parent(): BelongsTo
    {
        return $this->belongsTo(Location::class, 'parent_id');
    }

    /** @return HasMany<Location, $this> */
    public function children(): HasMany
    {
        return $this->hasMany(Location::class, 'parent_id');
    }

    /** @return HasMany<Item, $this> */
    public function items(): HasMany
    {
        return $this->hasMany(Item::class);
    }

    /**
     * Full path like "Warehouse › Shelf A › Box 3".
     */
    public function path(): string
    {
        $names = [$this->name];
        $node = $this->parent;
        $guard = 0;

        while ($node && $guard++ < 20) {
            array_unshift($names, $node->name);
            $node = $node->parent;
        }

        return implode(' › ', $names);
    }

    /**
     * All locations as [id, path] pairs, sorted by path — for dropdowns.
     *
     * @return array<int, array{id: int, name: string}>
     */
    public static function options(): array
    {
        $all = self::query()->get(['id', 'name', 'parent_id'])->keyBy('id');

        $pathOf = function (Location $loc) use ($all): string {
            $names = [$loc->name];
            $parentId = $loc->parent_id;
            $guard = 0;
            while ($parentId && isset($all[$parentId]) && $guard++ < 20) {
                array_unshift($names, $all[$parentId]->name);
                $parentId = $all[$parentId]->parent_id;
            }

            return implode(' › ', $names);
        };

        return $all->map(fn (Location $l) => ['id' => $l->id, 'name' => $pathOf($l)])
            ->sortBy('name', SORT_NATURAL | SORT_FLAG_CASE)
            ->values()
            ->all();
    }
}
