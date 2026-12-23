<?php

namespace Tests\Feature;

use App\Models\Point;
use App\Models\Setting;
use App\Models\User;
use App\Services\Points;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class AutotaskPointsTest extends TestCase
{
    use RefreshDatabase;

    private const ZONE = 'https://webservices99.autotask.net/ATServicesRest/V1.0/';

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Carbon::setTestNow('2026-12-23 12:00:00');
        config([
            'services.autotask.username' => 'api@example.com',
            'services.autotask.secret' => 'secret',
            'services.autotask.integration_code' => 'CODE',
            'services.autotask.zone_url' => self::ZONE,
        ]);
        Http::preventStrayRequests();
    }

    private function fake(array $entries, array $tickets): void
    {
        Http::fake([
            self::ZONE.'Resources/query' => Http::response(['items' => [
                ['id' => 29682, 'email' => 'SSherman@remmotech.com'],
                ['id' => 30000, 'email' => 'someone@else.com'],
            ], 'pageDetails' => ['nextPageUrl' => null]]),
            self::ZONE.'TimeEntries/query' => Http::response(['items' => $entries, 'pageDetails' => ['nextPageUrl' => null]]),
            self::ZONE.'BillingCodes/query' => Http::response(['items' => [
                ['id' => 1, 'name' => '*Regular Support B'],
                ['id' => 2, 'name' => 'Regular Support NB'],
                ['id' => 3, 'name' => 'Testing and Research NB'],
            ], 'pageDetails' => ['nextPageUrl' => null]]),
            self::ZONE.'Tickets/entityInformation/fields' => Http::response(['fields' => [[
                'name' => 'status',
                'picklistValues' => [
                    ['value' => '1', 'label' => 'New', 'sortOrder' => 1, 'isActive' => true],
                    ['value' => '8', 'label' => 'In Progress', 'sortOrder' => 3, 'isActive' => true],
                    ['value' => '17', 'label' => 'Waiting To Complete', 'sortOrder' => 6, 'isActive' => true],
                    ['value' => '5', 'label' => 'Complete', 'sortOrder' => 7, 'isActive' => true],
                    ['value' => '20', 'label' => 'Billing On Hold', 'sortOrder' => 10, 'isActive' => true],
                ],
            ]]]),
            self::ZONE.'Tickets/query' => Http::response(['items' => $tickets, 'pageDetails' => ['nextPageUrl' => null]]),
        ]);
    }

    public function test_time_entries_and_closed_tickets_earn_points_once()
    {
        $shiya = User::factory()->create(['email' => 'ssherman@remmotech.com']);
        $other = User::factory()->create(['email' => 'nobody@remmotech.com']);

        $this->fake([
            ['id' => 900, 'resourceID' => 29682, 'ticketID' => 1, 'hoursWorked' => 1.5, 'billingCodeID' => 1],  // billable: 3 half hours × 5 = 15
            ['id' => 901, 'resourceID' => 29682, 'ticketID' => 1, 'hoursWorked' => 1, 'billingCodeID' => 3],    // other: 2 × 3 = 6
            ['id' => 902, 'resourceID' => 29682, 'ticketID' => 2, 'hoursWorked' => 0.1, 'billingCodeID' => 2],  // minimum charge, 6 minutes: still 3
            ['id' => 903, 'resourceID' => 29682, 'ticketID' => 2, 'hoursWorked' => 0.05, 'billingCodeID' => 3], // other, 3 minutes: 0
            ['id' => 904, 'resourceID' => 30000, 'ticketID' => 2, 'hoursWorked' => 3, 'billingCodeID' => 1],    // not on the team
        ], [
            ['id' => 77, 'ticketNumber' => 'T20261217.0010', 'assignedResourceID' => 29682, 'status' => 5],
        ]);

        $this->artisan('autotask:points')->expectsOutputToContain('Matched 1 people; 3 time entries and 1 tickets rewarded (32 points).')->assertSuccessful();
        $this->assertSame(29682, $shiya->fresh()->autotask_resource_id);
        $this->assertNull($other->fresh()->autotask_resource_id);
        $this->assertSame(15 + 6 + 3 + 8, Points::earned($shiya));
        $this->assertSame('1.5 h Regular Support B', Point::where('source_id', 900)->value('note'));
        $this->assertSame('Closed T20261217.0010', Point::where('reason', 'autotask_ticket')->value('note'));

        // Only statuses after Waiting To Complete count as done.
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), 'Tickets/query')
            && collect($r['filter'])->firstWhere('field', 'status')['value'] === [5, 20]);
        // The first run only looks at today's work (minus a small overlap).
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), 'TimeEntries/query')
            && str_starts_with(collect($r['filter'])->firstWhere('field', 'createDateTime')['value'] ?? '', '2026-12-22T23:30'));

        // Again: nothing paid twice; the next check starts from the last one.
        Carbon::setTestNow('2026-12-23 12:30:00');
        $this->artisan('autotask:points')->expectsOutputToContain('0 time entries and 0 tickets rewarded');
        $this->assertSame(32, Points::earned($shiya));
        $this->assertSame('2026-12-23T12:30:00+00:00', Setting::get('autotask_points_checked_at'));
    }

    public function test_admins_change_what_things_are_worth()
    {
        $admin = User::factory()->create(['email' => 'ssherman@remmotech.com']);
        $admin->forceFill(['is_admin' => true])->save();
        $values = array_map(fn ($v) => $v['points'], Points::VALUES);

        $this->actingAs($admin)->get('/admin/rewards')->assertInertia(fn ($p) => $p->where('values.0.key', 'autotask_billable')->where('values.0.points', 5));
        $this->actingAs($admin)->put('/admin/rewards/values', ['values' => [...$values, 'autotask_billable' => 4]])->assertSessionHasNoErrors();
        $this->assertSame(4, Points::value('autotask_billable'));
        $this->actingAs($admin)->put('/admin/rewards/values', ['values' => [...$values, 'task_done' => -1]])->assertSessionHasErrors('values.task_done');
        $this->actingAs(User::factory()->create())->put('/admin/rewards/values', ['values' => $values])->assertForbidden();

        // 1 hour of Regular Support B is now 2 × 4 = 8.
        $this->fake([['id' => 1, 'resourceID' => 29682, 'ticketID' => 1, 'hoursWorked' => 1, 'billingCodeID' => 1]], []);
        $this->artisan('autotask:points');
        $this->assertSame(8, Points::earned($admin));

        // Without Autotask: nothing happens, and the Points page doesn't mention it.
        config(['services.autotask.username' => null]);
        $this->artisan('autotask:points')->expectsOutputToContain('Matched 0 people');
        $this->actingAs($admin)->get('/points')->assertInertia(fn ($p) => $p->where('howToEarn.0.label', 'Finish a task in a chat'));
    }
}
