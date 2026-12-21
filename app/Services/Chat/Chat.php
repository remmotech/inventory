<?php

namespace App\Services\Chat;

use App\Events\ChatMessageSent;
use App\Events\ChatMessageUpdated;
use App\Events\ChatRead;
use App\Models\Conversation;
use App\Models\Message;
use App\Models\MessageReaction;
use App\Models\User;
use App\Services\Push\Pusher;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Throwable;

/**
 * Team chat (everyone), direct chats, and secure chats (two people, end-to-end encrypted,
 * messages disappear). Messages are saved first, then pushed live through Reverb; if Reverb
 * is down the message is still saved and the apps pick it up by checking.
 */
class Chat
{
    public function __construct(private Pusher $pusher) {}

    /** The one team chat, with everyone in it. */
    public function team(): Conversation
    {
        $team = Conversation::firstOrCreate(['type' => Conversation::TEAM]);

        // New people join the team chat (reading from the latest message, not from the start).
        $missing = User::whereNotIn('id', DB::table('conversation_user')->where('conversation_id', $team->id)->select('user_id'))->pluck('id');

        if ($missing->isNotEmpty()) {
            $latest = $team->messages()->max('id');
            DB::table('conversation_user')->insertOrIgnore($missing->map(fn (int $id) => [
                'conversation_id' => $team->id,
                'user_id' => $id,
                'last_read_message_id' => $latest,
                'created_at' => now(),
                'updated_at' => now(),
            ])->all());
        }

        return $team;
    }

    /** The direct chat between two people (made the first time). */
    public function direct(User $a, User $b): Conversation
    {
        return $this->pair($a, $b, Conversation::DIRECT);
    }

    /** Your own notes: a chat with just you in it (made the first time). */
    public function notes(User $user): Conversation
    {
        return DB::transaction(function () use ($user) {
            $conversation = Conversation::firstOrCreate(['direct_key' => "notes:{$user->id}"], ['type' => Conversation::NOTES]);
            $conversation->members()->syncWithoutDetaching([$user->id]);

            return $conversation;
        });
    }

    /** The secure chat between two people: encrypted, messages disappear after 1 hour unless changed. */
    public function secure(User $a, User $b): Conversation
    {
        return $this->pair($a, $b, Conversation::SECURE);
    }

    private function pair(User $a, User $b, string $type): Conversation
    {
        abort_if($a->is($b), 422, 'Pick someone else to message.');
        $key = Conversation::directKey($a->id, $b->id);

        return DB::transaction(function () use ($a, $b, $type, $key) {
            $conversation = Conversation::firstOrCreate(
                ['direct_key' => $type === Conversation::SECURE ? "secure:{$key}" : $key],
                ['type' => $type, 'ttl_seconds' => $type === Conversation::SECURE ? Conversation::SECURE_DEFAULT : null],
            );
            $conversation->members()->syncWithoutDetaching([$a->id, $b->id]);

            return $conversation;
        });
    }

    public function isMember(User $user, Conversation $conversation): bool
    {
        if ($conversation->isTeam()) {
            $this->team(); // makes sure everyone's in

            return true;
        }

        return $conversation->members()->whereKey($user->id)->exists();
    }

    /**
     * Save and deliver a message. A retry with the same client id returns the first one.
     * Secure chats take only $cipher (encrypted on the sender's device); others only $body.
     *
     * @param  array<string, mixed>|null  $cipher
     */
    public function send(
        User $from,
        Conversation $conversation,
        ?string $body,
        ?string $clientId = null,
        ?int $replyToId = null,
        ?array $cipher = null,
    ): Message {
        if ($clientId && ($existing = Message::where('user_id', $from->id)->where('client_id', $clientId)->first())) {
            return $existing;
        }

        [$body, $cipher] = $this->content($conversation, $body, $cipher);

        if ($replyToId && ! $conversation->messages()->whereKey($replyToId)->exists()) {
            $replyToId = null; // gone (disappeared) or from another chat
        }

        $message = DB::transaction(function () use ($from, $conversation, $body, $cipher, $clientId, $replyToId) {
            $message = $conversation->messages()->create([
                'user_id' => $from->id,
                'body' => $body,
                'cipher' => $cipher,
                'client_id' => $clientId,
                'reply_to_id' => $replyToId,
                'expires_at' => $conversation->ttl_seconds ? now()->addSeconds($conversation->ttl_seconds) : null,
            ]);
            $conversation->forceFill(['last_message_at' => $message->created_at])->save();
            // Your own message counts as read.
            $conversation->members()->updateExistingPivot($from->id, ['last_read_message_id' => $message->id]);

            return $message;
        });
        $message->setRelation('user', $from);
        $message->load(['replyTo.user:id,name']);

        $members = $conversation->members()->get();
        $this->broadcast(new ChatMessageSent($message, $conversation->type, $members->pluck('id')->all()));

        // Phones: after the answer is sent, so sending stays quick.
        \Illuminate\Support\defer(fn () => $this->notify($message, $conversation, $members->reject(fn (User $u) => $u->is($from))));

        return $message;
    }

