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
                // Messages are end-to-end encrypted: newcomers see them from here on, until a
                // member shares the history with them (like WhatsApp).
                'history_from_id' => $latest ? $latest + 1 : null,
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

    /** A new group chat: its name, who made it, and the people in it. Leaves a note. */
    public function group(User $by, string $title, array $userIds): Conversation
    {
        $ids = collect($userIds)->map(fn ($id) => (int) $id)->push($by->id)->unique()->values();
        abort_if($ids->count() < 2, 422, 'Pick at least one other person.');

        return DB::transaction(function () use ($by, $title, $ids) {
            $group = Conversation::create(['type' => Conversation::GROUP, 'title' => $title, 'created_by' => $by->id]);
            $group->members()->attach($ids->all());
            $this->note($group, $by, 'history', "{$by->name} made the group “{$title}”.");

            return $group;
        });
    }

    /** Add people to a group: they see messages from now on (a member can share the history). */
    public function addToGroup(User $by, Conversation $group, array $userIds): void
    {
        abort_unless($group->isGroup() && $this->isMember($by, $group), 403);
        $have = $group->members()->pluck('users.id');
        $new = User::whereIn('id', $userIds)->whereNotIn('id', $have)->get();

        if ($new->isEmpty()) {
            return;
        }

        $latest = $group->messages()->max('id');
        DB::table('conversation_user')->insertOrIgnore($new->map(fn (User $u) => [
            'conversation_id' => $group->id,
            'user_id' => $u->id,
            'last_read_message_id' => $latest,
            'history_from_id' => $latest ? $latest + 1 : null,
            'created_at' => now(),
            'updated_at' => now(),
        ])->all());
        $this->note($group, $by, 'history', "{$by->name} added ".$new->pluck('name')->join(', ', ' and ').'.');
    }

    /** Leave a group (the last one out leaves it empty, and it's deleted). */
    public function leaveGroup(User $me, Conversation $group): void
    {
        abort_unless($group->isGroup() && $this->isMember($me, $group), 403);
        $group->members()->detach($me->id);

        if ($group->members()->count() === 0) {
            $group->delete();

            return;
        }

        $this->note($group, $me, 'history', "{$me->name} left the group.");
    }

    public function renameGroup(User $by, Conversation $group, string $title): void
    {
        abort_unless($group->isGroup() && $this->isMember($by, $group), 403);
        $group->forceFill(['title' => $title])->save();
        $this->note($group, $by, 'history', "{$by->name} renamed the group to “{$title}”.");
    }

    /** Pin or unpin a message for everyone in the chat (at most 3 pinned: the oldest drops off). */
    public function pin(User $me, Conversation $conversation, Message $message, bool $on): Message
    {
        abort_unless($message->conversation_id === $conversation->id && $this->isMember($me, $conversation), 403);
        abort_if($message->deleted_at !== null, 422, 'That message was deleted.');

        if ($on) {
            $pinned = $conversation->messages()->whereNotNull('pinned_at')->where('id', '!=', $message->id)->orderBy('pinned_at')->get();

            foreach ($pinned->take(max(0, $pinned->count() - 2)) as $old) {
                $old->forceFill(['pinned_at' => null, 'pinned_by' => null])->save();
                $this->broadcast(new ChatMessageUpdated($old->loadMissing('user'), $conversation->members()->pluck('users.id')->all()));
            }
        }

        $message->forceFill(['pinned_at' => $on ? now() : null, 'pinned_by' => $on ? $me->id : null])->save();
        $this->broadcast(new ChatMessageUpdated($message->loadMissing('user'), $conversation->members()->pluck('users.id')->all()));

        return $message;
    }

    /** A grey note in the chat ("X made the group"), delivered live. */
    private function note(Conversation $conversation, User $by, string $kind, string $body): void
    {
        $note = $conversation->messages()->create(['user_id' => $by->id, 'kind' => $kind, 'body' => $body]);
        $note->setRelation('user', $by);
        $conversation->forceFill(['last_message_at' => $note->created_at])->save();
        $this->broadcast(new ChatMessageSent($note, $conversation->type, $conversation->members()->pluck('users.id')->all()));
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
        string $kind = 'text',
        ?array $meta = null,
    ): Message {
        if ($clientId && ($existing = Message::where('user_id', $from->id)->where('client_id', $clientId)->first())) {
            return $existing;
        }

        [$body, $cipher] = $this->content($conversation, $body, $cipher);

        if ($replyToId && ! $conversation->messages()->whereKey($replyToId)->exists()) {
            $replyToId = null; // gone (disappeared) or from another chat
        }

        $message = DB::transaction(function () use ($from, $conversation, $body, $cipher, $clientId, $replyToId, $kind, $meta) {
            $message = $conversation->messages()->create([
                'user_id' => $from->id,
                'kind' => $kind,
                'meta' => $meta,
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
        if (! $message->canChange($user) || $message->kind !== 'text') {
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
            $message->forgetAttachment();
            $message->forceFill(['body' => '', 'cipher' => null, 'meta' => null, 'deleted_at' => now()])->save();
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
        // Text, voice notes, photos, videos and files (not call or system notes).
        if ($message->deleted_at || ! in_array($message->kind, Message::SENT_KINDS, true)) {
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
        // Voice notes and files take their encrypted file with them.
        Message::whereNotNull('expires_at')->where('expires_at', '<=', now())->whereIn('kind', Message::ATTACHMENT_KINDS)
            ->each(fn (Message $m) => $m->forgetAttachment());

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
            ->whereIn('messages.kind', ['missed_call', ...Message::SENT_KINDS])
            ->whereNull('messages.deleted_at')
            ->where(fn ($q) => $q->whereNull('messages.expires_at')->orWhere('messages.expires_at', '>', now()))
            ->whereRaw('messages.id > COALESCE(conversation_user.last_read_message_id, 0)')
            ->whereRaw('messages.id >= COALESCE(conversation_user.history_from_id, 0)')
            ->whereRaw('messages.id > COALESCE(conversation_user.cleared_until, 0)')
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
        // Games: no text at all (the board is in meta, kept and checked by the server).
        if ($cipher === ['game' => true]) {
            return ['', null];
        }

        // Every chat is end-to-end encrypted: the server only ever gets the encrypted form.
        if (! $cipher || ! isset($cipher['ct'], $cipher['iv'], $cipher['keys'], $cipher['from']) || ! is_array($cipher['keys'])) {
            throw ValidationException::withMessages(['cipher' => 'Messages must be encrypted on the device.']);
        }

        foreach ($cipher['keys'] as $device => $entry) {
            if (! is_string($device) || ! is_array($entry) || ! isset($entry['iv'], $entry['k'])) {
                throw ValidationException::withMessages(['cipher' => 'That encrypted message isn’t complete.']);
            }
        }

        if (strlen(json_encode($cipher)) > 64_000) {
            throw ValidationException::withMessages(['cipher' => 'That message is too long.']);
        }

        return ['', $cipher];
    }

    /**
     * A member lets someone who joined later see the earlier messages: their devices get the
     * keys the next time a member's device is online (see rewrapWork).
     */
    public function shareHistory(User $by, Conversation $conversation, User $with): void
    {
        $row = DB::table('conversation_user')->where('conversation_id', $conversation->id)->where('user_id', $with->id);
        abort_unless($row->exists(), 404);

        // Only someone who has the whole history can share it, and never with themselves.
        $mine = DB::table('conversation_user')->where('conversation_id', $conversation->id)->where('user_id', $by->id)->first();
        abort_if(! $mine || $mine->history_from_id !== null || $by->is($with), 403);

        if ($row->value('history_from_id') === null) {
            return;
        }

        $row->update(['history_from_id' => null, 'updated_at' => now()]);
        $note = $conversation->messages()->create([
            'user_id' => $by->id,
            'kind' => 'history',
            'body' => "{$by->name} shared the chat history with {$with->name}.",
        ]);
        $note->setRelation('user', $by);
        $this->broadcast(new ChatMessageSent($note, $conversation->type, $conversation->members()->pluck('users.id')->all()));
    }

    /**
     * Messages this device can read whose keys are missing for another device that should
     * read them (a new phone, someone given the history). This device re-locks them; the
     * server only passes on what it can't read.
     *
     * @return list<array<string, mixed>>
     */
    /**
     * Delete a chat for me: everything so far is gone for me only (others keep theirs). A
     * direct or secure chat leaves my list until someone writes again.
     */
    public function clearFor(User $me, Conversation $conversation): void
    {
        abort_unless($this->isMember($me, $conversation), 403);
        $last = (int) $conversation->messages()->max('id');

        $conversation->members()->updateExistingPivot($me->id, [
            'cleared_until' => $last,
            'last_read_message_id' => $last ?: null,
        ]);
    }

    /** Start a game in a chat (not in My notes). In a team chat, the first to play joins. */
    /** @param  list<string>  $topics  ("Who's most likely to…": empty = every topic) */
    public function startGame(User $me, Conversation $conversation, string $game, array $topics = []): Message
    {
        abort_unless($this->isMember($me, $conversation), 403);
        abort_if($conversation->isNotes(), 422, 'Games need someone to play with.');

        if ($game === 'likely') {
            return $this->send($me, $conversation, null, null, null, ['game' => true], 'game', Likely::start($conversation, $me, $topics));
        }

        $other = $conversation->isMulti() ? null : $conversation->members()->where('users.id', '!=', $me->id)->value('users.id');

        return $this->send($me, $conversation, null, null, null, ['game' => true], 'game', Games::start($game, $me->id, $other));
    }

    /** "Who's most likely to…": vote, reveal, next question, end. */
    public function likely(User $me, Conversation $conversation, Message $message, string $action, ?int $choice): Message
    {
        abort_unless($this->isMember($me, $conversation) && $message->conversation_id === $conversation->id, 403);
        abort_unless($message->kind === 'game' && ($message->meta['game'] ?? null) === 'likely' && $message->deleted_at === null, 404);

        DB::transaction(function () use ($me, $conversation, $message, $action, $choice) {
            $fresh = Message::lockForUpdate()->findOrFail($message->id);
            $fresh->forceFill(['meta' => Likely::act($fresh->meta, $conversation, $me, $action, $choice)])->save();
        });

        return $this->updated($message->refresh());
    }

    /** I'm on it / let go / done / reopen / cancel, on a task. */
    public function task(User $me, Conversation $conversation, Message $message, string $action): Message
    {
        abort_unless($this->isMember($me, $conversation) && $message->conversation_id === $conversation->id, 403);
        abort_unless($message->kind === 'task' && $message->deleted_at === null, 404);

        DB::transaction(function () use ($me, $message, $action) {
            $fresh = Message::lockForUpdate()->findOrFail($message->id);
            $fresh->forceFill(['meta' => Tasks::act($fresh->meta, $fresh, $me, $action)])->save();
        });
        $message->refresh();

        // Tell the one who made it that it's done (the title stays end-to-end encrypted).
        if ($action === 'done' && $message->meta['created_by'] !== $me->id && ($maker = User::find($message->meta['created_by']))) {
            \Illuminate\Support\defer(function () use ($maker, $me, $conversation) {
                try {
                    $this->pusher->send([$maker], '✅ Task done', "{$me->name} finished your task.", "/chat/{$conversation->id}");
                } catch (Throwable $e) {
                    report($e);
                }
            });
        }

        return $this->updated($message);
    }

    /** A move (checked here: whose turn it is, and that the move is allowed). */
    public function playMove(User $me, Conversation $conversation, Message $message, int $at): Message
    {
        abort_unless($this->isMember($me, $conversation) && $message->conversation_id === $conversation->id, 403);
        abort_unless($message->kind === 'game' && $message->deleted_at === null && ($message->meta['game'] ?? null) !== 'likely', 404);

        DB::transaction(function () use ($me, $message, $at) {
            $fresh = Message::lockForUpdate()->findOrFail($message->id);
            $state = $fresh->meta;
            $seat = array_search($me->id, $state['players'], true);

            // A team game: the first other person to play takes the second seat.
            if ($seat === false && $state['players'][1] === null && $state['players'][0] !== $me->id) {
                $state['players'][1] = $me->id;
                $seat = 1;
            }

            abort_if($seat === false, 403, 'You’re not in this game.');
            $fresh->forceFill(['meta' => Games::move($state, (int) $seat, $at)])->save();
        });

        return $this->updated($message->refresh());
    }

    public function rewrapWork(User $me, string $deviceId): array
    {
        $conversations = Conversation::whereHas('members', fn ($q) => $q->whereKey($me->id))->with('members:id')->get()->keyBy('id');

        if ($conversations->isEmpty()) {
            return [];
        }

        $keys = \App\Models\ChatDeviceKey::where('kind', 'device')
            ->whereIn('user_id', $conversations->flatMap(fn (Conversation $c) => $c->members->pluck('id'))->unique())
            ->where('updated_at', '>', now()->subDays(90))
            ->get(['device_id', 'user_id', 'public_key']);
        $since = DB::table('conversation_user')->whereIn('conversation_id', $conversations->keys())
            ->get(['conversation_id', 'user_id', 'history_from_id'])
            ->groupBy('conversation_id');

        $work = [];
        $messages = Message::whereIn('conversation_id', $conversations->keys())
            ->whereNotNull('cipher')->whereNull('deleted_at')
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', now()))
            ->orderByDesc('id')->limit(300)->get(['id', 'conversation_id', 'user_id', 'cipher']);

        foreach ($messages as $m) {
            $have = $m->cipher['keys'] ?? [];

            if (! isset($have[$deviceId])) {
                continue; // this device can't read it either
            }

            $allowed = ($since[$m->conversation_id] ?? collect())
                ->filter(fn ($row) => $row->history_from_id === null || $row->history_from_id <= $m->id)
                ->pluck('user_id')->all();
            $missing = $keys->filter(fn ($k) => in_array($k->user_id, $allowed, true) && ! isset($have[$k->device_id]))
                ->map(fn ($k) => ['id' => $k->device_id, 'user_id' => $k->user_id, 'public_key' => $k->public_key])
                ->values()->all();

            if ($missing) {
                $mine = $have[$deviceId];
                $work[] = [
                    'id' => $m->id,
                    'conversation_id' => $m->conversation_id,
                    'user_id' => $m->user_id,
                    // Only what this device needs to unlock the message key: its own entry.
                    'mine' => $mine,
                    'locked_by' => $mine['by'] ?? $m->cipher['from'],
                    'missing' => $missing,
                ];
            }

            if (count($work) >= 50) {
                break;
            }
        }

        return $work;
    }

    /**
     * Keys re-locked by one of my devices for other devices.
     *
     * @param  list<array{message_id: int, device_id: string, iv: string, k: string}>  $entries
     */
    public function rewrap(User $me, string $myDeviceId, array $entries): int
    {
        // A retired key (once shared by two accounts on one browser) may still pass on the
        // older messages it locked, within this account's own chats; nothing new uses it.
        abort_unless(\App\Models\ChatDeviceKey::where('user_id', $me->id)->where('device_id', $myDeviceId)->whereIn('kind', ['device', 'retired'])->exists(), 403);
        $added = 0;
        $changed = [];

        foreach (collect($entries)->groupBy('message_id') as $messageId => $forMessage) {
            DB::transaction(function () use ($me, $myDeviceId, $messageId, $forMessage, &$added, &$changed) {
                $before = $added;
                $m = Message::lockForUpdate()->find($messageId);

                if (! $m || ! $m->cipher || ! isset($m->cipher['keys'][$myDeviceId]) || ! $this->isMember($me, $m->conversation)) {
                    return;
                }

                $allowed = DB::table('conversation_user')->where('conversation_id', $m->conversation_id)
                    ->where(fn ($q) => $q->whereNull('history_from_id')->orWhere('history_from_id', '<=', $m->id))
                    ->pluck('user_id');
                $targets = \App\Models\ChatDeviceKey::where('kind', 'device')->whereIn('user_id', $allowed)
                    ->whereIn('device_id', $forMessage->pluck('device_id'))->pluck('device_id')->all();
                $cipher = $m->cipher;

                foreach ($forMessage as $e) {
                    if (in_array($e['device_id'], $targets, true) && ! isset($cipher['keys'][$e['device_id']])) {
                        $cipher['keys'][$e['device_id']] = ['iv' => (string) $e['iv'], 'k' => (string) $e['k'], 'by' => $myDeviceId];
                        $added++;
                    }
                }

                if ($added > $before) {
                    $m->forceFill(['cipher' => $cipher])->save();
                    $changed[] = $m->id;
                }
            });
        }

        // The devices that just got keys unlock these right away (they arrive as updates).
        foreach (Message::whereIn('id', array_unique($changed))->get() as $m) {
            $this->updated($m);
        }

        return $added;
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

        $title = match (true) {
            $conversation->isSecure() => "🔒 Secure message from {$sender}",
            $conversation->isTeam() => "{$sender} · Team chat",
            $conversation->isGroup() => "{$sender} · {$conversation->title}",
            default => $sender,
        };

        // Voice notes, files, locations, contacts, games: say what it is (the details are encrypted).
        if (in_array($message->kind, [...Message::ATTACHMENT_KINDS, 'location', 'contact', 'game', 'task'], true)) {
            $what = match ($message->kind) {
                'voice' => '🎤 Voice message',
                'location' => '📍 Location',
                'contact' => '👤 Contact',
                'task' => ($message->meta['assignee'] ?? null) ? '📋 New task for '.(User::find($message->meta['assignee'])?->name ?? 'someone') : '📋 New task',
                'game' => ($message->meta['game'] ?? null) === 'likely'
                    ? '🎮 Who’s most likely to…? Come vote!'
                    : '🎮 '.Games::title($message->meta['game'] ?? '').': your move!',
                default => '📎 File',
            };

            try {
                $this->pusher->send($people, $title, $conversation->isSecure() ? 'Open the app to read it.' : $what, "/chat/{$conversation->id}");
            } catch (Throwable $e) {
                report($e);
            }

            return;
        }

        // Old-style (readable) messages: as before.
        if (! $message->cipher) {
            try {
                $this->pusher->send($people, $title, Str::limit($message->body, 140), "/chat/{$conversation->id}");
            } catch (Throwable $e) {
                report($e);
            }

            return;
        }

        $senderKey = \App\Models\ChatDeviceKey::where('device_id', $message->cipher['from'])->value('public_key');
        $pushKeys = \App\Models\ChatDeviceKey::where('kind', 'push')->whereIn('user_id', $people->pluck('id'))
            ->whereNotNull('push_token')->get()->keyBy('push_token');

        foreach ($people as $person) {
            foreach ($person->pushDevices as $device) {
                $key = $pushKeys->get($device->token);
                $entry = $key ? ($message->cipher['keys'][$key->device_id] ?? null) : null;

                try {
                    // End-to-end: the phone unlocks the text with its own Keystore key. Secure
                    // chats never include the text (they aren't locked for notification keys).
                    if ($entry && $senderKey && ! $conversation->isSecure()) {
                        $data = [
                            'type' => 'e2e-chat',
                            'title' => $title,
                            'url' => "/chat/{$conversation->id}",
                            'conversation' => (string) $conversation->id,
                            'ct' => (string) $message->cipher['ct'],
                            'iv' => (string) $message->cipher['iv'],
                            'k' => (string) $entry['k'],
                            'kiv' => (string) $entry['iv'],
                            'from_key' => $senderKey,
                        ];

                        // Too long for a notification: say there's a message instead.
                        if (strlen(json_encode($data)) <= 3500) {
                            if (! app(\App\Services\Push\Firebase::class)->sendData($device->token, $data)) {
                                $device->delete();
                            }

                            continue;
                        }
                    }

                    $this->pusher->send(collect([$device]), $title, $conversation->isSecure() ? 'Open the app to read it.' : 'New message. Open the app to read it.', "/chat/{$conversation->id}");
                } catch (Throwable $e) {
                    report($e);
                }
            }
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
