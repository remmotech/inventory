<?php

namespace App\Http\Controllers;

use App\Models\IgnoredSmartThingsTag;
use App\Models\Item;
use App\Models\Tracker;
use App\Services\SmartThings\Connection;
use App\Services\SmartThings\FindConnection;
use App\Services\SmartThings\TrackerSync;
use Carbon\CarbonImmutable;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\RedirectResponse as SymfonyRedirect;
use Inertia\Response;
use RuntimeException;

class TrackerController extends Controller
{
    private const LEVEL_RANK = [
        Tracker::LEVEL_OVERDUE => 0,
        Tracker::LEVEL_DUE_SOON => 1,
        Tracker::LEVEL_UNKNOWN => 2,
        Tracker::LEVEL_OK => 3,
    ];

    /** Where everything with a tracker is right now, on a map. */
    public function map(): Response
    {
        return Inertia::render('trackers/map', [
            'points' => Tracker::with(['item:id,name,status', 'item.rentals' => fn ($q) => $q->active()->select('id', 'item_id', 'customer_name', 'due_at', 'returned_at')])
                ->whereNull('archived_at')->whereNotNull('location_lat')->whereNotNull('location_lng')
                ->get()
                ->map(fn (Tracker $t) => [
                    'id' => $t->id,
                    'label' => $t->label,
                    'lat' => (float) $t->location_lat,
                    'lng' => (float) $t->location_lng,
                    'accuracy' => $t->location_accuracy_m ? (int) $t->location_accuracy_m : null,
                    'at' => $t->location_at?->toIso8601String(),
                    'item' => $t->item ? ['id' => $t->item->id, 'name' => $t->item->name] : null,
                    'rented_to' => $t->item?->rentals->first()?->customer_name,
                    'home' => $t->home_lat && $t->home_lng ? ['lat' => (float) $t->home_lat, 'lng' => (float) $t->home_lng, 'name' => $t->home_name] : null,
                ])->values(),
            'total' => Tracker::whereNull('archived_at')->count(),
        ]);
    }

    public function index(Request $request, Connection $connection): Response
    {
        $filters = $request->only(['search', 'level', 'archived']);
        $archived = $request->boolean('archived');

        $trackers = Tracker::with(['item:id,name,status', 'item.rentals' => fn ($q) => $q->active()->select('id', 'item_id', 'customer_name', 'rented_at', 'due_at', 'returned_at')])
            ->when($archived, fn ($q) => $q->whereNotNull('archived_at'), fn ($q) => $q->whereNull('archived_at'))
            ->when($filters['search'] ?? null, function ($q, $search) {
                $q->where(function ($q) use ($search) {
                    $q->where('label', 'like', "%{$search}%")
                        ->orWhere('identifier', 'like', "%{$search}%")
                        ->orWhereHas('item', fn ($q) => $q->where('name', 'like', "%{$search}%"));
                });
            })
            ->get()
            // Level is computed from dates, so filter/sort in PHP (fine for thousands of trackers).
            ->when($filters['level'] ?? null, fn ($c, $level) => $c->where('battery_level', $level))
            // Worst first: overdue, due soon, unknown, fine — then by days left.
            ->sortBy([
                fn (Tracker $a, Tracker $b) => self::LEVEL_RANK[$a->battery_level] <=> self::LEVEL_RANK[$b->battery_level],
                fn (Tracker $a, Tracker $b) => ($a->days_left ?? PHP_INT_MAX) <=> ($b->days_left ?? PHP_INT_MAX),
            ])
            ->values();

        return Inertia::render('trackers/index', [
            'trackers' => $trackers,
            'filters' => $filters,
            'archivedCount' => Tracker::whereNotNull('archived_at')->count() + IgnoredSmartThingsTag::count(),
            // Deleted SmartThings tags that syncs skip (shown with the archived ones).
            'ignoredTags' => $archived ? IgnoredSmartThingsTag::latest()->get(['id', 'label', 'serial', 'created_at']) : [],
            'smartthings' => $connection->status(Tracker::active()->whereNotNull('smartthings_device_id')->count()) + [
                'notSeenDays' => (int) config('inventory.trackers.not_seen_days', 30),
                // SmartThings Find keeps the tags synced: no need to nag about an expired pasted token.
                'via_find' => app(FindConnection::class)->connected(),
            ],
            // SmartThings Find (tag locations): admins connect it.
            'find' => $request->user()?->is_admin ? app(FindConnection::class)->status() : null,
        ]);
    }

