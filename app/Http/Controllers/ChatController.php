<?php

namespace App\Http\Controllers;

use App\Models\ChatDeviceKey;
use App\Models\Conversation;
use App\Models\Message;
use App\Models\User;
use App\Services\Chat\Chat;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/** Team chat, direct messages and secure chats. */
class ChatController extends Controller
{
    /** Voice notes and files: at most this much per person (encrypted size). */
    private const FILES_PER_PERSON = 1024 * 1024 * 1024;

    /** Always keep this much of the server's disk free. */
    private const DISK_RESERVE = 2 * 1024 * 1024 * 1024;

    private const PAGE = 50;

    public function __construct(private Chat $chat) {}

    /** The list of chats. */
    public function index(Request $request): Response
    {
        return $this->page($request->user(), null);
    }

    public function show(Request $request, Conversation $conversation): Response
    {
        abort_unless($this->chat->isMember($request->user(), $conversation), 403);

        return $this->page($request->user(), $conversation);
    }

    /** Message someone: opens (or starts) the direct chat with them. */
    public function direct(Request $request, User $user): RedirectResponse
    {
        return to_route('chat.show', $this->chat->direct($request->user(), $user));
    }

    /** The direct chat with someone (started if new), for calling them from Contacts. */
    public function directId(Request $request, User $user): JsonResponse
    {
        abort_if($user->is($request->user()), 422);

        return response()->json(['id' => $this->chat->direct($request->user(), $user)->id]);
    }

    /** Opens (or starts) your notes: a chat with just you. */
    public function notes(Request $request): RedirectResponse
    {
        return to_route('chat.show', $this->chat->notes($request->user()));
    }

    /** Opens (or starts) the secure chat with someone. */
    public function secure(Request $request, User $user): RedirectResponse
    {
        return to_route('chat.show', $this->chat->secure($request->user(), $user));
    }

    /** Older messages (scrolling up), or newer ones (catching up when live updates are off). */
    public function messages(Request $request, Conversation $conversation): JsonResponse
    {
        $me = $request->user();
        abort_unless($this->chat->isMember($me, $conversation), 403);
        $q = $request->validate(['before' => ['nullable', 'integer'], 'after' => ['nullable', 'integer']]);

        $query = $this->visible($conversation, $me);

        if (isset($q['after'])) {
            $list = $query->where('id', '>', $q['after'])->orderBy('id')->limit(200)->get();
        } else {
            $list = $query->when($q['before'] ?? null, fn ($w, $before) => $w->where('id', '<', $before))
                ->orderByDesc('id')->limit(self::PAGE)->get()->reverse()->values();
        }

        return response()->json([
            'messages' => $list->map->present()->values(),
            'has_more' => isset($q['after']) ? false : $list->count() === self::PAGE,
            'reads' => $this->reads($conversation),
        ]);
    }

    public function send(Request $request, Conversation $conversation): JsonResponse
    {
        abort_unless($this->chat->isMember($request->user(), $conversation), 403);
        $data = $request->validate([
            'body' => ['nullable', 'string', 'max:4000'],
            'cipher' => ['nullable', 'array'],
            'client_id' => ['nullable', 'uuid'],
            'reply_to_id' => ['nullable', 'integer'],
            // A one-time location or a contact card is an encrypted message too (the kind says what it is).
            'kind' => ['nullable', 'in:text,location,contact,task'],
            // A task: who it's for (or anyone in the chat) and when it's due.
            'task_assignee' => ['nullable', 'integer'],
            'task_due' => ['nullable', 'date_format:Y-m-d'],
        ]);

        $kind = $data['kind'] ?? 'text';
        $meta = $kind === 'task'
            ? \App\Services\Chat\Tasks::start($conversation, $request->user(), $data['task_assignee'] ?? null, $data['task_due'] ?? null)
            : null;

        $message = $this->chat->send(
            $request->user(),
            $conversation,
            $data['body'] ?? null,
            $data['client_id'] ?? null,
            $data['reply_to_id'] ?? null,
            $data['cipher'] ?? null,
            $kind,
            $meta,
        );

        return response()->json(['message' => $message->present()], 201);
    }

