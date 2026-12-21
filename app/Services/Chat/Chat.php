<?php

namespace App\Services\Chat;

use App\Events\ChatMessageSent;
use App\Events\ChatRead;
use App\Models\Conversation;
use App\Models\Message;
use App\Models\User;
use App\Services\Push\Pusher;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

/**
 * Team chat (everyone) and direct chats. Messages are saved first, then pushed live through
 * Reverb; if Reverb is down the message is still saved and the apps pick it up by checking.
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
        abort_if($a->is($b), 422, 'Pick someone else to message.');

        return DB::transaction(function () use ($a, $b) {
            $conversation = Conversation::firstOrCreate(
                ['direct_key' => Conversation::directKey($a->id, $b->id)],
                ['type' => Conversation::DIRECT],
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

    /** Save and deliver a message. A retry with the same client id returns the first one. */
    public function send(User $from, Conversation $conversation, string $body, ?string $clientId = null): Message
    {
        $body = trim($body);

        if ($clientId && ($existing = Message::where('user_id', $from->id)->where('client_id', $clientId)->first())) {
            return $existing;
        }

        $message = DB::transaction(function () use ($from, $conversation, $body, $clientId) {
            $message = $conversation->messages()->create([
                'user_id' => $from->id,
                'body' => Str::limit($body, 4000, ''),
                'client_id' => $clientId,
            ]);
            $conversation->forceFill(['last_message_at' => $message->created_at])->save();
            // Your own message counts as read.
            $conversation->members()->updateExistingPivot($from->id, ['last_read_message_id' => $message->id]);

            return $message;
        });
        $message->setRelation('user', $from);

        $members = $conversation->members()->get();
        $this->broadcast(new ChatMessageSent($message, $conversation->type, $members->pluck('id')->all()));

        // Phones: after the answer is sent, so sending stays quick.
        \Illuminate\Support\defer(fn () => $this->notify($message, $conversation, $members->reject(fn (User $u) => $u->is($from))));

        return $message;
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

    /** Unread messages from others, across all chats. */
    public function unreadCount(User $user): int
    {
        $this->team();

        return (int) DB::table('messages')
            ->join('conversation_user', 'conversation_user.conversation_id', '=', 'messages.conversation_id')
            ->where('conversation_user.user_id', $user->id)
            ->where('messages.user_id', '!=', $user->id)
            ->whereRaw('messages.id > COALESCE(conversation_user.last_read_message_id, 0)')
            ->count();
    }

    /**
     * Push to phones: direct messages for people who kept "Direct messages" on, team chat for
     * people who turned "Team chat" on — and not while they have that chat open.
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

        try {
            $this->pusher->send(
                $people,
                $conversation->isTeam() ? "{$sender} · Team chat" : $sender,
                Str::limit($message->body, 140),
                "/chat/{$conversation->id}",
            );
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
