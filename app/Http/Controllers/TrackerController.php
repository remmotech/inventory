<?php

namespace App\Http\Controllers;

use App\Models\Item;
use App\Models\Tracker;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

class TrackerController extends Controller
{
    public function index(Request $request): Response
    {
        $filters = $request->only(['search', 'level']);

        $trackers = Tracker::with('item:id,name')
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
            ->sortBy(fn (Tracker $t) => $t->days_left ?? PHP_INT_MIN)
            ->values();

        return Inertia::render('trackers/index', [
            'trackers' => $trackers,
            'filters' => $filters,
        ]);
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
        $tracker->load(['item:id,name', 'batteryChanges.user:id,name']);

        return Inertia::render('trackers/show', ['tracker' => $tracker]);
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
