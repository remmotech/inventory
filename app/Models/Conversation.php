<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A chat: the team chat (everyone) or a direct chat between two people. */
class Conversation extends Model
{
    public const TEAM = 'team';

    public const DIRECT = 'direct';

    /** Just you: notes to yourself. */
    public const NOTES = 'notes';

    /** Two people, end-to-end encrypted, messages disappear (see SECURE_TIMERS). */
    public const SECURE = 'secure';

    /** A named chat with some of the team (made by someone; members can be added). */
    public const GROUP = 'group';

    /** How long secure chat messages can stay (seconds): 1, 5, 15, 30 minutes, 1 hour. */
    public const SECURE_TIMERS = [60, 300, 900, 1800, 3600];

    public const SECURE_DEFAULT = 3600;

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['last_message_at' => 'datetime'];
    }

    /** @return BelongsToMany<User, $this> */
    public function members(): BelongsToMany
    {
        return $this->belongsToMany(User::class)
            ->withPivot(['last_read_message_id', 'viewing_until'])
            ->withTimestamps();
    }

    /** @return HasMany<Message, $this> */
    public function messages(): HasMany
    {
        return $this->hasMany(Message::class);
    }

    public function isTeam(): bool
    {
        return $this->type === self::TEAM;
    }

    public function isNotes(): bool
    {
        return $this->type === self::NOTES;
    }

    public function isGroup(): bool
    {
        return $this->type === self::GROUP;
    }

    /** More than two people: the team chat or a group (names on messages, no calls). */
    public function isMulti(): bool
    {
        return $this->isTeam() || $this->isGroup();
    }

    public function isSecure(): bool
    {
        return $this->type === self::SECURE;
    }

    public static function directKey(int $a, int $b): string
    {
        return min($a, $b).':'.max($a, $b);
    }
}
