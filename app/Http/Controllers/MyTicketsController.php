<?php

namespace App\Http\Controllers;

use App\Services\Autotask\AutotaskClient;
use App\Services\Autotask\AutotaskException;
use App\Services\Autotask\AutotaskPoints;
use App\Services\Autotask\WorkClock;
use Carbon\CarbonImmutable;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Throwable;

/** Tools → My tickets: your open Autotask tickets, logging time on them, and changing status. */
class MyTicketsController extends Controller
{
    public function __construct(private AutotaskClient $client) {}

    public function index(Request $request, AutotaskPoints $people): Response
    {
        $me = $request->user();
        $connected = $this->client->configured();
        $tickets = [];
        $error = null;
        $statuses = [];
        $workTypes = [];

        if ($connected && $me->autotask_resource_id) {
            try {
                $closed = $people->closedStatuses();
                $statuses = Cache::remember('autotask:ticket-statuses', 3600, fn () => $this->client->picklist('Tickets', 'status'));
                $priorities = collect(Cache::remember('autotask:ticket-priorities', 3600, fn () => $this->client->picklist('Tickets', 'priority')))->pluck('label', 'value');
                $statusLabel = collect($statuses)->pluck('label', 'value');
                $raw = collect($this->client->ticketsFor((int) $me->autotask_resource_id, $closed));
                $companies = $raw->pluck('companyID')->filter()->unique()->values();
                $companyNames = $companies->isEmpty() ? collect() : collect($this->client->query('Companies', [
                    ['op' => 'in', 'field' => 'id', 'value' => $companies->all()],
                ], ['id', 'companyName']))->pluck('companyName', 'id');

                $tickets = $raw->map(fn ($t) => [
                    'id' => (int) $t['id'],
                    'number' => $t['ticketNumber'] ?? '',
                    'title' => $t['title'] ?? '',
                    'description' => mb_substr((string) ($t['description'] ?? ''), 0, 1500),
                    'status' => (string) ($t['status'] ?? ''),
                    'status_label' => $statusLabel[(string) ($t['status'] ?? '')] ?? '',
                    'priority' => $priorities[(string) ($t['priority'] ?? '')] ?? null,
                    'due' => $t['dueDateTime'] ?? null,
                    'company' => $companyNames[$t['companyID'] ?? 0] ?? null,
                    'last_activity' => $t['lastActivityDate'] ?? null,
                ])->sortBy(fn ($t) => $t['due'] ?? '9999')->values()->all();

                $workTypes = Cache::remember('autotask:work-types', 3600, fn () => collect($this->client->billingCodes())
                    // Work types (useType 1) when Autotask says which they are.
                    ->filter(fn ($c) => ! isset($c['useType']) || (int) $c['useType'] === 1)
                    ->map(fn ($c) => ['id' => (int) $c['id'], 'name' => ltrim((string) $c['name'], '*')])
                    ->sortBy('name')->values()->all());
                $statuses = collect($statuses)->reject(fn ($s) => in_array((int) $s['value'], $closed, true) && ! $this->isWaitingToComplete($s['label']))
                    ->sortBy('sortOrder')->values()->all();
            } catch (Throwable $e) {
                report($e);
                $error = 'Couldn’t load your tickets from Autotask just now.';
            }
        }

        return Inertia::render('tools/tickets', [
            'connected' => $connected,
            'matched' => (bool) $me->autotask_resource_id,
            'error' => $error,
            'tickets' => $tickets,
            'statuses' => $statuses,
            'workTypes' => $workTypes,
            'defaultWorkType' => collect($workTypes)->first(fn ($w) => strcasecmp($w['name'], (string) config('services.autotask.billable_work_types', 'Regular Support B')) === 0)['id'] ?? null,
            'timezone' => config('inventory.clock.timezone'),
        ]);
    }