    /**
     * Send a voice note or a file. The device encrypted it (the key travels inside the
     * end-to-end encrypted message), so the server only keeps scrambled bytes.
     */
    public function attachment(Request $request, Conversation $conversation): JsonResponse
    {
        $me = $request->user();
        abort_unless($this->chat->isMember($me, $conversation), 403);
        $data = $request->validate([
            'kind' => ['required', 'in:voice,file'],
            'blob' => ['required', 'file', 'max:'.(48 * 1024)],
            'cipher' => ['required', 'string', 'max:65000'],
            'client_id' => ['nullable', 'uuid'],
            'reply_to_id' => ['nullable', 'integer'],
        ]);

        if (! empty($data['client_id']) && ($existing = Message::where('user_id', $me->id)->where('client_id', $data['client_id'])->first())) {
            return response()->json(['message' => $existing->present()], 201);
        }

        $cipher = json_decode($data['cipher'], true);
        abort_unless(is_array($cipher) && isset($cipher['ct'], $cipher['iv'], $cipher['keys']), 422, 'The details must be encrypted on the device.');

        // Protect the server's disk: a per-person total, and always room left over.
        $bytes = (int) $data['blob']->getSize();
        $used = (int) Message::where('user_id', $me->id)->whereIn('kind', Message::ATTACHMENT_KINDS)->whereNull('deleted_at')
            ->get(['meta'])->sum(fn (Message $m) => (int) ($m->meta['bytes'] ?? 0));
        abort_if($used + $bytes > self::FILES_PER_PERSON, 422, 'You’ve reached your file storage limit. Delete some files or voice notes first.');
        $free = @disk_free_space(Storage::disk('local')->path(''));
        abort_if($free !== false && $free - $bytes < self::DISK_RESERVE, 507, 'The server is low on space. Try again later.');

        $id = (string) Str::uuid();
        Storage::disk('local')->putFileAs('chat-files', $data['blob'], $id);

        try {
            $message = $this->chat->send($me, $conversation, null, $data['client_id'] ?? null, $data['reply_to_id'] ?? null, $cipher,
                $data['kind'], ['file' => $id, 'bytes' => $data['blob']->getSize()]);
        } catch (\Throwable $e) {
            Storage::disk('local')->delete("chat-files/{$id}");

            throw $e;
        }

        return response()->json(['message' => $message->present()], 201);
    }

    /** The encrypted file of a voice note or file, for the chat's members (they decrypt it). */
    public function attachmentFile(Request $request, Conversation $conversation, Message $message): \Symfony\Component\HttpFoundation\Response
    {
        $me = $request->user();
        abort_unless($this->chat->isMember($me, $conversation) && $message->conversation_id === $conversation->id, 403);
        abort_unless(Message::whereKey($message->id)->visibleTo($me)->exists() && $message->deleted_at === null, 404);
        $path = $message->attachmentPath();
        abort_unless($path && Storage::disk('local')->exists($path), 404);

        // Only scrambled bytes, and never shown as a page: download only, nothing runs.
        return response()->file(Storage::disk('local')->path($path), [
            'Content-Type' => 'application/octet-stream',
            'Content-Disposition' => 'attachment; filename="encrypted.bin"',
            'X-Content-Type-Options' => 'nosniff',
            'Content-Security-Policy' => "default-src 'none'; sandbox",
            'Cache-Control' => 'private, max-age=86400',
        ]);
    }

    /** Edit your own message (within 15 minutes). */
    public function edit(Request $request, Conversation $conversation, Message $message): JsonResponse
    {
        $this->own($request, $conversation, $message);
        $data = $request->validate(['body' => ['nullable', 'string', 'max:4000'], 'cipher' => ['nullable', 'array']]);

        return response()->json(['message' => $this->chat->edit($request->user(), $message, $data['body'] ?? null, $data['cipher'] ?? null)->present()]);
    }

    /** Delete for me (any message), or for everyone (your own, within 15 minutes). */
    public function destroy(Request $request, Conversation $conversation, Message $message): JsonResponse
    {
        $this->own($request, $conversation, $message, mine: false);
        $for = $request->validate(['for' => ['required', Rule::in(['me', 'everyone'])]])['for'];

        if ($for === 'everyone') {
            return response()->json(['message' => $this->chat->deleteForEveryone($request->user(), $message)->present()]);
        }

        $this->chat->hideForMe($request->user(), $message);

        return response()->json(['hidden' => $message->id]);
    }

