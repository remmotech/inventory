<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\MassPrunable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Auth;

/**
 * One line of the activity log: who did what to which record, and what changed.
 * Recorded automatically for people's own changes (see Concerns\RecordsActivity), plus a few
 * named actions (archived, merged, stock added…). Kept for a year.
 *
 * The "changes" column is read with getAttribute(): inside a model, $this->changes is
 * Eloquent's own (unrelated) property.
 *
 * @property array<string, array{0: mixed, 1: mixed}>|null $changes
 */
class Activity extends Model
{
    use MassPrunable;

    public const UPDATED_AT = null;

    protected $guarded = ['id'];

    /** Subject type => label for the filter. */
    public const TYPES = [
        'item' => 'Items',
        'sale' => 'Sales',
        'rental' => 'Rentals',
        'reservation' => 'Reservations',
        'tracker' => 'Trackers',
        'customer' => 'Customers',
        'category' => 'Categories',
        'location' => 'Locations',
        'user' => 'People',
    ];

    /** Muted while a bigger action records one summary line itself (e.g. merging items). */
    private static int $muted = 0;

    protected function casts(): array
    {
        return ['changes' => 'array', 'created_at' => 'datetime'];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function prunable(): Builder
    {
        return static::where('created_at', '<', now()->subYear());
    }

    /** Run $callback without recording each small change it makes. */
    public static function quietly(callable $callback): mixed
    {
        self::$muted++;

        try {
            return $callback();
        } finally {
            self::$muted--;
        }
    }

    public static function muted(): bool
    {
        return self::$muted > 0;
    }

    /**
     * Record something a signed-in person did. Background jobs (syncs, daily checks) aren't
     * recorded: the log is about people's actions.
     *
     * @param  array<string, array{0: mixed, 1: mixed}>|null  $changes
     */
    public static function record(string $action, Model $subject, ?array $changes = null, ?string $note = null): ?self
    {
        $user = Auth::user();

        if (! $user instanceof User || self::muted()) {
            return null;
        }

        return static::create([
            'user_id' => $user->id,
            'user_name' => $user->name,
            'action' => $action,
            'subject_type' => self::typeOf($subject),
            'subject_id' => $subject->getKey(),
            'subject_label' => method_exists($subject, 'activityLabel') ? $subject->activityLabel() : null,
            'changes' => $changes ?: null,
            'note' => $note !== null ? mb_substr($note, 0, 500) : null,
        ]);
    }

    public static function typeOf(Model $model): string
    {
        return strtolower(class_basename($model));
    }

    /** The page this line links to, if the record still exists. */
    public function url(): ?string
    {
        if ($this->action === 'deleted' || $this->subject_id === null) {
            return null;
        }

        return match ($this->subject_type) {
            'item' => "/items/{$this->subject_id}",
            'rental' => "/rentals/{$this->subject_id}/edit",
            'reservation' => "/reservations/{$this->subject_id}/edit",
            'tracker' => "/trackers/{$this->subject_id}",
            'customer' => "/customers/{$this->subject_id}",
            'sale' => '/sales',
            'category' => '/categories',
            'location' => '/locations',
            'user' => '/admin/users',
            default => null,
        };
    }

    /** @return array<string, mixed> */
    public function present(): array
    {
        return [
            'id' => $this->id,
            'at' => $this->created_at?->toIso8601String(),
            'user' => $this->user?->name ?? $this->user_name ?? 'Someone',
            'action' => $this->action,
            'type' => $this->subject_type,
            'label' => $this->subject_label,
            'changes' => collect($this->getAttribute('changes') ?? [])->map(fn (array $c, string $field) => [
                'field' => self::fieldLabel($field),
                'from' => $c[0],
                'to' => $c[1],
            ])->values(),
            'note' => $this->note,
            'url' => $this->url(),
        ];
    }

    public static function fieldLabel(string $field): string
    {
        return match ($field) {
            'category_id' => 'Category',
            'location_id' => 'Location',
            'customer_id' => 'Customer',
            'item_id' => 'Item',
            'parent_id' => 'Inside',
            'min_quantity' => 'Low-stock level',
            'sku' => 'SKU',
            'is_admin' => 'Admin',
            'is_active' => 'Active',
            'bought_tax_exempt' => 'Bought tax-exempt',
            'battery_opened_at' => 'Battery put in',
            'battery_life_days' => 'Battery life (days)',
            'warn_days_before' => 'Warn days before',
            'due_at' => 'Due back',
            'rented_at' => 'Rented out',
            'returned_at' => 'Returned',
            default => ucfirst(str_replace('_', ' ', $field)),
        };
    }
}
