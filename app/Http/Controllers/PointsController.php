<?php

namespace App\Http\Controllers;

use App\Models\Message;
use App\Models\Point;
use App\Models\Reward;
use App\Models\RewardRedemption;
use App\Models\User;
use App\Services\Points;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Gold points: my points and badges, the team leaderboard, rewards to spend points on,
 * people's profiles (tap someone in a chat), and Admin → Rewards.
 */
class PointsController extends Controller
{
    public function index(Request $request): Response
    {
        $me = $request->user();

        return Inertia::render('points/index', [
            'balance' => Points::balance($me),
            'earned' => Points::earned($me),
            'badges' => Points::badges($me),
            'allBadges' => collect(Points::BADGES)->map(fn ($b, $k) => ['key' => $k, ...$b])->values(),
            'week' => Points::leaderboard(CarbonImmutable::now()->startOfWeek()),
            'allTime' => Points::leaderboard(),
            'history' => $this->history($me),
            'rewards' => Reward::where('active', true)->orderBy('cost')->get(['id', 'title', 'description', 'cost', 'stock']),
            'redemptions' => RewardRedemption::where('user_id', $me->id)->latest()->limit(50)->get(['id', 'title', 'cost', 'status', 'created_at', 'handled_at']),
            'howToEarn' => collect(Points::values())
                // Autotask ways only when Autotask is connected.
                ->filter(fn ($v, $k) => ! (str_starts_with($k, 'autotask_') || str_starts_with($k, 'clock_')) || app(\App\Services\Autotask\AutotaskClient::class)->configured())
                ->map(fn ($v, $k) => ['label' => Points::VALUES[$k]['label'], 'points' => $v, 'group' => Points::group($k)])->values(),
        ]);
    }

    /**
     * Points in and out, newest first: what was earned, and what was spent on rewards (with
     * the refund when a request was declined or cancelled).
     *
     * @return list<array{id: string, kind: string, amount: int, label: string, at: ?string}>
     */
    private function history(User $me): array
    {
        $earned = Point::where('user_id', $me->id)->latest('created_at')->latest('id')->limit(50)->get()
            ->map(fn (Point $p) => [
                'id' => "p{$p->id}",
                'kind' => 'earned',
                'amount' => $p->amount,
                'label' => $p->note ?: (Points::LABELS[$p->reason] ?? $p->reason),
                'at' => $p->created_at?->toIso8601String(),
            ]);

        $rewards = RewardRedemption::where('user_id', $me->id)->latest()->limit(50)->get()
            ->flatMap(fn (RewardRedemption $r) => array_filter([
                ['id' => "r{$r->id}", 'kind' => 'reward', 'amount' => -$r->cost, 'label' => $r->title, 'at' => $r->created_at->toIso8601String()],
                in_array($r->status, ['declined', 'cancelled'], true) ? [
                    'id' => "f{$r->id}",
                    'kind' => 'refund',
                    'amount' => $r->cost,
                    'label' => $r->title.($r->status === 'cancelled' ? ' (you cancelled)' : ' (declined)'),
                    'at' => ($r->handled_at ?? $r->updated_at)->toIso8601String(),
                ] : null,
            ]));

        return $earned->concat($rewards)->sortByDesc('at')->take(50)->values()->all();
    }

    /** Spend points on a reward: waits for an admin to hand it over. */
    public function redeem(Request $request, Reward $reward): RedirectResponse
    {
        $me = $request->user();
        abort_unless($reward->active, 404);

        DB::transaction(function () use ($me, $reward) {
            $reward = Reward::lockForUpdate()->find($reward->id);

            if ($reward->stock !== null && $reward->stock < 1) {
                throw ValidationException::withMessages(['reward' => 'That reward is all gone.']);
            }

            if (Points::balance($me) < $reward->cost) {
                throw ValidationException::withMessages(['reward' => 'Not enough Remmies yet.']);
            }

            RewardRedemption::create(['reward_id' => $reward->id, 'user_id' => $me->id, 'title' => $reward->title, 'cost' => $reward->cost, 'status' => 'pending']);

            if ($reward->stock !== null) {
                $reward->decrement('stock');
            }
        });

        Inertia::flash('toast', ['type' => 'success', 'message' => "Requested: {$reward->title}. An admin will hand it over."]);

        return back();
    }

    /** Changed my mind: cancel my own request while it's still waiting (points come back). */
    public function cancelRequest(Request $request, RewardRedemption $redemption): RedirectResponse
    {
        abort_unless($redemption->user_id === $request->user()->id, 403);

        DB::transaction(function () use ($redemption) {
            $r = RewardRedemption::lockForUpdate()->find($redemption->id);

            if ($r->status !== 'pending') {
                throw ValidationException::withMessages(['reward' => $r->status === 'given'
                    ? 'An admin already handed this one over.'
                    : 'This request was already closed.']);
            }

            $r->forceFill(['status' => 'cancelled', 'handled_at' => now()])->save();

            if ($r->reward_id && ($reward = Reward::find($r->reward_id)) && $reward->stock !== null) {
                $reward->increment('stock');
            }
        });

        Inertia::flash('toast', ['type' => 'success', 'message' => "Request cancelled: your {$redemption->cost} Remmies are back."]);

        return back();
    }