    /**
     * "Sync SmartThings": paste a token (SmartThings tokens last 24 h) — or leave it
     * empty to use the one pasted earlier, while it's still valid.
     */
    public function syncSmartThings(Request $request, TrackerSync $sync, Connection $connection): RedirectResponse
    {
        $data = $request->validate([
            'token' => ['nullable', 'string', 'min:20', 'max:200', 'regex:/^[A-Za-z0-9._~+\/=-]+$/'],
            'expires_at' => ['nullable', 'date', 'after:now', 'before:+400 days'],
        ], [
            'token.regex' => 'That doesn’t look like a SmartThings token — paste just the token, without “Bearer”.',
            'expires_at.after' => 'That time has already passed — the token has expired. Make a new one.',
        ]);

        $token = trim((string) ($data['token'] ?? '')) ?: $connection->token();

        if (! $token) {
            return back()->withErrors(['token' => 'Paste a SmartThings token to sync.']);
        }

        try {
            $r = $sync->run($token);
        } catch (RuntimeException $e) {
            return back()->withErrors(['token' => $e->getMessage()]);
        }

        if (! empty($data['token'])) {
            $connection->remember($token, isset($data['expires_at'])
                ? CarbonImmutable::parse($data['expires_at'])
                : CarbonImmutable::now()->addDay());
        }

        $message = $r['total'] === 0
            ? 'SmartThings has no tags on this account.'
            : "SmartThings synced: {$r['total']} ".str('tag')->plural($r['total'])
                .(count($r['created']) ? ' ('.count($r['created']).' new: '.implode(', ', $r['created']).')' : '').'.';

        Inertia::flash('toast', ['type' => 'success', 'message' => $message]);

        return to_route('trackers.index');
    }

    /** "Sign in with SmartThings": off to SmartThings to log in and tap Allow. */
    public function connectSmartThings(Request $request): SymfonyRedirect
    {
        abort_unless(Connection::oauthConfigured(), 404);

        $state = Str::random(40);
        $request->session()->put('smartthings_oauth_state', $state);

        return redirect()->away(Connection::AUTHORIZE_URL.'?'.http_build_query([
            'client_id' => config('services.smartthings.client_id'),
            'response_type' => 'code',
            'scope' => Connection::SCOPES,
            'redirect_uri' => route('trackers.smartthings.callback'),
            'state' => $state,
        ], '', '&', PHP_QUERY_RFC3986));
    }

    /** SmartThings sends you back here after Allow (or Deny). */
    public function smartThingsCallback(Request $request, Connection $connection, TrackerSync $sync): RedirectResponse
    {
        $expected = $request->session()->pull('smartthings_oauth_state');

        if (! $expected || ! hash_equals($expected, (string) $request->query('state'))) {
            Inertia::flash('toast', ['type' => 'error', 'message' => 'That SmartThings sign-in link is old or wasn’t started here. Try again.']);

            return to_route('trackers.index');
        }

        if ($request->filled('error') || ! $request->filled('code')) {
            Inertia::flash('toast', ['type' => 'error', 'message' => $request->query('error') === 'access_denied'
                ? 'SmartThings wasn’t connected (you chose not to allow it).'
                : 'SmartThings didn’t finish the sign-in. Try again.']);

            return to_route('trackers.index');
        }

        try {
            $connection->connectWithCode((string) $request->query('code'), route('trackers.smartthings.callback'));
        } catch (RuntimeException $e) {
            Inertia::flash('toast', ['type' => 'error', 'message' => $e->getMessage()]);

            return to_route('trackers.index');
        }

        try {
            $token = $connection->token();
            $r = $token ? $sync->run($token) : null;
            $message = $r === null ? 'SmartThings connected.' : "SmartThings connected and synced {$r['total']} ".str('tag')->plural($r['total']).'. It stays connected and syncs every hour.';
        } catch (RuntimeException $e) {
            $message = 'SmartThings connected, but the first sync failed: '.$e->getMessage();
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => $message]);