    public function react(Request $request, Conversation $conversation, Message $message): JsonResponse
    {
        $this->own($request, $conversation, $message, mine: false);
        $data = $request->validate(['emoji' => ['nullable', Rule::in(Message::REACTIONS)]]);

        return response()->json(['message' => $this->chat->react($request->user(), $message, $data['emoji'] ?? null)->present()]);
    }

    /** Secure chats: how long messages stay. */
    public function timer(Request $request, Conversation $conversation): JsonResponse
    {
        abort_unless($this->chat->isMember($request->user(), $conversation), 403);
        $data = $request->validate(['seconds' => ['required', 'integer', Rule::in(Conversation::SECURE_TIMERS)]]);

        return response()->json(['ttl_seconds' => $this->chat->setTimer($request->user(), $conversation, (int) $data['seconds'])->ttl_seconds]);
    }

    /**
     * A device's public key (its private key never leaves it). kind=device: a phone or
     * computer's chat key. kind=push: the Android app's notification key, tied to its push token.
     */
    public function registerKey(Request $request): JsonResponse
    {
        $data = $request->validate([
            'device_id' => ['required', 'uuid'],
            'public_key' => ['required', 'string', 'max:2000'],
            'label' => ['nullable', 'string', 'max:120'],
            'kind' => ['nullable', Rule::in(['device', 'push'])],
            'push_token' => ['nullable', 'required_if:kind,push', 'string', 'max:4096'],
        ]);

        $key = json_decode($data['public_key'], true);
        abort_unless(is_array($key) && ($key['kty'] ?? null) === 'EC' && ($key['crv'] ?? null) === 'P-256' && ! isset($key['d']), 422, 'Not a public key.');

        $kind = $data['kind'] ?? 'device';

        // A device belongs to one account (two accounts on one browser each get their own).
        abort_if(ChatDeviceKey::where('device_id', $data['device_id'])->where('user_id', '!=', $request->user()->id)->exists(), 422, 'That device is registered to another account.');
        // A retired key (once shared between accounts) never comes back.
        abort_if(ChatDeviceKey::where('device_id', $data['device_id'])->where('kind', 'retired')->exists(), 422, 'That device key was retired.');

        // One notification key per push token (a reinstall gets a new one).
        if ($kind === 'push') {
            ChatDeviceKey::where('push_token', $data['push_token'])->where('device_id', '!=', $data['device_id'])->delete();
        }

        ChatDeviceKey::updateOrCreate(
            ['user_id' => $request->user()->id, 'device_id' => $data['device_id']],
            [
                'public_key' => $data['public_key'],
                'label' => $data['label'] ?? null,
                'kind' => $kind,
                'push_token' => $kind === 'push' ? $data['push_token'] : null,
                'last_used_at' => now(),
            ],
        );

        return response()->json(['ok' => true]);
    }

    /** The members' device keys, to encrypt a message for each of their devices. */
    public function keys(Request $request, Conversation $conversation): JsonResponse
    {
        abort_unless($this->chat->isMember($request->user(), $conversation), 403);

        return response()->json(['keys' => ChatDeviceKey::whereIn('user_id', $conversation->members()->pluck('users.id'))
            ->where('updated_at', '>', now()->subDays(90))
            // Secure chats and notes are never shown in notifications.
            // (Retired keys are listed so older messages they locked can still be read.)
            ->when($conversation->isSecure() || $conversation->isNotes(), fn ($q) => $q->whereIn('kind', ['device', 'retired']))
            ->orderBy('id')
            ->get(['device_id', 'user_id', 'public_key', 'kind'])
            ->map(fn (ChatDeviceKey $k) => ['id' => $k->device_id, 'user_id' => $k->user_id, 'public_key' => $k->public_key, 'kind' => $k->kind])]);
    }

    /** Messages this device can read that another device (or a new member) still needs keys for. */
    public function rewrapWork(Request $request): JsonResponse
    {
        $device = $request->validate(['device_id' => ['required', 'uuid']])['device_id'];

        return response()->json(['work' => $this->chat->rewrapWork($request->user(), $device)]);
    }