    /** @param  array<string, mixed>|null  $cipher */
    public function edit(User $user, Message $message, ?string $body, ?array $cipher = null): Message
    {
        if (! $message->canChange($user)) {
            throw ValidationException::withMessages(['message' => 'Only your own messages, within '.Message::CHANGE_MINUTES.' minutes of sending, can be edited.']);
        }

        [$body, $cipher] = $this->content($message->conversation, $body, $cipher);
        $message->forceFill(['body' => $body, 'cipher' => $cipher, 'edited_at' => now()])->save();

        return $this->updated($message);
    }

    /** Delete for everyone: your own message, within 15 minutes. */
    public function deleteForEveryone(User $user, Message $message): Message
    {
        if (! $message->canChange($user)) {
            throw ValidationException::withMessages(['message' => 'Only your own messages, within '.Message::CHANGE_MINUTES.' minutes of sending, can be deleted for everyone.']);
        }

        DB::transaction(function () use ($message) {
            $message->forceFill(['body' => '', 'cipher' => null, 'deleted_at' => now()])->save();
            $message->reactions()->delete();
        });

        return $this->updated($message);
    }

    /** Delete for me: hidden for this person only (any message, any time). */
    public function hideForMe(User $user, Message $message): void
    {
        DB::table('message_hidden')->insertOrIgnore([
            'message_id' => $message->id,
            'user_id' => $user->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /** One reaction per person per message; the same emoji again (or null) takes it off. */
    public function react(User $user, Message $message, ?string $emoji): Message
    {
        if ($message->deleted_at || $message->kind !== 'text') {
            throw ValidationException::withMessages(['emoji' => 'This message can’t get reactions.']);
        }

        $current = MessageReaction::where('message_id', $message->id)->where('user_id', $user->id)->first();

        if ($emoji === null || $current?->emoji === $emoji) {
            $current?->delete();
        } else {
            MessageReaction::updateOrCreate(['message_id' => $message->id, 'user_id' => $user->id], ['emoji' => $emoji]);
        }

        return $this->updated($message);
    }

    /** Secure chats: how long messages stay. Leaves a note in the chat. */
    public function setTimer(User $user, Conversation $conversation, int $seconds): Conversation
    {
        abort_unless($conversation->isSecure(), 422, 'Only secure chats have disappearing messages.');
        abort_unless(in_array($seconds, Conversation::SECURE_TIMERS, true), 422, 'Pick one of the times offered.');

        if ($conversation->ttl_seconds === $seconds) {
            return $conversation;
        }

        $conversation->forceFill(['ttl_seconds' => $seconds])->save();
        $note = $conversation->messages()->create([
            'user_id' => $user->id,
            'kind' => 'timer',
            'body' => "{$user->name} set messages to disappear after ".self::duration($seconds).'.',
        ]);
        $note->setRelation('user', $user);
        $conversation->forceFill(['last_message_at' => $note->created_at])->save();
        $this->broadcast(new ChatMessageSent($note, $conversation->type, $conversation->members()->pluck('users.id')->all()));

        return $conversation;
    }

    public static function duration(int $seconds): string
    {
        return match (true) {
            $seconds >= 3600 => ($seconds / 3600).' hour'.($seconds === 3600 ? '' : 's'),
            $seconds >= 60 => ($seconds / 60).' minute'.($seconds === 60 ? '' : 's'),
            default => "{$seconds} seconds",
        };
    }

    /** Remove messages whose time is up (runs every minute). */
    public function expire(): int
    {
        return Message::whereNotNull('expires_at')->where('expires_at', '<=', now())->delete();
    }

    /** Read up to the newest message (or $upTo); while $viewing, no push for this chat. */
    public function markRead(User $user, Conversation $conversation, ?int $upTo = null, bool $viewing = false): int
    {
        $pivot = DB::table('conversation_user')->where('conversation_id', $conversation->id)->where('user_id', $user->id);
        $current = (int) $pivot->value('last_read_message_id');
        $newest = (int) ($upTo ? min($upTo, (int) $conversation->messages()->max('id')) : $conversation->messages()->max('id'));
        $read = max($current, $newest);

        $pivot->update([
            'last_read_message_id' => $read ?: null,
            'viewing_until' => $viewing ? now()->addSeconds(45) : null,
            'updated_at' => now(),
        ]);

        if ($read > $current) {
            $this->broadcast(new ChatRead($conversation->id, $user->id, $read, $conversation->members()->pluck('users.id')->all()));
        }

        return $read;
    }

    /** Unread messages from others, across all chats (not disappeared or hidden). */
    public function unreadCount(User $user): int
    {
        $this->team();

        return (int) DB::table('messages')
            ->join('conversation_user', 'conversation_user.conversation_id', '=', 'messages.conversation_id')
            ->where('conversation_user.user_id', $user->id)
            ->where(fn ($q) => $q->whereNull('messages.user_id')->orWhere('messages.user_id', '!=', $user->id))
            ->where('messages.kind', 'text')
            ->whereNull('messages.deleted_at')
            ->where(fn ($q) => $q->whereNull('messages.expires_at')->orWhere('messages.expires_at', '>', now()))
            ->whereRaw('messages.id > COALESCE(conversation_user.last_read_message_id, 0)')
            ->count();
    }

    /**
     * What a message holds: text for normal chats, only the encrypted form for secure chats.
     *
     * @param  array<string, mixed>|null  $cipher
     * @return array{0: string, 1: array<string, mixed>|null}
     */
    private function content(Conversation $conversation, ?string $body, ?array $cipher): array
    {
        if ($conversation->isSecure()) {
            if (! $cipher || ! isset($cipher['ct'], $cipher['iv'], $cipher['keys'], $cipher['from']) || ! is_array($cipher['keys'])) {
                throw ValidationException::withMessages(['cipher' => 'Secure chat messages must be encrypted on the device.']);
            }

            if (strlen(json_encode($cipher)) > 64_000) {
                throw ValidationException::withMessages(['cipher' => 'That message is too long.']);
            }

            return ['', $cipher];
        }

        $body = trim((string) $body);

        if ($body === '') {
            throw ValidationException::withMessages(['body' => 'Type a message.']);
        }

        return [Str::limit($body, 4000, ''), null];
    }

    private function updated(Message $message): Message
    {
        $message->load(['user:id,name', 'reactions', 'replyTo.user:id,name']);
        $this->broadcast(new ChatMessageUpdated($message, $message->conversation->members()->pluck('users.id')->all()));

        return $message;
    }

    /**
     * Push to phones: direct and secure messages for people who kept "Direct messages" on,
     * team chat for people who turned "Team chat" on — and not while they have that chat open.
     * Secure chats never put the text in a notification.
     *
     * @param  \Illuminate\Support\Collection<int, User>  $to
     */
    private function notify(Message $message, Conversation $conversation, $to): void
    {
        if (! $this->pusher->configured()) {
            return;
        }

        $kind = $conversation->isTeam() ? 'chat_team' : 'chat_direct';
        $sender = $message->user?->name ?? 'Someone';

        $people = $to->filter(fn (User $u) => in_array($kind, $u->pushAlertKinds(), true)
            && ! ($u->pivot?->viewing_until && \Illuminate\Support\Carbon::parse($u->pivot->viewing_until)->isFuture()));

        if ($people->isEmpty()) {
            return;
        }

        [$title, $body] = match (true) {
            $conversation->isSecure() => ["🔒 Secure message from {$sender}", 'Open the app to read it.'],
            $conversation->isTeam() => ["{$sender} · Team chat", Str::limit($message->body, 140)],
            default => [$sender, Str::limit($message->body, 140)],
        };

        try {
            $this->pusher->send($people, $title, $body, "/chat/{$conversation->id}");
        } catch (Throwable $e) {
            report($e);
        }
    }

    /** Live delivery is a bonus: never let a Reverb hiccup lose a message. */
    private function broadcast(object $event): void
    {
        try {
            broadcast($event);
        } catch (Throwable $e) {
            report($e);
        }
    }
}
