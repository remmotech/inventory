<?php

namespace App\Services\Autotask;

use App\Models\Setting;
use App\Models\User;
use App\Services\Points;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Gold points for work done in Autotask:
 *  - every time entry on a ticket, per half hour: 5 for billable work (Regular Support B),
 *    3 for minimum service charge work (Regular Support NB; at least 3 even under half an
 *    hour) and 3 for any other work type (admins can change the amounts)
 *  - a ticket assigned to you moving past "Waiting To Complete" (done, as far as you're
 *    concerned): a bonus, once per ticket
 *
 * Team members are matched to Autotask by email. Only work from when this started counting
 * is rewarded, never the whole history, and each entry or ticket pays once.
 */
class AutotaskPoints
{
    /** Re-read a little before the last check, in case Autotask saved something late. */
    private const OVERLAP_MINUTES = 30;

    public function __construct(private AutotaskClient $client) {}

    /** @return array{matched: int, entries: int, tickets: int, points: int} */
    public function run(): array
    {
        $result = ['matched' => 0, 'entries' => 0, 'tickets' => 0, 'points' => 0];

        if (! $this->client->configured()) {
            return $result;
        }

        $people = $this->matchPeople();
        $result['matched'] = $people->count();
        $now = CarbonImmutable::now();
        // The first run counts today's work, not everything before it.
        $since = CarbonImmutable::parse(Setting::get('autotask_points_checked_at') ?? $now->startOfDay()->toIso8601String())
            ->subMinutes(self::OVERLAP_MINUTES);

        if ($people->isNotEmpty()) {
            [$entries, $p1] = $this->timeEntries($people, $since);
            [$tickets, $p2] = $this->closedTickets($people, $since);
            $result = [...$result, 'entries' => $entries, 'tickets' => $tickets, 'points' => $p1 + $p2];
        }

        Setting::put('autotask_points_checked_at', $now->toIso8601String());

        return $result;
    }

    /**
     * App users who are Autotask resources (same email).
     *
     * @return Collection<int, User> keyed by Autotask resource id
     */
    public function matchPeople(): Collection
    {
        $resources = collect($this->client->query('Resources', [
            ['op' => 'eq', 'field' => 'isActive', 'value' => true],
        ], ['id', 'email']))->filter(fn ($r) => filled($r['email'] ?? null))
            ->mapWithKeys(fn ($r) => [mb_strtolower(trim($r['email'])) => (int) $r['id']]);

        $matched = collect();

        foreach (User::all() as $user) {
            $id = $resources[mb_strtolower($user->email)] ?? null;

            if ($user->autotask_resource_id !== $id) {
                $user->forceFill(['autotask_resource_id' => $id])->saveQuietly();
            }

            if ($id) {
                $matched[$id] = $user;
            }
        }

        return $matched;
    }

    /**
     * @param  Collection<int, User>  $people
     * @return array{0: int, 1: int} entries rewarded, points
     */
    private function timeEntries(Collection $people, CarbonImmutable $since): array
    {
        $entries = $this->client->query('TimeEntries', [
            ['op' => 'gte', 'field' => 'createDateTime', 'value' => $since->toIso8601String()],
            ['op' => 'in', 'field' => 'resourceID', 'value' => $people->keys()->all()],
        ], ['id', 'resourceID', 'ticketID', 'hoursWorked', 'billingCodeID']);

        $types = $this->workTypes(collect($entries)->pluck('billingCodeID')->filter()->unique()->values()->all());
        $billable = $this->names('billable_work_types', 'Regular Support B');
        $minimum = $this->names('minimum_work_types', 'Regular Support NB');
        $count = 0;
        $points = 0;

        foreach ($entries as $e) {
            $user = $people[(int) ($e['resourceID'] ?? 0)] ?? null;
            $hours = (float) ($e['hoursWorked'] ?? 0);

            if (! $user || $hours <= 0) {
                continue;
            }

            $type = $types[(int) ($e['billingCodeID'] ?? 0)] ?? 'Work';
            $kind = match (true) {
                in_array($this->plain($type), $billable, true) => 'autotask_billable',
                in_array($this->plain($type), $minimum, true) => 'autotask_minimum',
                default => 'autotask_other',
            };
            $perHalfHour = Points::value($kind);
            $amount = (int) round($hours * 2 * $perHalfHour);

            // A minimum service charge is billed in full however short the work: so are the points.
            if ($kind === 'autotask_minimum') {
                $amount = max($amount, $perHalfHour);
            }

            if ($amount < 1) {
                continue; // a few minutes: nothing yet
            }

            $note = rtrim(rtrim(number_format($hours, 2), '0'), '.').' h '.ltrim($type, '* ');

            if (Points::award($user, $amount, 'autotask_time', 'autotask_time', (int) $e['id'], $note)) {
                $count++;
                $points += $amount;
            }
        }

        return [$count, $points];
    }