    /** Keys this device re-locked for other devices (the server can't read them). */
    public function rewrap(Request $request): JsonResponse
    {
        $data = $request->validate([
            'device_id' => ['required', 'uuid'],
            'entries' => ['required', 'array', 'max:500'],
            'entries.*.message_id' => ['required', 'integer'],
            'entries.*.device_id' => ['required', 'string', 'max:64'],
            'entries.*.iv' => ['required', 'string', 'max:64'],
            'entries.*.k' => ['required', 'string', 'max:256'],
        ]);

        return response()->json(['added' => $this->chat->rewrap($request->user(), $data['device_id'], $data['entries'])]);
    }

    /** Let a member who joined later see the earlier messages. */
    public function shareHistory(Request $request, Conversation $conversation, User $user): JsonResponse
    {
        abort_unless($this->chat->isMember($request->user(), $conversation), 403);
        $this->chat->shareHistory($request->user(), $conversation, $user);

        return response()->json(['ok' => true]);
    }

    /** Read up to now; sent every so often while the chat is open (then no push for it). */
    /** Start a game (Connect 4, Tic-tac-toe). */
    public function startGame(Request $request, Conversation $conversation): JsonResponse
    {
        $data = $request->validate([
            'game' => ['required', \Illuminate\Validation\Rule::in(\App\Services\Chat\Games::TYPES)],
            // "Who's most likely to…": which topics (none = all).
            'topics' => ['nullable', 'array'],
            'topics.*' => ['string', \Illuminate\Validation\Rule::exists('likely_topics', 'key')],
        ]);

        return response()->json(['message' => $this->chat->startGame($request->user(), $conversation, $data['game'], array_values($data['topics'] ?? []))->present()], 201);
    }

    public function likely(Request $request, Conversation $conversation, Message $message): JsonResponse
    {
        $data = $request->validate([
            'action' => ['required', 'in:vote,reveal,next,end'],
            'choice' => ['nullable', 'integer', 'required_if:action,vote'],
        ]);

        return response()->json(['message' => $this->chat->likely($request->user(), $conversation, $message, $data['action'], $data['choice'] ?? null)->present()]);
    }

    public function task(Request $request, Conversation $conversation, Message $message): JsonResponse
    {
        $data = $request->validate(['action' => ['required', 'in:volunteer,letgo,done,reopen,cancel']]);

        return response()->json(['message' => $this->chat->task($request->user(), $conversation, $message, $data['action'])->present()]);
    }

    public function playMove(Request $request, Conversation $conversation, Message $message): JsonResponse
    {
        $data = $request->validate(['at' => ['required', 'integer', 'min:0', 'max:41']]);

        return response()->json(['message' => $this->chat->playMove($request->user(), $conversation, $message, $data['at'])->present()]);
    }

    /** My registered keys (a device checks whether its older key is still its own). */
    public function myKeys(Request $request): JsonResponse
    {
        return response()->json(['keys' => \App\Models\ChatDeviceKey::where('user_id', $request->user()->id)
            ->get(['device_id', 'kind'])->map(fn ($k) => ['id' => $k->device_id, 'kind' => $k->kind])->values()]);
    }

    /** Delete a chat for me only. */
    public function clear(Request $request, Conversation $conversation): RedirectResponse
    {
        $this->chat->clearFor($request->user(), $conversation);

        return to_route('chat.index');
    }

    public function read(Request $request, Conversation $conversation): JsonResponse
    {
        abort_unless($this->chat->isMember($request->user(), $conversation), 403);
        $data = $request->validate(['message_id' => ['nullable', 'integer'], 'viewing' => ['nullable', 'boolean']]);

        $read = $this->chat->markRead($request->user(), $conversation, $data['message_id'] ?? null, (bool) ($data['viewing'] ?? false));

        return response()->json(['last_read_message_id' => $read, 'unread' => $this->chat->unreadCount($request->user())]);
    }

    private function own(Request $request, Conversation $conversation, Message $message, bool $mine = true): void
    {
        abort_unless($message->conversation_id === $conversation->id && $this->chat->isMember($request->user(), $conversation), 404);
        abort_if($message->expires_at && $message->expires_at->isPast(), 404);

        if ($mine) {
            abort_unless($message->user_id === $request->user()->id, 403);
        }
    }

