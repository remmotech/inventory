<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A voice or video call between two people. The call itself goes phone to phone (WebRTC). */
class Call extends Model
{
    public const RINGING = 'ringing';

    public const ACTIVE = 'active';

    /** How long it rings before it counts as missed. */
    public const RING_SECONDS = 20;

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'offer' => 'array',
            'answer' => 'array',
            'caller_ice' => 'array',
            'answered_at' => 'datetime',
            'ended_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<Conversation, $this> */
    public function conversation(): BelongsTo
    {
        return $this->belongsTo(Conversation::class);
    }

    /** @return BelongsTo<User, $this> */
    public function caller(): BelongsTo
    {
        return $this->belongsTo(User::class, 'caller_id');
    }

    /** @return BelongsTo<User, $this> */
    public function callee(): BelongsTo
    {
        return $this->belongsTo(User::class, 'callee_id');
    }

    public function isOpen(): bool
    {
        return in_array($this->status, [self::RINGING, self::ACTIVE], true);
    }

    public function involves(User $user): bool
    {
        return $user->id === $this->caller_id || $user->id === $this->callee_id;
    }

    public function otherThan(User $user): int
    {
        return $user->id === $this->caller_id ? $this->callee_id : $this->caller_id;
    }

    public function seconds(): int
    {
        return $this->answered_at && $this->ended_at ? max(0, (int) $this->answered_at->diffInSeconds($this->ended_at)) : 0;
    }

    /** @return array<string, mixed> */
    public function present(?User $for = null): array
    {
        $data = [
            'id' => $this->id,
            'conversation_id' => $this->conversation_id,
            'caller' => ['id' => $this->caller_id, 'name' => $this->caller?->name ?? 'Someone'],
            'callee' => ['id' => $this->callee_id, 'name' => $this->callee?->name ?? 'Someone'],
            'media' => $this->media,
            'status' => $this->status,
            'caller_device' => $this->caller_device,
            'answered_device' => $this->answered_device,
            'answered_at' => $this->answered_at?->toIso8601String(),
            'ended_at' => $this->ended_at?->toIso8601String(),
            'at' => $this->created_at?->toIso8601String(),
        ];

        // Only the person being called gets what they need to answer, and only the caller
        // gets the answer (both encrypted on the devices; fetched, as they're too big to send live).
        if ($for && $for->id === $this->callee_id && $this->status === self::RINGING) {
            $data['offer'] = $this->offer;
            $data['caller_ice'] = $this->caller_ice ?? [];
        }

        if ($for && $for->id === $this->caller_id && $this->status === self::ACTIVE) {
            $data['answer'] = $this->answer;
        }

        return $data;
    }
}
