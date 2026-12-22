<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * One "Who's most likely to…" question. The text is the part after "Who's most likely to"
 * ("forget their lunch in the fridge?"). Ids are what games remember as already asked.
 */
class LikelyQuestion extends Model
{
    protected $fillable = ['likely_topic_id', 'text', 'active'];

    protected function casts(): array
    {
        return ['active' => 'boolean'];
    }

    /** @return BelongsTo<LikelyTopic, $this> */
    public function topic(): BelongsTo
    {
        return $this->belongsTo(LikelyTopic::class, 'likely_topic_id');
    }

    /** @param  Builder<self>  $query */
    public function scopeActive(Builder $query): void
    {
        $query->where('active', true);
    }

    /**
     * Tidy what an admin typed or uploaded: drop a leading "Who's most likely to", start
     * lowercase, end with "?". Null when nothing is left.
     */
    public static function clean(string $text): ?string
    {
        $text = trim(preg_replace('/\s+/u', ' ', $text) ?? '');
        $text = preg_replace("/^who(?:'|’)?s?\s+(?:is\s+)?(?:the\s+)?most\s+likely\s+to\s*/iu", '', $text) ?? $text;
        $text = trim($text, " \t\"'…");
        $text = rtrim($text, ' ?.!').'?';

        if ($text === '?') {
            return null;
        }

        // "Forget the keys" → "forget the keys" (but leave "I…", "AI…" and the like alone).
        if (preg_match('/^\p{Lu}\p{Ll}/u', $text)) {
            $text = Str::lcfirst($text);
        }

        return Str::limit($text, 200, '');
    }
}