    /** @return \Illuminate\Database\Eloquent\Builder<Message> */
    private function visible(Conversation $c, User $me)
    {
        return Message::query()
            ->where('conversation_id', $c->id)
            ->visibleTo($me)
            ->with(['user:id,name', 'reactions', 'replyTo.user:id,name']);
    }

    private function page(User $me, ?Conversation $open): Response
    {
        $team = $this->chat->team();

        $mine = Conversation::query()
            ->whereHas('members', fn ($q) => $q->whereKey($me->id))
            ->with(['members:id,name,last_seen_at'])
            ->addSelect(['pivot_cleared' => DB::table('conversation_user')->select('cleared_until')
                ->whereColumn('conversation_user.conversation_id', 'conversations.id')
                ->where('conversation_user.user_id', $me->id)->limit(1)])
            ->get();

        $last = Message::with('user:id,name')
            ->whereIn('id', Message::selectRaw('MAX(id)')->whereIn('conversation_id', $mine->pluck('id'))->visibleTo($me)->groupBy('conversation_id'))
            ->get()->keyBy('conversation_id');

        $unread = DB::table('messages')
            ->join('conversation_user', 'conversation_user.conversation_id', '=', 'messages.conversation_id')
            ->where('conversation_user.user_id', $me->id)
            ->where(fn ($q) => $q->whereNull('messages.user_id')->orWhere('messages.user_id', '!=', $me->id))
            ->whereIn('messages.kind', ['missed_call', ...Message::SENT_KINDS])
            ->whereNull('messages.deleted_at')
            ->where(fn ($q) => $q->whereNull('messages.expires_at')->orWhere('messages.expires_at', '>', now()))
            ->whereRaw('messages.id > COALESCE(conversation_user.last_read_message_id, 0)')
            ->whereRaw('messages.id >= COALESCE(conversation_user.history_from_id, 0)')
            ->whereRaw('messages.id > COALESCE(conversation_user.cleared_until, 0)')
            ->selectRaw('messages.conversation_id, COUNT(*) as n')
            ->groupBy('messages.conversation_id')
            ->pluck('n', 'conversation_id');

        $conversations = $mine
            // A chat I deleted stays out of my list until someone writes again (team chat and
            // notes always stay).
            ->reject(fn (Conversation $c) => ! $c->isTeam() && ! $c->isNotes() && $c->pivot_cleared !== null && ! $last->has($c->id))
            ->map(fn (Conversation $c) => $this->summary($c, $me, $last->get($c->id), (int) ($unread[$c->id] ?? 0)))
            // Team chat first, then your notes, then the most recent.
            ->sortByDesc(fn (array $c) => [
                $c['type'] === Conversation::TEAM ? 2 : ($c['type'] === Conversation::NOTES ? 1 : 0),
                $c['last_at'] ?? '',
            ])
            ->values();

        // Contacts tab: person => our direct chat.
        $directWith = $mine->filter(fn (Conversation $c) => $c->type === Conversation::DIRECT)
            ->mapWithKeys(fn (Conversation $c) => [(int) $c->members->firstWhere('id', '!=', $me->id)?->id => $c->id])
            ->forget(0)->all();

        // Calls tab: my recent calls.
        $calls = \App\Models\Call::with('caller:id,name', 'callee:id,name')
            ->where(fn ($q) => $q->where('caller_id', $me->id)->orWhere('callee_id', $me->id))
            ->whereNotIn('status', [\App\Models\Call::RINGING, \App\Models\Call::ACTIVE])
            ->latest('id')->limit(60)->get()
            ->map(function (\App\Models\Call $call) use ($me) {
                $out = $call->caller_id === $me->id;
                $other = $out ? $call->callee : $call->caller;

                return [
                    'id' => $call->id,
                    'conversation_id' => $call->conversation_id,
                    'other' => ['id' => $other?->id, 'name' => $other?->name ?? 'Former member'],
                    'media' => $call->media,
                    'outgoing' => $out,
                    'outcome' => $call->status,
                    'seconds' => $call->seconds(),
                    'at' => $call->created_at?->toIso8601String(),
                ];
            });

        return Inertia::render('chat/index', [
            'me' => ['id' => $me->id, 'name' => $me->name],
            'conversations' => $conversations,
            'calls' => $calls,
            'people' => User::whereKeyNot($me->id)->orderBy('name')->get(['id', 'name', 'last_seen_at'])
                ->map(fn (User $u) => [
                    'id' => $u->id,
                    'name' => $u->name,
                    'last_seen_at' => $u->last_seen_at?->toIso8601String(),
                    // Contacts tab: call them in your existing direct chat.
                    'direct_id' => $directWith[$u->id] ?? null,
                ]),
            'teamId' => $team->id,
            'timers' => Conversation::SECURE_TIMERS,
            'changeMinutes' => Message::CHANGE_MINUTES,
            'reactions' => Message::REACTIONS,
            'open' => $open ? $this->openData($open, $me) : null,
        ]);
    }