    /** Tap someone in a chat: their profile. */
    public function profile(Request $request, User $user): JsonResponse
    {
        $tasks = (int) Point::where('user_id', $user->id)->where('reason', 'task_done')->count();

        return response()->json([
            'id' => $user->id,
            'name' => $user->name,
            'username' => $user->setup_required ? null : $user->username,
            'email' => $user->email,
            'role' => $user->is_admin ? 'Admin' : ($user->role === 'limited' ? 'Limited' : 'Staff'),
            'last_seen_at' => $user->last_seen_at?->toIso8601String(),
            'member_since' => $user->created_at?->toDateString(),
            'points' => Points::earned($user),
            'this_week' => (int) Point::where('user_id', $user->id)->where('amount', '>', 0)->where('created_at', '>=', now()->startOfWeek())->sum('amount'),
            'tasks_done' => $tasks,
            'open_tasks' => Message::where('kind', 'task')->whereNull('deleted_at')->get(['meta'])
                ->filter(fn (Message $m) => ($m->meta['status'] ?? null) === 'open'
                    && (in_array($user->id, $m->meta['volunteers'] ?? [], true) || ($m->meta['assignee'] ?? null) === $user->id))
                ->count(),
            'badges' => Points::badges($user),
            'is_me' => $user->id === $request->user()->id,
        ]);
    }

    // ---------------------------------------------------------------- Admin → Rewards

    public function admin(): Response
    {
        return Inertia::render('admin/rewards', [
            'values' => collect(Points::values())->map(fn ($v, $k) => ['key' => $k, 'label' => Points::VALUES[$k]['label'], 'points' => $v, 'default' => Points::VALUES[$k]['points'], 'group' => Points::group($k)])->values(),
            'rewards' => Reward::orderBy('cost')->get(),
            'redemptions' => RewardRedemption::with('user:id,name')->latest()->limit(100)->get()
                ->map(fn (RewardRedemption $r) => [
                    'id' => $r->id, 'title' => $r->title, 'cost' => $r->cost, 'status' => $r->status,
                    'user' => $r->user?->name ?? 'Former member', 'at' => $r->created_at->toIso8601String(),
                ]),
        ]);
    }

    /** Admin → Rewards: change what things are worth (from now on; points already given stay). */
    public function updateValues(Request $request): RedirectResponse
    {
        $rules = collect(Points::VALUES)->mapWithKeys(fn ($v, $k) => ["values.{$k}" => ['required', 'integer', 'min:0', 'max:1000']])->all();
        $data = $request->validate(['values' => ['required', 'array'], ...$rules]);
        \App\Models\Setting::put('points_values', collect($data['values'])->only(array_keys(Points::VALUES))->map(fn ($v) => (int) $v)->all());
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Remmies amounts saved.']);

        return back();
    }

    public function storeReward(Request $request): RedirectResponse
    {
        Reward::create($this->rewardData($request));
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Reward added.']);

        return back();
    }

    public function updateReward(Request $request, Reward $reward): RedirectResponse
    {
        $reward->update($this->rewardData($request));
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Reward saved.']);

        return back();
    }

    public function destroyReward(Reward $reward): RedirectResponse
    {
        $reward->delete(); // requests already made keep its name
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Reward deleted.']);

        return back();
    }

    /**
     * What's new since the app last celebrated: points after this id, rewards handed over
     * after that id, the balance, and badges (the app works out which are new).
     */
    public function celebrate(Request $request): JsonResponse
    {
        $data = $request->validate([
            'point' => ['nullable', 'integer', 'min:0'],
            'reward' => ['nullable', 'integer', 'min:0'],
        ]);
        $me = $request->user();
        $points = Point::where('user_id', $me->id)->where('id', '>', (int) ($data['point'] ?? 0))
            ->where('amount', '>', 0)->orderBy('id')->limit(20)->get(['id', 'amount', 'reason', 'note']);

        return response()->json([
            'points' => $points->map(fn (Point $p) => [
                'id' => $p->id,
                'amount' => $p->amount,
                'reason' => $p->reason,
                'label' => Points::LABELS[$p->reason] ?? 'Remmies',
                'note' => $p->note,
            ])->values(),
            'rewards' => RewardRedemption::where('user_id', $me->id)->where('status', 'given')
                ->where('id', '>', (int) ($data['reward'] ?? 0))->orderBy('id')->limit(5)->get(['id', 'title']),
            'balance' => Points::balance($me),
            'badges' => Points::badges($me),
            'pulse' => self::pulse($me),
        ]);
    }

    /** "latest point id:latest given reward id" — cheap, shared with every page. */
    public static function pulse(User $user): string
    {
        return (int) Point::where('user_id', $user->id)->max('id').':'
            .(int) RewardRedemption::where('user_id', $user->id)->where('status', 'given')->max('id');
    }

    /** Handed over, or declined (the points come back). */
    public function handle(Request $request, RewardRedemption $redemption): RedirectResponse
    {
        $status = $request->validate(['status' => ['required', 'in:given,declined']])['status'];

        if ($redemption->status !== 'pending') {
            throw ValidationException::withMessages(['reward' => $redemption->status === 'cancelled'
                ? 'They cancelled this request.'
                : 'Already handled.']);
        }

        DB::transaction(function () use ($redemption, $status, $request) {
            $redemption->forceFill(['status' => $status, 'handled_by' => $request->user()->id, 'handled_at' => now()])->save();

            if ($status === 'declined' && $redemption->reward_id && ($reward = Reward::find($redemption->reward_id)) && $reward->stock !== null) {
                $reward->increment('stock');
            }
        });

        if ($status === 'given') {
            Points::ping($redemption->user_id); // their app opens the gift
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => $status === 'given' ? 'Marked as given.' : 'Declined: the Remmies went back.']);

        return back();
    }

    /** @return array<string, mixed> */
    private function rewardData(Request $request): array
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:120'],
            'description' => ['nullable', 'string', 'max:1000'],
            'cost' => ['required', 'integer', 'min:1', 'max:1000000'],
            'stock' => ['nullable', 'integer', 'min:0', 'max:100000'],
            'active' => ['boolean'],
        ]);

        return [...$data, 'active' => $data['active'] ?? true];
    }
}
