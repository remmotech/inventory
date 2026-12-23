<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A client. Either synced from Autotask (source = autotask, autotask_id = company id)
 * or added in this app (source = manual). Autotask ones are read-only here except notes.
 */
class Customer extends Model
{
    use RecordsActivity;

    /** Autotask bookkeeping isn't worth a line in the activity log. */
    protected array $activityIgnore = ['autotask_synced_at', 'autotask_default_contract_id'];

    public const SOURCE_MANUAL = 'manual';

    public const SOURCE_AUTOTASK = 'autotask';

    protected $fillable = ['name', 'email', 'phone', 'address', 'notes', 'is_active'];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'autotask_id' => 'integer',
            'autotask_default_contract_id' => 'integer',
            'autotask_synced_at' => 'datetime',
            'portal_seen_at' => 'datetime',
        ];
    }

    public function isAutotask(): bool
    {
        return $this->source === self::SOURCE_AUTOTASK && $this->autotask_id !== null;
    }

    /** @param  Builder<Customer>  $query */
    public function scopeSearch(Builder $query, ?string $term): void
    {
        $term = trim((string) $term);

        if ($term !== '') {
            $query->where(fn (Builder $q) => $q
                ->where('name', 'like', "%{$term}%")
                ->orWhere('phone', 'like', "%{$term}%")
                ->orWhere('email', 'like', "%{$term}%"));
        }
    }

    /** @return HasMany<Rental, $this> */
    public function rentals(): HasMany
    {
        return $this->hasMany(Rental::class);
    }

    /** @return HasMany<Sale, $this> */
    public function sales(): HasMany
    {
        return $this->hasMany(Sale::class);
    }

    /** @return HasMany<Charge, $this> */
    public function charges(): HasMany
    {
        return $this->hasMany(Charge::class);
    }

    /**
     * Small list for pickers in the Sell / Rent forms.
     *
     * @return array<int, array{id: int, name: string, source: string, phone: ?string, email: ?string}>
     */
    /** The customer link's secrets never go to pages as data. */
    protected $hidden = ['portal_token', 'portal_token_hash'];

    public static function pickerOptions(): array
    {
        return self::query()
            ->where('is_active', true)
            ->orderBy('name')
            ->get(['id', 'name', 'source', 'phone', 'email'])
            ->map(fn (Customer $c) => $c->only(['id', 'name', 'source', 'phone', 'email']))
            ->all();
    }
}