    /** @return array<string, mixed> */
    private function summary(Conversation $c, User $me, ?Message $last, int $unread): array
    {
        $other = $c->isMulti() || $c->isNotes() ? null : $c->members->first(fn (User $u) => ! $u->is($me));

        return [
            'id' => $c->id,
            'type' => $c->type,
            'title' => match (true) {
                $c->isTeam() => 'Team chat',
                $c->isGroup() => $c->title ?: 'Group',
                $c->isNotes() => 'My notes',
                default => $other?->name ?? 'Former member',
            },
            'other' => $other ? ['id' => $other->id, 'name' => $other->name, 'last_seen_at' => $other->last_seen_at?->toIso8601String()] : null,
            'members' => $c->members->count(),
            'ttl_seconds' => $c->ttl_seconds,
            'last' => $last ? [
                'body' => match (true) {
                    $last->deleted_at !== null => 'Message deleted',
                    $last->kind === 'voice' => '🎤 Voice message',
                    $last->kind === 'file' => '📎 File',
                    $last->kind === 'location' => '📍 Location',
                    $last->kind === 'contact' => '👤 Contact',
                    $last->kind === 'task' => '📋 Task',
                    $last->kind === 'game' => '🎮 '.\App\Services\Chat\Games::title($last->meta['game'] ?? ''),
                    $last->cipher !== null => '🔒 Message',
                    default => Str::limit((string) $last->body, 80),
                },
                'user_name' => $last->user?->name ?? 'Former member',
                'user_id' => $last->user_id,
                // End-to-end: the device reads the preview itself.
                'cipher' => $last->deleted_at || in_array($last->kind, [...Message::ATTACHMENT_KINDS, 'location', 'contact', 'game', 'task'], true) ? null : $last->cipher,
                'mine' => $last->user_id === $me->id && $last->kind === 'text',
                'at' => $last->created_at?->toIso8601String(),
            ] : null,
            'last_at' => ($last?->created_at ?? $c->created_at)?->toIso8601String(),
            'unread' => $unread,
        ];
    }