    /**
     * @param  Collection<int, User>  $people
     * @return array{0: int, 1: int} tickets rewarded, points
     */
    private function closedTickets(Collection $people, CarbonImmutable $since): array
    {
        $closed = $this->closedStatuses();
        $amount = Points::value('autotask_ticket');

        if (! $closed || $amount < 1) {
            return [0, 0];
        }

        $tickets = $this->client->query('Tickets', [
            ['op' => 'gte', 'field' => 'lastTrackedModificationDateTime', 'value' => $since->toIso8601String()],
            ['op' => 'in', 'field' => 'status', 'value' => $closed],
            ['op' => 'in', 'field' => 'assignedResourceID', 'value' => $people->keys()->all()],
        ], ['id', 'ticketNumber', 'assignedResourceID', 'status']);
        $count = 0;

        foreach ($tickets as $t) {
            $user = $people[(int) ($t['assignedResourceID'] ?? 0)] ?? null;

            if ($user && Points::award($user, $amount, 'autotask_ticket', 'autotask_ticket', (int) $t['id'], 'Closed '.($t['ticketNumber'] ?? 'a ticket'))) {
                $count++;
            }
        }

        return [$count, $count * $amount];
    }

    /**
     * Ticket statuses after "Waiting To Complete" in Autotask's own order (Complete, and any
     * your company added after it), unless AUTOTASK_CLOSED_STATUSES lists them.
     *
     * @return list<int>
     */
    public function closedStatuses(): array
    {
        if ($set = config('services.autotask.closed_statuses')) {
            return array_values(array_map('intval', array_filter(explode(',', $set))));
        }

        $list = collect($this->client->picklist('Tickets', 'status'))->sortBy('sortOrder')->values();
        $at = $list->search(fn ($s) => $this->plain($s['label']) === 'waiting to complete');

        if ($at === false) {
            return [5]; // Autotask's built-in "Complete"
        }

        return $list->slice($at + 1)->pluck('value')->map(fn ($v) => (int) $v)->values()->all();
    }

    /** @return array<int, string> billing code id => name */
    private function workTypes(array $ids): array
    {
        if (! $ids) {
            return [];
        }

        return collect($this->client->query('BillingCodes', [
            ['op' => 'in', 'field' => 'id', 'value' => $ids],
        ], ['id', 'name']))->mapWithKeys(fn ($c) => [(int) $c['id'] => (string) ($c['name'] ?? '')])->all();
    }

    /** @return list<string> */
    private function names(string $setting, string $default): array
    {
        return array_map(fn ($n) => $this->plain($n), explode(',', (string) config("services.autotask.{$setting}", $default)));
    }

    /** "*Regular Support B" → "regular support b". */
    private function plain(string $name): string
    {
        return mb_strtolower(trim(preg_replace('/\s+/', ' ', ltrim(trim($name), '*')) ?? ''));
    }
}