        return to_route('trackers.index');
    }

    /** Forget the stored token now (the synced data stays). */
    public function disconnectSmartThings(Connection $connection): RedirectResponse
    {
        $connection->forget();
        Inertia::flash('toast', ['type' => 'success', 'message' => 'SmartThings disconnected. Synced readings are kept.']);

        return back();
    }

    /** Hide a tracker from lists, the dashboard and alerts (history is kept). */
    public function archive(Tracker $tracker): RedirectResponse
    {
        $tracker->forceFill(['archived_at' => now()])->save();
        Inertia::flash('toast', ['type' => 'success', 'message' => "“{$tracker->label}” archived."]);

        return to_route('trackers.index');
    }

    /** Let a deleted SmartThings tag come back on the next sync. */
    public function unignore(IgnoredSmartThingsTag $ignored): RedirectResponse
    {
        $ignored->delete();
        Inertia::flash('toast', ['type' => 'success', 'message' => "“{$ignored->label}” will be added again on the next SmartThings sync."]);

        return back();
    }

    public function restore(Tracker $tracker): RedirectResponse
    {
        $tracker->forceFill(['archived_at' => null, 'last_alert_level' => null])->save();
        Inertia::flash('toast', ['type' => 'success', 'message' => "“{$tracker->label}” is back on the trackers list."]);

        return back();
    }

    public function create(Request $request): Response
    {
        return Inertia::render('trackers/form', $this->formOptions() + [
            'tracker' => null,
            'presetItemId' => $request->integer('item') ?: null,
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $this->validated($request);
        $tracker = Tracker::create($data);

        if ($tracker->battery_opened_at) {
            $tracker->batteryChanges()->create([
                'opened_at' => $tracker->battery_opened_at->toDateString(),
                'user_id' => $request->user()?->id,
                'notes' => 'Initial battery',
            ]);
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Tracker added.']);

        return to_route('trackers.show', $tracker);
    }

    public function show(Tracker $tracker): Response
    {
        $tracker->load(['item:id,name,status', 'item.rentals' => fn ($q) => $q->active()->select('id', 'item_id', 'customer_name', 'rented_at', 'due_at', 'returned_at'), 'batteryChanges.user:id,name', 'readings' => fn ($q) => $q->limit(50)]);

        return Inertia::render('trackers/show', [
            'tracker' => $tracker,
            'notSeenDays' => (int) config('inventory.trackers.not_seen_days', 30),
            'syncedValidDays' => (int) config('inventory.trackers.synced_valid_days', 60),
        ]);
    }

    public function edit(Tracker $tracker): Response
    {
        return Inertia::render('trackers/form', $this->formOptions() + [
            'tracker' => $tracker,
            'presetItemId' => null,
        ]);
    }

    public function update(Request $request, Tracker $tracker): RedirectResponse
    {
        $data = $this->validated($request);
        $tracker->fill($data);

        // "Unlink from SmartThings": forget the device and its readings (a later sync would add it back).
        if ($request->boolean('unlink_smartthings')) {
            $tracker->forceFill([
                'smartthings_device_id' => null, 'smartthings_label' => null, 'synced_battery_level' => null,
                'synced_battery_at' => null, 'last_seen_at' => null, 'synced_at' => null,
            ]);
        }

        if ($tracker->isDirty(['battery_opened_at', 'battery_life_days', 'warn_days_before'])) {
            $tracker->last_alert_level = null;
            $tracker->last_alerted_at = null;
        }

        $tracker->save();

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Tracker saved.']);

        return to_route('trackers.show', $tracker);
    }

    public function destroy(Tracker $tracker): RedirectResponse
    {
        // A SmartThings tag: remember it (device ID + serial) so syncs don't bring it back.
        $fromSmartThings = $tracker->smartthings_device_id || ($tracker->identifier && $tracker->synced_at);

        if ($fromSmartThings) {
            IgnoredSmartThingsTag::create([
                'device_id' => $tracker->smartthings_device_id,
                'serial' => $tracker->identifier,
                'label' => $tracker->label,
            ]);
        }

        $tracker->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => $fromSmartThings
            ? 'Tracker deleted. SmartThings syncs won’t add it back (undo under Archived).'
            : 'Tracker deleted.']);

        return to_route('trackers.index');
    }

    /**
     * "I just put a new battery in" — logs it and restarts the countdown.
     */
    public function replaceBattery(Request $request, Tracker $tracker): RedirectResponse
    {
        $data = $request->validate([
            'opened_at' => ['required', 'date', 'before_or_equal:today'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $tracker->replaceBattery(Carbon::parse($data['opened_at']), $request->user()?->id, $data['notes'] ?? null);

        Inertia::flash('toast', ['type' => 'success', 'message' => "Battery logged for {$tracker->label}. Next due {$tracker->fresh()->battery_due_at}."]);

        return back();
    }

    /** @return array<string, mixed> */
    private function formOptions(): array
    {
        return [
            'items' => Item::active()->orderBy('name')->get(['id', 'name', 'sku']),
            'models' => Tracker::MODELS,
        ];
    }

    /** @return array<string, mixed> */
    private function validated(Request $request): array
    {
        return $request->validate([
            'label' => ['required', 'string', 'max:255'],
            'model' => ['required', 'string', 'max:50'],
            'identifier' => ['nullable', 'string', 'max:255'],
            'item_id' => ['nullable', Rule::exists('items', 'id')],
            'battery_type' => ['required', 'string', 'max:30'],
            'battery_opened_at' => ['nullable', 'date', 'before_or_equal:today'],
            'battery_life_days' => ['required', 'integer', 'min:1', 'max:3650'],
            'warn_days_before' => ['required', 'integer', 'min:0', 'max:365'],
            'notes' => ['nullable', 'string', 'max:5000'],
        ]);
    }
}
