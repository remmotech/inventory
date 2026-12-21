<?php

namespace App\Models\Concerns;

use App\Models\Activity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * Adds this model to the activity log: created / changed (field by field) / deleted, when a
 * signed-in person did it. Sensitive fields (passwords, tokens, secrets) are never recorded.
 *
 * A model can list fields to leave out ($activityIgnore) or the only fields worth recording
 * ($activityOnly).
 */
trait RecordsActivity
{
    public static function bootRecordsActivity(): void
    {
        static::created(fn (Model $m) => Activity::record('created', $m));

        static::updated(function (Model $m) {
            $changes = $m->activityChanges();

            if ($changes === []) {
                return;
            }

            // Archiving is a change of one date: say it in words.
            if (array_keys($changes) === ['archived_at']) {
                Activity::record($changes['archived_at'][1] ? 'archived' : 'restored', $m);

                return;
            }

            Activity::record('updated', $m, $changes);
        });

        static::deleted(fn (Model $m) => Activity::record('deleted', $m));
    }

    public function activityLabel(): string
    {
        foreach (['name', 'label'] as $field) {
            if (filled($this->getAttribute($field))) {
                return (string) $this->getAttribute($field);
            }
        }

        return Str::headline(class_basename($this)).' #'.$this->getKey();
    }

    /**
     * What changed in the last save, as readable before/after values.
     *
     * @return array<string, array{0: mixed, 1: mixed}>
     */
    public function activityChanges(): array
    {
        $only = property_exists($this, 'activityOnly') ? $this->activityOnly : null;
        $ignore = array_merge(
            ['created_at', 'updated_at', 'remember_token', 'low_stock_alerted_at'],
            property_exists($this, 'activityIgnore') ? $this->activityIgnore : [],
        );
        $changes = [];

        foreach ($this->getChanges() as $field => $after) {
            if (in_array($field, $ignore, true)
                || ($only !== null && ! in_array($field, $only, true))
                || preg_match('/password|token|secret|two_factor|recovery/i', $field)) {
                continue;
            }

            $before = $this->getOriginal($field);
            $from = $this->activityValue($field, $before);
            $to = $this->activityValue($field, $after);

            if ($from !== $to) {
                $changes[$field] = [$from, $to];
            }
        }

        return $changes;
    }

    /** A value as people read it: names instead of ids, Yes/No, short dates. */
    protected function activityValue(string $field, mixed $value): mixed
    {
        if ($value === null || $value === '') {
            return null;
        }

        // category_id → the category's name, etc.
        if (str_ends_with($field, '_id')) {
            $relation = Str::camel(substr($field, 0, -3));

            if (method_exists($this, $relation) && ($rel = $this->{$relation}()) instanceof BelongsTo) {
                $related = $rel->getRelated()->newQuery()->find($value);

                return $related && method_exists($related, 'activityLabel')
                    ? $related->activityLabel()
                    : ($related?->getAttribute('name') ?? "#{$value}");
            }
        }

        if ($this->hasCast($field, ['bool', 'boolean'])) {
            return (bool) $value ? 'Yes' : 'No';
        }

        if ($value instanceof \DateTimeInterface) {
            return $value->format('Y-m-d H:i');
        }

        if (is_array($value)) {
            return json_encode($value);
        }

        if (is_string($value) && mb_strlen($value) > 200) {
            return mb_substr($value, 0, 200).'…';
        }

        return is_scalar($value) ? $value : (string) $value;
    }
}
