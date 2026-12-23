<?php

namespace Tests\Feature;

use App\Models\Point;
use App\Models\User;
use App\Models\WorkDay;
use App\Services\Autotask\WorkClock;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class TeamClockTest extends TestCase
{
    use RefreshDatabase;

    private const ZONE = 'https://webservices99.autotask.net/ATServicesRest/V1.0/';

    private array $entries = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Carbon::setTestNow('2026-12-23 17:00:00'); // Wed, noon in New York
        config([
            'services.autotask.username' => 'api@example.com',
            'services.autotask.secret' => 'secret',
            'services.autotask.integration_code' => 'CODE',
            'services.autotask.zone_url' => self::ZONE,
        ]);
        Http::preventStrayRequests();
        Http::fake(function ($request) {
            $page = ['pageDetails' => ['nextPageUrl' => null]];

            return match (true) {
                str_contains($request->url(), 'Resources/query') => Http::response(['items' => [['id' => 29682, 'email' => 'ssherman@remmotech.com']], ...$page]),
                str_contains($request->url(), 'TimeEntries/query') => Http::response(['items' => $this->entries, ...$page]),
                str_contains($request->url(), 'BillingCodes/query') => Http::response(['items' => [['id' => 1, 'name' => '*Regular Support B'], ['id' => 3, 'name' => 'Other NB']], ...$page]),
                default => Http::response(['items' => [], ...$page]),
            };
        });
    }

    public function test_the_working_day_by_weekday()
    {
        $this->assertSame(9.0, WorkClock::target(CarbonImmutable::parse('2026-12-21', 'America/New_York'))); // Mon
        $this->assertSame(9.0, WorkClock::target(CarbonImmutable::parse('2026-12-24', 'America/New_York'))); // Thu
        $this->assertSame(3.0, WorkClock::target(CarbonImmutable::parse('2026-12-25', 'America/New_York'))); // Fri 9–12
        $this->assertSame(0.0, WorkClock::target(CarbonImmutable::parse('2026-12-26', 'America/New_York'))); // Sat
        $this->assertSame(0.0, WorkClock::target(CarbonImmutable::parse('2026-12-27', 'America/New_York'))); // Sun

        $fri = CarbonImmutable::parse('2026-12-25', 'America/New_York');
        $this->assertSame('diamond', WorkClock::level(2.7, $fri)); // 90% of 3 h
        $this->assertSame('silver', WorkClock::level(6.3, CarbonImmutable::parse('2026-12-23', 'America/New_York')));
        $this->assertNull(WorkClock::level(5, CarbonImmutable::parse('2026-12-26', 'America/New_York')));
    }

    public function test_the_board_counts_todays_time_and_levels_pay_once_topped_up()
    {
        $me = User::factory()->create(['email' => 'ssherman@remmotech.com', 'autotask_resource_id' => 29682]);

        $this->entries = [
            ['id' => 1, 'resourceID' => 29682, 'dateWorked' => '2026-12-23T00:00:00Z', 'hoursWorked' => 5, 'billingCodeID' => 1],
            ['id' => 2, 'resourceID' => 29682, 'dateWorked' => '2026-12-23T00:00:00Z', 'hoursWorked' => 1.5, 'billingCodeID' => 3],
            ['id' => 3, 'resourceID' => 29682, 'dateWorked' => '2026-12-22T00:00:00Z', 'hoursWorked' => 8.5, 'billingCodeID' => 1], // yesterday: not back-paid
        ];

        $this->actingAs($me)->get('/tools/team-clock')->assertOk()->assertInertia(fn ($page) => $page
            ->component('tools/team-clock')
            ->where('target', 9)
            ->where('board.people.0.hours', 6.5)
            ->where('board.people.0.billable', 5)
            ->where('board.people.0.percent', 72)
            ->where('board.people.0.level', 'silver')
            ->where('board.people.0.before.day', 'Tue')
            ->where('board.people.0.before.percent', 94)
            ->where('mine.0.points', 2)
            ->where('mine.1.points', 0));

        $this->assertSame(2, (int) Point::where('user_id', $me->id)->where('source_type', 'clock')->sum('amount'));

        // More time comes in: Gold tops the day up to 4 in all, then nothing again.
        $this->entries[] = ['id' => 4, 'resourceID' => 29682, 'dateWorked' => '2026-12-23T00:00:00Z', 'hoursWorked' => 1, 'billingCodeID' => 1];
        Cache::forget('clock:fresh');
        $this->actingAs($me)->get('/tools/team-clock')->assertOk();
        Cache::forget('clock:fresh');
        $this->actingAs($me)->get('/tools/team-clock')->assertOk();

        $this->assertSame(4, (int) Point::where('user_id', $me->id)->where('source_type', 'clock')->sum('amount'));
        $this->assertSame(7.5, WorkDay::where('user_id', $me->id)->where('date', '2026-12-23')->value('hours'));
    }

    public function test_without_autotask_the_page_says_so()
    {
        config(['services.autotask.username' => null]);

        $this->actingAs(User::factory()->create())->get('/tools/team-clock')->assertOk()
            ->assertInertia(fn ($page) => $page->where('connected', false)->where('board.people', []));
    }

    public function test_the_phone_widget_gets_my_clock_and_remmies()
    {
        $me = User::factory()->create(['email' => 'ssherman@remmotech.com', 'autotask_resource_id' => 29682]);
        $me->forceFill(['autotask_resource_id' => 29682])->save();
        \App\Models\WorkDay::create(['user_id' => $me->id, 'date' => '2026-12-23', 'hours' => 6.5, 'billable_hours' => 5]);
        \App\Services\Points::award($me, 12, 'task_done', 'message', 1);

        $this->actingAs($me)->getJson('/me/widget')->assertOk()
            ->assertJson(['clock' => true, 'percent' => 72, 'level' => 'silver', 'hours' => '6.5 of 9 h', 'remmies' => 12]);

        // Not on Autotask: just the Remmies.
        $this->actingAs(User::factory()->create())->getJson('/me/widget')->assertJson(['clock' => false, 'percent' => null, 'remmies' => 0]);
    }
}