    /** @return array<string, mixed> */
    private function openData(Conversation $c, User $me): array
    {
        $c->load('members:id,name,last_seen_at');
        $messages = $this->visible($c, $me)->orderByDesc('id')->limit(self::PAGE)->get()->reverse()->values();

        return $this->summary($c, $me, $messages->last(), 0) + [
            'messages' => $messages->map->present()->values(),
            'has_more' => $messages->count() === self::PAGE,
            'reads' => $this->reads($c),
            // Where "New messages" starts for me.
            'my_last_read' => (int) DB::table('conversation_user')->where('conversation_id', $c->id)->where('user_id', $me->id)->value('last_read_message_id'),
            'people' => $c->members->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name, 'badges' => array_column(\App\Services\Points::badges($u), 'emoji')])->values(),
            // Joined later and can't see the earlier messages yet (any member can share them).
            'without_history' => DB::table('conversation_user')->where('conversation_id', $c->id)
                ->whereNotNull('history_from_id')->pluck('user_id')->values(),
            // Pinned messages (newest first) and the ones I saved.
            'pinned' => $c->messages()->whereNotNull('pinned_at')->whereNull('deleted_at')->orderByDesc('pinned_at')->limit(3)->pluck('id')->values(),
            'saved' => DB::table('message_saves')->join('messages', 'messages.id', '=', 'message_saves.message_id')
                ->where('message_saves.user_id', $me->id)->where('messages.conversation_id', $c->id)->pluck('messages.id')->values(),
        ];
    }

    /** @return array<int, int> user id => last read message id */
    private function reads(Conversation $c): array
    {
        return DB::table('conversation_user')->where('conversation_id', $c->id)
            ->pluck('last_read_message_id', 'user_id')
            ->map(fn ($v) => (int) $v)->all();
    }

    /** A new group chat. */
    public function createGroup(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:80'],
            'members' => ['required', 'array', 'min:1', 'max:100'],
            'members.*' => ['integer', 'exists:users,id'],
        ]);

        return to_route('chat.show', $this->chat->group($request->user(), $data['title'], $data['members']));
    }

    public function addMembers(Request $request, Conversation $conversation): RedirectResponse
    {
        $ids = $request->validate(['members' => ['required', 'array', 'min:1', 'max:100'], 'members.*' => ['integer', 'exists:users,id']])['members'];
        $this->chat->addToGroup($request->user(), $conversation, $ids);

        return back();
    }

    public function leave(Request $request, Conversation $conversation): RedirectResponse
    {
        $this->chat->leaveGroup($request->user(), $conversation);
        Inertia::flash('toast', ['type' => 'success', 'message' => 'You left the group.']);

        return to_route('chat.index');
    }

    public function rename(Request $request, Conversation $conversation): RedirectResponse
    {
        $this->chat->renameGroup($request->user(), $conversation, $request->validate(['title' => ['required', 'string', 'max:80']])['title']);

        return back();
    }

    /** Pin or unpin a message for everyone in the chat. */
    public function pin(Request $request, Conversation $conversation, Message $message): JsonResponse
    {
        $on = $request->validate(['on' => ['required', 'boolean']])['on'];
        $this->chat->pin($request->user(), $conversation, $message, $on);

        return response()->json(['pinned' => $conversation->messages()->whereNotNull('pinned_at')->whereNull('deleted_at')->orderByDesc('pinned_at')->limit(3)->pluck('id')]);
    }

    /** Save (bookmark) a message for myself, or unsave it. */
    public function save(Request $request, Conversation $conversation, Message $message): JsonResponse
    {
        abort_unless($message->conversation_id === $conversation->id && $this->chat->isMember($request->user(), $conversation), 403);
        $on = $request->validate(['on' => ['required', 'boolean']])['on'];

        if ($on) {
            DB::table('message_saves')->insertOrIgnore(['user_id' => $request->user()->id, 'message_id' => $message->id, 'created_at' => now(), 'updated_at' => now()]);
        } else {
            DB::table('message_saves')->where('user_id', $request->user()->id)->where('message_id', $message->id)->delete();
        }

        return response()->json(['saved' => $on]);
    }

    /** Everything I saved, newest first (the device reads the encrypted ones). */
    public function saved(Request $request): Response
    {
        $me = $request->user();
        $rows = Message::with(['user:id,name', 'conversation.members:id,name'])
            ->join('message_saves', 'message_saves.message_id', '=', 'messages.id')
            ->where('message_saves.user_id', $me->id)
            ->whereNull('messages.deleted_at')
            ->orderByDesc('message_saves.created_at')
            ->limit(200)
            ->get(['messages.*', 'message_saves.created_at as saved_at'])
            // Only chats I'm still in.
            ->filter(fn (Message $m) => $m->conversation && $this->chat->isMember($me, $m->conversation));

        return Inertia::render('chat/saved', [
            'items' => $rows->map(fn (Message $m) => [
                'message' => $m->present(),
                'chat' => ['id' => $m->conversation_id, 'title' => $this->summary($m->conversation, $me, null, 0)['title'], 'type' => $m->conversation->type],
                'saved_at' => \Illuminate\Support\Carbon::parse($m->saved_at)->toIso8601String(),
            ])->values(),
        ]);
    }

    /**
     * Customers to send as a contact card (paperclip → Contact). The card's details travel
     * end-to-end encrypted inside the message, like a location.
     */
    public function contacts(Request $request): JsonResponse
    {
        $search = (string) ($request->validate(['search' => ['nullable', 'string', 'max:100']])['search'] ?? '');

        return response()->json([
            'contacts' => \App\Models\Customer::query()
                ->where('is_active', true)
                ->search($search)
                ->orderBy('name')
                ->limit(30)
                ->get(['id', 'name', 'email', 'phone', 'address'])
                ->map(fn ($c) => $c->only(['id', 'name', 'email', 'phone', 'address'])),
        ]);
    }
}
