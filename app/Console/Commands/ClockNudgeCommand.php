<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Models\WorkDay;
use App\Services\Autotask\AutotaskClient;
use App\Services\Autotask\WorkClock;
use App\Services\Push\Pusher;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * An hour before the end of someone's working day, if they're under Silver: a nudge on
 * their phone to log their time (it's often just not logged yet). Once a day at most.
 */
class ClockNudgeCommand extends Command
{
    protected $signature = 'clock:nudge';

    protected $description = 'Remind people under Silver, an hour before their day ends, to log their Autotask time';

    public function handle(AutotaskClient $client, WorkClock $clock, Pusher $push): int
    {
        if (! $client->configured() || ! $push->configured()) {
            return self::SUCCESS;
        }

        $today = WorkClock::today();
        $now = now();
        $due = User::whereNotNull('autotask_resource_id')->get()->filter(function (User $u) use ($today, $now) {
            $span = WorkClock::hoursOf($today, $u->id);

            // In the quarter hour that starts an hour before the end.
            return $span && $now->gte($span[1]->subHour()) && $now->lt($span[1]->subMinutes(45))
                && in_array('clock_nudge', $u->pushAlertKinds(), true);
        });

        if ($due->isEmpty()) {
            return self::SUCCESS;
        }

        try {
            $clock->refresh($today, $today, force: true);
        } catch (Throwable $e) {
            report($e);
        }

        $silver = (int) config('inventory.clock.levels.silver', 70);
        $sent = 0;

        foreach ($due as $u) {
            $hours = (float) (WorkDay::where('user_id', $u->id)->whereDate('date', $today->toDateString())->value('hours') ?? 0);
            $target = WorkClock::target($today, $u->id);
            $need = round($target * $silver / 100 - $hours, 2);

            if ($need <= 0 || ! Cache::add("clock:nudged:{$u->id}:{$today->toDateString()}", true, now()->addDay())) {
                continue;
            }

            $push->send([$u], sprintf('%.1f h to Silver', $need), 'An hour left today. Log your Autotask time so it counts. Tap for your tickets.', '/tools/tickets');
            $sent++;
        }

        $this->info("Nudged {$sent}.");

        return self::SUCCESS;
    }
}
