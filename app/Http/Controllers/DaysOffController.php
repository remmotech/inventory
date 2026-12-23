<?php

namespace App\Http\Controllers;

use App\Models\DayOff;
use App\Models\User;
use App\Services\Autotask\WorkClock;
use Carbon\CarbonImmutable;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/** Admin → Days off: days the Team clock skips (Yom Tov, personal days) or cuts short (Erev Yom Tov). */
class DaysOffController extends Controller
{
    public function index(): Response
    {
        $from = WorkClock::today()->subDays(30)->toDateString();

        return Inertia::render('admin/days-off', [
            'days' => DayOff::with('user:id,name')->whereDate('date', '>=', $from)->orderBy('date')->get()
                ->map(fn (DayOff $d) => [
                    'id' => $d->id,
                    'date' => $d->date->toDateString(),
                    'label' => $d->label,
                    'ends_at' => $d->ends_at,
                    'who' => $d->user?->name,
                ]),
            'people' => User::whereNotNull('autotask_resource_id')->orWhere('is_admin', true)->orderBy('name')->get(['id', 'name']),
            'today' => WorkClock::today()->toDateString(),
            'yomTovYears' => function_exists('jewishtojd') ? [WorkClock::today()->year, WorkClock::today()->year + 1] : [],
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'from' => ['required', 'date'],
            'to' => ['nullable', 'date', 'after_or_equal:from'],
            'label' => ['required', 'string', 'max:80'],
            'user_id' => ['nullable', Rule::exists('users', 'id')],
            'ends_at' => ['nullable', 'date_format:H:i'],
        ]);
        $from = CarbonImmutable::parse($data['from']);
        $to = CarbonImmutable::parse($data['to'] ?? $data['from']);
        abort_if($from->diffInDays($to) > 60, 422, 'At most 60 days at a time.');

        $n = 0;

        for ($d = $from; $d->lte($to); $d = $d->addDay()) {
            DayOff::updateOrCreate(
                ['date' => $d->toDateString(), 'user_id' => $data['user_id'] ?? null],
                ['label' => $data['label'], 'ends_at' => $data['ends_at'] ?? null],
            );
            $n++;
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => $n === 1 ? 'Day added.' : "{$n} days added."]);

        return back();
    }

    public function destroy(DayOff $dayOff): RedirectResponse
    {
        $dayOff->delete();
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Removed.']);

        return back();
    }

    /** Add Yom Tov (outside Eretz Yisroel) for a year, with Erev Yom Tov as short days. */
    public function yomTov(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'year' => ['required', 'integer', 'between:2020,2100'],
            'erev_ends_at' => ['required', 'date_format:H:i'],
        ]);
        abort_unless(function_exists('jewishtojd'), 422, 'The server’s PHP doesn’t have the calendar extension.');

        $added = 0;

        foreach (self::yomTovDays((int) $data['year']) as [$date, $label, $erev]) {
            $made = DayOff::firstOrCreate(
                ['date' => $date, 'user_id' => null],
                ['label' => $label, 'ends_at' => $erev ? $data['erev_ends_at'] : null],
            );
            $added += $made->wasRecentlyCreated ? 1 : 0;
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => $added ? "Added {$added} Yom Tov and Erev Yom Tov days for {$data['year']}." : 'They were all there already.']);

        return back();
    }

    /**
     * Yom Tov days (2 days, as outside Eretz Yisroel) and their Erev days in a Gregorian year.
     *
     * @return list<array{0: string, 1: string, 2: bool}> [date, label, is erev (short day)]
     */
    public static function yomTovDays(int $year): array
    {
        // Hebrew months in PHP's calendar: 1 Tishrei, 8 Nisan, 10 Sivan, 13 Elul.
        $spring = $year + 3760; // Nisan and Sivan of this Gregorian year
        $fall = $year + 3761;   // Tishrei of this Gregorian year
        $list = [
            [8, 14, $spring, 'Erev Pesach', true],
            [8, 15, $spring, 'Pesach', false],
            [8, 16, $spring, 'Pesach', false],
            [8, 20, $spring, 'Erev Shevi’i shel Pesach', true],
            [8, 21, $spring, 'Shevi’i shel Pesach', false],
            [8, 22, $spring, 'Acharon shel Pesach', false],
            [10, 5, $spring, 'Erev Shavuos', true],
            [10, 6, $spring, 'Shavuos', false],
            [10, 7, $spring, 'Shavuos', false],
            [13, 29, $fall - 1, 'Erev Rosh Hashanah', true],
            [1, 1, $fall, 'Rosh Hashanah', false],
            [1, 2, $fall, 'Rosh Hashanah', false],
            [1, 9, $fall, 'Erev Yom Kippur', true],
            [1, 10, $fall, 'Yom Kippur', false],
            [1, 14, $fall, 'Erev Sukkos', true],
            [1, 15, $fall, 'Sukkos', false],
            [1, 16, $fall, 'Sukkos', false],
            [1, 21, $fall, 'Hoshana Rabbah', true],
            [1, 22, $fall, 'Shemini Atzeres', false],
            [1, 23, $fall, 'Simchas Torah', false],
        ];

        return array_map(function ($h) {
            [$m, $d, $y] = array_map('intval', explode('/', jdtogregorian(jewishtojd($h[0], $h[1], $h[2]))));

            return [sprintf('%04d-%02d-%02d', $y, $m, $d), $h[3], $h[4]];
        }, $list);
    }
}
