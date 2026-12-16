<?php

namespace App\Http\Controllers;

use App\Models\Item;
use App\Models\Tracker;
use App\Services\SmartThings\TrackerSync;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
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

    public function index(Request $request): Response
    {
        $filters = $request->only(['search', 'level']);

        $trackers = Tracker::with(['item:id,name,status', 'item.rentals' => fn ($q) => $q->active()->select('id', 'item_id', 'customer_name', 'rented_at', 'due_at', 'returned_at')])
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
            'smartthings' => [
                'lastSync' => Cache::get('smartthings-last-sync'),
                'notSeenDays' => (int) config('inventory.trackers.not_seen_days', 30),
            ],
        ]);
    }

    /**
     * "Sync SmartThings": paste a token (valid 24 h), we pull every SmartTag once.
     * The token isn't stored or logged.
     */
    public function syncSmartThings(Request $request, TrackerSync $sync): RedirectResponse
    {
        $token = trim((string) $request->validate([
            'token' => ['required', 'string', 'min:20', 'max:200', 'regex:/^[A-Za-z0-9._~+\/=-]+$/'],
        ], [
            'token.regex' => 'That doesn’t look like a SmartThings token — paste just the token, without “Bearer”.',
        ])['token']);

        try {
            $r = $sync->run($token);
        } catch (RuntimeException $e) {
            return back()->withErrors(['token' => $e->getMessage()]);
        }

        $message = $r['total'] === 0
            ? 'SmartThings has no tags on this account.'
            : "SmartThings synced: {$r['total']} ".str('tag')->plural($r['total'])
                .(count($r['created']) ? ' ('.count($r['created']).' new: '.implode(', ', $r['created']).')' : '').'.';

        Inertia::flash('toast', ['type' => 'success', 'message' => $message]);

        return to_route('trackers.index');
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
        $tracker->load(['item:id,name,status', 'item.rentals' => fn ($q) => $q->active()->select('id', 'item_id', 'customer_name', 'rented_at', 'due_at', 'returned_at'), 'batteryChanges.user:id,name']);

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
        $tracker->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Tracker deleted.']);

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
            'items' => Item::orderBy('name')->get(['id', 'name', 'sku']),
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
