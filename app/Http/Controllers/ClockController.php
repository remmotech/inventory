<?php

namespace App\Http\Controllers;

use App\Services\Autotask\AutotaskClient;
use App\Services\Autotask\WorkClock;
use App\Services\Points;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use Throwable;

/** The Clock: today's Autotask time for the team, and my past days. */
class ClockController extends Controller
{
    public function index(Request $request, AutotaskClient $client, WorkClock $clock): Response
    {
        $connected = $client->configured();
        $error = null;

        if ($connected) {
            try {
                $clock->refresh(); // today and yesterday, at most every 2 minutes
            } catch (Throwable $e) {
                report($e);
                $error = 'Couldn’t reach Autotask just now; showing the last numbers.';
            }
        }

        $today = WorkClock::today();
        $levels = collect(config('inventory.clock.levels'))
            ->map(fn ($at, $name) => ['name' => $name, 'at' => $at, 'points' => Points::value("clock_{$name}")])->values();

        $span = WorkClock::hoursOf($today);

        return Inertia::render('tools/team-clock', [
            'connected' => $connected,
            'error' => $error,
            'today' => $today->toDateString(),
            'target' => WorkClock::target($today),
            // Today's working hours (null on a day off), as moments the page counts against.
            'day' => $span ? ['start' => $span[0]->toIso8601String(), 'end' => $span[1]->toIso8601String()] : null,
            // Today off for everyone (e.g. Yom Tov), and what's coming up.
            'offToday' => WorkClock::dayOff($today)?->only(['label', 'ends_at']),
            'upcoming' => \App\Models\DayOff::whereNull('user_id')->whereDate('date', '>', $today->toDateString())
                ->orderBy('date')->limit(4)->get(['date', 'label', 'ends_at'])
                ->map(fn ($d) => ['date' => $d->date->toDateString(), 'label' => $d->label, 'ends_at' => $d->ends_at]),
            'schedule' => collect(config('inventory.clock.schedule'))->map(fn ($s, $d) => [
                'day' => ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][$d], 'start' => $s[0], 'end' => $s[1],
            ])->values(),
            'levels' => $levels,
            'board' => $connected ? $clock->board($today) : ['people' => []],
            'mine' => $connected ? $clock->history($request->user()) : [],
            'meId' => $request->user()->id,
        ]);
    }

    /** The phone's home-screen widget: my Team clock today and my Remmies. */
    public function widget(Request $request, AutotaskClient $client): \Illuminate\Http\JsonResponse
    {
        $me = $request->user();
        $clock = $client->configured() && $me->autotask_resource_id;
        $today = WorkClock::today();
        $hours = $clock ? (float) (\App\Models\WorkDay::where('user_id', $me->id)->whereDate('date', $today->toDateString())->value('hours') ?? 0) : 0.0;
        $target = $clock ? WorkClock::target($today, $me->id) : 0.0;

        return response()->json([
            'name' => $me->name,
            'clock' => (bool) ($clock && $target > 0),
            'percent' => $clock ? WorkClock::percent($hours, $today, $me->id) : null,
            'level' => $clock ? WorkClock::level($hours, $today, $me->id) : null,
            'hours' => $clock ? sprintf('%.1f of %.0f h', $hours, $target) : null,
            'remmies' => Points::balance($me),
        ]);
    }
}
