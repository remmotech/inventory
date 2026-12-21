<?php

namespace App\Http\Controllers;

use App\Models\Conversation;
use App\Models\Message;
use App\Models\User;
use App\Services\Chat\Chat;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

/** Team chat and direct messages. */
class ChatController extends Controller
{
    private const PAGE = 50;

    public function __construct(private Chat $chat) {}

    /** The list of chats (on wide screens the team chat opens beside it). */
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

    /** Older messages (scrolling up), or newer ones (catching up when live updates are off). */
    public function messages(Request $request, Conversation $conversation): JsonResponse
    {
        abort_unless($this->chat->isMember($request->user(), $conversation), 403);
        $q = $request->validate(['before' => ['nullable', 'integer'], 'after' => ['nullable', 'integer']]);

        $query = $conversation->messages()->with('user:id,name');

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
            'body' => ['required', 'string', 'max:4000'],
            'client_id' => ['nullable', 'uuid'],
        ]);

        $message = $this->chat->send($request->user(), $conversation, $data['body'], $data['client_id'] ?? null);

        return response()->json(['message' => $message->present()], 201);
    }

    /** Read up to now; sent every so often while the chat is open (then no push for it). */
    public function read(Request $request, Conversation $conversation): JsonResponse
    {
        abort_unless($this->chat->isMember($request->user(), $conversation), 403);
        $data = $request->validate(['message_id' => ['nullable', 'integer'], 'viewing' => ['nullable', 'boolean']]);

        $read = $this->chat->markRead($request->user(), $conversation, $data['message_id'] ?? null, (bool) ($data['viewing'] ?? false));

        return response()->json(['last_read_message_id' => $read, 'unread' => $this->chat->unreadCount($request->user())]);
    }

    private function page(User $me, ?Conversation $open): Response
    {
        $team = $this->chat->team();

        $mine = Conversation::query()
            ->whereHas('members', fn ($q) => $q->whereKey($me->id))
            ->with(['members:id,name,last_seen_at'])
            ->get();

        $last = Message::with('user:id,name')
            ->whereIn('id', Message::selectRaw('MAX(id)')->whereIn('conversation_id', $mine->pluck('id'))->groupBy('conversation_id'))
            ->get()->keyBy('conversation_id');

        $unread = DB::table('messages')
            ->join('conversation_user', 'conversation_user.conversation_id', '=', 'messages.conversation_id')
            ->where('conversation_user.user_id', $me->id)
            ->where('messages.user_id', '!=', $me->id)
            ->whereRaw('messages.id > COALESCE(conversation_user.last_read_message_id, 0)')
            ->selectRaw('messages.conversation_id, COUNT(*) as n')
            ->groupBy('messages.conversation_id')
            ->pluck('n', 'conversation_id');

        $conversations = $mine
            ->map(fn (Conversation $c) => $this->summary($c, $me, $last->get($c->id), (int) ($unread[$c->id] ?? 0)))
            // Team chat first, then the most recent.
            ->sortByDesc(fn (array $c) => [$c['type'] === Conversation::TEAM ? 1 : 0, $c['last_at'] ?? ''])
            ->values();

        $open ??= null;

        return Inertia::render('chat/index', [
            'me' => ['id' => $me->id, 'name' => $me->name],
            'conversations' => $conversations,
            'people' => User::whereKeyNot($me->id)->orderBy('name')->get(['id', 'name', 'last_seen_at'])
                ->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name, 'last_seen_at' => $u->last_seen_at?->toIso8601String()]),
            'teamId' => $team->id,
            'open' => $open ? $this->openData($open, $me) : null,
        ]);
    }

    /** @return array<string, mixed> */
    private function summary(Conversation $c, User $me, ?Message $last, int $unread): array
    {
        $other = $c->isTeam() ? null : $c->members->first(fn (User $u) => ! $u->is($me));

        return [
            'id' => $c->id,
            'type' => $c->type,
            'title' => $c->isTeam() ? 'Team chat' : ($other?->name ?? 'Former member'),
            'other' => $other ? ['id' => $other->id, 'name' => $other->name, 'last_seen_at' => $other->last_seen_at?->toIso8601String()] : null,
            'members' => $c->members->count(),
            'last' => $last ? [
                'body' => \Illuminate\Support\Str::limit($last->body, 80),
                'user_name' => $last->user?->name ?? 'Former member',
                'mine' => $last->user_id === $me->id,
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
        $messages = $c->messages()->with('user:id,name')->orderByDesc('id')->limit(self::PAGE)->get()->reverse()->values();

        return $this->summary($c, $me, $messages->last(), 0) + [
            'messages' => $messages->map->present()->values(),
            'has_more' => $messages->count() === self::PAGE,
            'reads' => $this->reads($c),
            'people' => $c->members->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name])->values(),
        ];
    }

    /** @return array<int, int> user id => last read message id */
    private function reads(Conversation $c): array
    {
        return DB::table('conversation_user')->where('conversation_id', $c->id)
            ->pluck('last_read_message_id', 'user_id')
            ->map(fn ($v) => (int) $v)->all();
    }
}
