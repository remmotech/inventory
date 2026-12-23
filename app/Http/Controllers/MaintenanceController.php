<?php

namespace App\Http\Controllers;

use App\Models\Item;
use App\Models\MaintenanceLog;
use App\Models\MaintenanceTask;
use App\Services\Points;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/** Maintenance: repeating checks, what's due, and marking them done (worth Remmies). */
class MaintenanceController extends Controller
{
    public const UNITS = ['days' => 1, 'weeks' => 7, 'months' => 30, 'years' => 365];

    public function index(): Response
    {
        return Inertia::render('maintenance/index', [
            'tasks' => MaintenanceTask::with(['item:id,name', 'doneBy:id,name'])->orderBy('next_due')->get()->map(fn ($t) => self::row($t)),
            'items' => Item::query()->whereNull('archived_at')->orderBy('name')->get(['id', 'name']),
            'recent' => MaintenanceLog::with(['user:id,name'])->join('maintenance_tasks', 'maintenance_tasks.id', '=', 'maintenance_logs.maintenance_task_id')
                ->latest('done_at')->limit(15)->get(['maintenance_logs.*', 'maintenance_tasks.title'])
                ->map(fn ($l) => ['id' => $l->id, 'title' => $l->title, 'note' => $l->note, 'at' => $l->done_at->toIso8601String(), 'by' => $l->user?->name]),
            'points' => Points::value('maintenance_done'),
        ]);
    }

    /** @return array<string, mixed> */
    public static function row(MaintenanceTask $t): array
    {
        return [
            'id' => $t->id,
            'title' => $t->title,
            'notes' => $t->notes,
            'every_days' => $t->every_days,
            'next_due' => $t->next_due->toDateString(),
            'status' => $t->status,
            'item' => $t->item ? ['id' => $t->item->id, 'name' => $t->item->name] : null,
            'last_done_at' => $t->last_done_at?->toIso8601String(),
            'last_done_by' => $t->doneBy?->name,
        ];
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $this->validated($request);
        MaintenanceTask::create($data);
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Maintenance check added.']);

        return back();
    }

    public function update(Request $request, MaintenanceTask $task): RedirectResponse
    {
        $task->update($this->validated($request));
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Saved.']);

        return back();
    }

    public function destroy(MaintenanceTask $task): RedirectResponse
    {
        $task->delete();
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Removed.']);

        return back();
    }

    /** Done: logged, the next one is set from today, and Remmies for whoever did it. */
    public function done(Request $request, MaintenanceTask $task): RedirectResponse
    {
        $note = $request->validate(['note' => ['nullable', 'string', 'max:1000']])['note'] ?? null;
        $me = $request->user();
        $wasDue = $task->status !== 'ok';

        $log = DB::transaction(function () use ($task, $note, $me) {
            $log = $task->logs()->create(['user_id' => $me->id, 'done_at' => now(), 'note' => $note]);
            $task->forceFill([
                'last_done_at' => now(),
                'last_done_by' => $me->id,
                'next_due' => today()->addDays($task->every_days),
                'alerted_at' => null,
            ])->save();

            return $log;
        });

        // Remmies only for checks that were due (or due soon), not for ticking one off early again and again.
        $got = $wasDue && Points::award($me, Points::value('maintenance_done'), 'maintenance_done', 'maintenance', $log->id, $task->title);

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Done. Next one '.$task->next_due->format('M j').'.']);

        return back();
    }

    /** @return array<string, mixed> */
    private function validated(Request $request): array
    {
        $d = $request->validate([
            'title' => ['required', 'string', 'max:160'],
            'item_id' => ['nullable', Rule::exists('items', 'id')],
            'every' => ['required', 'integer', 'min:1', 'max:120'],
            'unit' => ['required', Rule::in(array_keys(self::UNITS))],
            'next_due' => ['required', 'date'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ]);

        return [
            'title' => $d['title'],
            'item_id' => $d['item_id'] ?? null,
            'every_days' => min(3650, $d['every'] * self::UNITS[$d['unit']]),
            'next_due' => $d['next_due'],
            'notes' => $d['notes'] ?? null,
        ];
    }
}
