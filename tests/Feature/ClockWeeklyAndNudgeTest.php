<?php

namespace Tests\Feature;

use App\Models\Message;
use App\Models\User;
use App\Services\Push\Pusher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Mockery;
use Tests\TestCase;

class ClockWeeklyAndNudgeTest extends TestCase
{
    use RefreshDatabase;

    private array $entries = [];

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'services.autotask.username' => 'api@example.com',
            'services.autotask.secret' => 'secret',
            'services.autotask.integration_code' => 'CODE',
            'services.autotask.zone_url' => 'https://webservices99.autotask.net/ATServicesRest/V1.0/',
        ]);
        $page = ['pageDetails' => ['nextPageUrl' => null]];
        Http::fake(fn ($r) => match (true) {
            str_contains($r->url(), 'Resources/query') => Http::response(['items' => [['id' => 1, 'email' => 'avi@example.com'], ['id' => 2, 'email' => 'baruch@example.com']], ...$page]),
            str_contains($r->url(), 'TimeEntries/query') => Http::response(['items' => $this->entries, ...$page]),
            default => Http::response(['items' => [], ...$page]),
        });
        Cache::put('clock:fresh', true, now()->addDay());
    }

    public function test_friday_posts_the_week_to_the_team_chat()
    {
        Carbon::setTestNow('2027-01-08 17:20:00'); // Fri 12:20 in New York
        $a = User::factory()->create(['name' => 'Avi', 'email' => 'avi@example.com']);
        $b = User::factory()->create(['name' => 'Baruch', 'email' => 'baruch@example.com']);
        $a->forceFill(['autotask_resource_id' => 1])->save();
        $b->forceFill(['autotask_resource_id' => 2])->save();

        $id = 0;

        foreach (['2027-01-04' => 8.4, '2027-01-05' => 7.3, '2027-01-06' => 9, '2027-01-07' => 6.4, '2027-01-08' => 2.8] as $d => $h) {
            $this->entries[] = ['id' => ++$id, 'resourceID' => 1, 'dateWorked' => "{$d}T00:00:00Z", 'hoursWorked' => $h, 'billingCodeID' => 3];
            $this->entries[] = ['id' => ++$id, 'resourceID' => 2, 'dateWorked' => "{$d}T00:00:00Z", 'hoursWorked' => $h / 2, 'billingCodeID' => 3];
        }

        $this->artisan('clock:weekly')->assertSuccessful();

        $m = Message::where('kind', 'clock_week')->sole();
        $this->assertNull($m->user_id);
        $this->assertSame('Jan 4 – Jan 8', $m->meta['week']);
        $this->assertSame('Avi', $m->meta['top']);
        $avi = $m->meta['people'][0];
        $this->assertSame(39.0, (float) $avi['target']); // 4 × 9 + 3
        $this->assertSame(86, $avi['percent']);           // 33.9 of 39 = 86.9, rounded down
        // Mon 93% Diamond, Tue 81% Gold, Wed 100% Diamond, Thu 71% Silver, Fri 93% Diamond.
        $this->assertSame(['silver' => 1, 'gold' => 1, 'diamond' => 3], $avi['levels']);
        $this->assertSame(['day' => 'Wednesday', 'percent' => 100], $avi['best']);
    }

    public function test_an_hour_before_the_end_under_silver_gets_one_nudge()
    {
        $u = User::factory()->create(['email' => 'avi@example.com']);
        $u->forceFill(['autotask_resource_id' => 1])->save();
        $this->entries = [['id' => 1, 'resourceID' => 1, 'dateWorked' => '2027-01-06T00:00:00Z', 'hoursWorked' => 4, 'billingCodeID' => 3]];
        $push = Mockery::mock(Pusher::class);
        $push->shouldReceive('configured')->andReturn(true);
        $push->shouldReceive('send')->once()->withArgs(fn ($to, $title, $body, $url) => $title === '2.3 h to Silver' && $url === '/tools/tickets');
        $this->app->instance(Pusher::class, $push);

        Carbon::setTestNow('2027-01-06 21:30:00'); // Wed 4:30pm: too early
        $this->artisan('clock:nudge')->assertSuccessful();
        Carbon::setTestNow('2027-01-06 22:05:00'); // 5:05pm: nudge
        $this->artisan('clock:nudge')->assertSuccessful();
        Carbon::setTestNow('2027-01-06 22:10:00'); // again: not twice
        $this->artisan('clock:nudge')->assertSuccessful();
    }
}
