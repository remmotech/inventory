<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * A chat message. The text is stored encrypted (at rest, with the app's key). In secure chats
 * there's no readable text at all: only "cipher", encrypted on the sender's device for each of
 * the members' devices, which the server can't read.
 */
class Message extends Model
{
    /** Your own message can be edited or deleted for everyone this long after sending. */
    public const CHANGE_MINUTES = 15;

    public const REACTIONS = ['👍', '❤️', '😂', '😮', '✅'];

    protected $guarded = ['id'];

    /**
     * A new message is a normal one unless it says otherwise. (The database fills this in too,
     * but only when read back: without it, the copy sent live had no kind and the apps showed
     * a blank note until a refresh.)
     */
    protected $attributes = ['kind' => 'text'];

    protected function casts(): array
    {
        return [
            'body' => 'encrypted',
            'cipher' => 'array',
            'meta' => 'array',
            'pinned_at' => 'datetime',
            'edited_at' => 'datetime',
            'deleted_at' => 'datetime',
            'expires_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<Conversation, $this> */
    public function conversation(): BelongsTo
    {
        return $this->belongsTo(Conversation::class);
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<Message, $this> */
    public function replyTo(): BelongsTo
    {
        return $this->belongsTo(Message::class, 'reply_to_id');
    }

    /** @return HasMany<MessageReaction, $this> */
    public function reactions(): HasMany
    {
        return $this->hasMany(MessageReaction::class);
    }

    /** Not disappeared, and not deleted "for me" by this person. */
    public function scopeVisibleTo(Builder $query, User $user): void
    {
        $query->where(fn (Builder $q) => $q->whereNull('messages.expires_at')->orWhere('messages.expires_at', '>', now()))
            ->whereNotExists(fn ($q) => $q->selectRaw('1')->from('message_hidden')
                ->whereColumn('message_hidden.message_id', 'messages.id')
                ->where('message_hidden.user_id', $user->id))
            // Joined later: from then on, unless a member shared the history.
            ->whereNotExists(fn ($q) => $q->selectRaw('1')->from('conversation_user')
                ->whereColumn('conversation_user.conversation_id', 'messages.conversation_id')
                ->where('conversation_user.user_id', $user->id)
                ->whereColumn('conversation_user.history_from_id', '>', 'messages.id'))
            // Deleted the chat (for me): nothing up to then.
            ->whereNotExists(fn ($q) => $q->selectRaw('1')->from('conversation_user')
                ->whereColumn('conversation_user.conversation_id', 'messages.conversation_id')
                ->where('conversation_user.user_id', $user->id)
                ->whereColumn('conversation_user.cleared_until', '>=', 'messages.id'));
    }

    /** Voice notes and files: an encrypted file kept on the server (meta.file). */
    public const ATTACHMENT_KINDS = ['voice', 'file'];

    /** Messages people send (count as unread, can get reactions, can be deleted for everyone). */
    public const SENT_KINDS = ['text', 'voice', 'file', 'location', 'contact', 'game', 'task'];

    /** Where an attachment's encrypted file is kept (private disk). */
    public function attachmentPath(): ?string
    {
        $file = $this->meta['file'] ?? null;

        return is_string($file) && preg_match('/^[0-9a-f-]{36}$/', $file) ? "chat-files/{$file}" : null;
    }

    /** Remove the encrypted file (deleted for everyone, or disappeared). */
    public function forgetAttachment(): void
    {
        if ($path = $this->attachmentPath()) {
            \Illuminate\Support\Facades\Storage::disk('local')->delete($path);
        }
    }

    /** Edit (text only) or delete for everyone (text, voice notes, files): own, within 15 minutes. */
    public function canChange(User $user): bool
    {
        return $this->user_id === $user->id
            && in_array($this->kind, self::SENT_KINDS, true)
            && $this->deleted_at === null
            && $this->created_at?->gt(now()->subMinutes(self::CHANGE_MINUTES));
    }

    /** @return array<string, mixed> */
    public function present(): array
    {
        $deleted = $this->deleted_at !== null;
        $reply = $this->relationLoaded('replyTo') ? $this->replyTo : null;

        return [
            'id' => $this->id,
            'conversation_id' => $this->conversation_id,
            'user_id' => $this->user_id,
            'user_name' => $this->user?->name ?? ($this->kind === 'text' ? 'Former member' : ''),
            'kind' => $this->kind,
            // Call notes: which call, voice/video, how it went, how long. Games: the board
            // ("Who's most likely to…": totals only, never who voted for whom).
            'meta' => $this->kind === 'game' && ($this->meta['game'] ?? null) === 'likely'
                ? \App\Services\Chat\Likely::present($this->meta)
                : $this->meta,
            'body' => $deleted || $this->cipher ? '' : (string) $this->body,
            'cipher' => $deleted ? null : $this->cipher,
            'client_id' => $this->client_id,
            'pinned' => $this->pinned_at !== null,
            'reply_to_id' => $this->reply_to_id,
            // For a reply whose original isn't on screen (secure chats: the device reads it).
            'reply_to' => $reply ? [
                'id' => $reply->id,
                'user_name' => $reply->user?->name ?? 'Former member',
                'body' => $reply->deleted_at || $reply->cipher ? null : Str::limit((string) $reply->body, 120),
                'deleted' => $reply->deleted_at !== null,
            ] : null,
            'edited' => $this->edited_at !== null,
            'deleted' => $deleted,
            'expires_at' => $this->expires_at?->toIso8601String(),
            'reactions' => $this->relationLoaded('reactions')
                ? $this->reactions->groupBy('emoji')->map(fn ($r, $emoji) => [
                    'emoji' => $emoji,
                    'users' => $r->pluck('user_id')->values(),
                ])->values()
                : [],
            'at' => $this->created_at?->toIso8601String(),
        ];
    }
}
