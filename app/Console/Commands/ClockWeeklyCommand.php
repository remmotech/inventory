<?php

namespace App\Console\Commands;

use App\Events\ChatMessageSent;
use App\Models\Point;
use App\Models\User;
use App\Models\WorkDay;
use App\Services\Autotask\AutotaskClient;
use App\Services\Autotask\WorkClock;
use App\Services\Chat\Chat;
use Illuminate\Console\Command;
use Throwable;

/** Friday after work: the week on the Team clock, posted as a card in the team chat. */
class ClockWeeklyCommand extends Command
{
    protected $signature = 'clock:weekly {--dry-run : Show it without posting}';

    protected $description = 'Post the week on the Team clock to the team chat';

    public function handle(AutotaskClient $client, WorkClock $clock, Chat $chat): int
    {
        if (! $client->configured()) {
            return self::SUCCESS;
        }

        $today = WorkClock::today();
        $monday = $today->startOfWeek();
        $friday = $monday->addDays(4);

        try {
            $clock->refresh($monday, $today->min($friday), force: true);
        } catch (Throwable $e) {
            report($e);
        }

        $people = User::whereNotNull('autotask_resource_id')->orderBy('name')->get(['id', 'name'])->map(function (User $u) use ($monday, $friday) {
            $days = WorkDay::where('user_id', $u->id)->whereBetween('date', [$monday->toDateString(), $friday->toDateString()])->get();
            $target = 0.0;
            $levels = ['silver' => 0, 'gold' => 0, 'diamond' => 0];
            $best = null;

            for ($d = $monday; $d->lte($friday); $d = $d->addDay()) {
                $t = WorkClock::target($d, $u->id);
                $target += $t;
                $h = (float) ($days->first(fn ($w) => $w->date->isSameDay($d))?->hours ?? 0);
                $level = WorkClock::level($h, $d, $u->id);

                if ($level) {
                    $levels[$level]++;
                }

                $pct = WorkClock::percent($h, $d, $u->id);

                if ($pct !== null && ($best === null || $pct > $best['percent'])) {
                    $best = ['day' => $d->format('l'), 'percent' => $pct];
                }
            }

            $hours = round((float) $days->sum('hours'), 2);

            return [
                'name' => $u->name,
                'hours' => $hours,
                'billable' => round((float) $days->sum('billable_hours'), 2),
                'target' => round($target, 2),
                'percent' => $target > 0 ? (int) floor($hours / $target * 100) : null,
                'levels' => $levels,
                'best' => $best,
                // Remmies from Autotask time, tickets and the clock levels this week.
                'remmies' => (int) Point::where('user_id', $u->id)
                    ->where(fn ($q) => $q->where('reason', 'like', 'autotask_%')->orWhere('source_type', 'clock'))
                    ->whereBetween('created_at', [$monday->startOfDay()->utc(), $friday->endOfDay()->utc()])->sum('amount'),
            ];
        })->sortByDesc('percent')->values();

        if ($people->isEmpty()) {
            return self::SUCCESS;
        }

        $top = $people->first();
        $body = 'This week on the Team clock: '.$people->map(fn ($p) => "{$p['name']} ".($p['percent'] ?? 0).'%')->join(', ').'.';
        $meta = [
            'week' => $monday->format('M j').' – '.$friday->format('M j'),
            'people' => $people->all(),
            'top' => $top['percent'] ? $top['name'] : null,
        ];

        if ($this->option('dry-run')) {
            $this->line(json_encode($meta, JSON_PRETTY_PRINT));

            return self::SUCCESS;
        }

        $team = $chat->team();
        $note = $team->messages()->create(['user_id' => null, 'kind' => 'clock_week', 'body' => $body, 'meta' => $meta]);
        $team->forceFill(['last_message_at' => $note->created_at])->save();
        rescue(fn () => event(new ChatMessageSent($note, $team->type, $team->members()->pluck('users.id')->all())), report: false);
        $this->info($body);

        return self::SUCCESS;
    }
}