    /** Only tickets assigned to you can be changed from here. */
    private function ensureMine(int $ticket, int $resourceId): void
    {
        $found = $this->client->query('Tickets', [
            ['op' => 'eq', 'field' => 'id', 'value' => $ticket],
            ['op' => 'eq', 'field' => 'assignedResourceID', 'value' => $resourceId],
        ], ['id']);

        abort_if($found === [], 403, 'That ticket isn’t assigned to you.');
    }

    private function isWaitingToComplete(string $label): bool
    {
        return stripos($label, 'waiting to complete') !== false;
    }

    /** Log time on one of my tickets. */
    public function logTime(Request $request, int $ticket, AutotaskPoints $points, WorkClock $clock): RedirectResponse
    {
        $me = $request->user();
        abort_unless($this->client->configured() && $me->autotask_resource_id, 403);

        $data = $request->validate([
            'date' => ['required', 'date', 'before_or_equal:tomorrow'],
            'start' => ['required', 'date_format:H:i'],
            'end' => ['required', 'date_format:H:i'],
            'work_type' => ['required', 'integer'],
            'summary' => ['required', 'string', 'max:8000'],
            'internal' => ['nullable', 'string', 'max:8000'],
        ]);

        $tz = config('inventory.clock.timezone');
        $start = CarbonImmutable::parse("{$data['date']} {$data['start']}", $tz);
        $end = CarbonImmutable::parse("{$data['date']} {$data['end']}", $tz);

        if ($end->lte($start)) {
            throw ValidationException::withMessages(['end' => 'The end has to be after the start.']);
        }

        if ($start->diffInMinutes($end) > 16 * 60) {
            throw ValidationException::withMessages(['end' => 'That’s more than 16 hours. Check the times.']);
        }

        try {
            $this->ensureMine($ticket, (int) $me->autotask_resource_id);
            $role = Cache::remember("autotask:role:{$me->autotask_resource_id}", 3600, fn () => $this->client->defaultRole((int) $me->autotask_resource_id));

            if (! $role) {
                throw ValidationException::withMessages(['work_type' => 'You have no service desk role in Autotask, so time can’t be logged. Ask an admin to add one.']);
            }

            $this->client->createTimeEntry([
                'ticketID' => $ticket,
                'resourceID' => (int) $me->autotask_resource_id,
                'roleID' => $role,
                'billingCodeID' => (int) $data['work_type'],
                'dateWorked' => $start->toDateString().'T00:00:00',
                'startDateTime' => $start->utc()->format('Y-m-d\TH:i:s\Z'),
                'endDateTime' => $end->utc()->format('Y-m-d\TH:i:s\Z'),
                'hoursWorked' => round($start->diffInMinutes($end) / 60, 2),
                'summaryNotes' => $data['summary'],
                'internalNotes' => $data['internal'] ?? null,
            ]);
        } catch (AutotaskException $e) {
            throw ValidationException::withMessages(['summary' => 'Autotask said no: '.$e->getMessage()]);
        }

        // The clock and Remmies pick it up right away (not at the next half hour).
        dispatch(function () use ($points, $clock, $start) {
            try {
                $points->run();
                $clock->refresh(WorkClock::today()->min($start->startOfDay()), WorkClock::today(), force: true);
            } catch (Throwable $e) {
                report($e);
            }
        })->afterResponse();

        $h = round($start->diffInMinutes($end) / 60, 2);
        Inertia::flash('toast', ['type' => 'success', 'message' => "Logged {$h} h in Autotask."]);

        return back();
    }

    /** Change one of my tickets' status. */
    public function status(Request $request, int $ticket): RedirectResponse
    {
        abort_unless($this->client->configured() && $request->user()->autotask_resource_id, 403);
        $status = $request->validate(['status' => ['required', 'integer']])['status'];

        try {
            $this->ensureMine($ticket, (int) $request->user()->autotask_resource_id);
            $this->client->updateTicket($ticket, ['status' => (int) $status]);
        } catch (AutotaskException $e) {
            throw ValidationException::withMessages(['status' => 'Autotask said no: '.$e->getMessage()]);
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Status changed in Autotask.']);

        return back();
    }
}
