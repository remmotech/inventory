<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class MyTicketsTest extends TestCase
{
    use RefreshDatabase;

    private const ZONE = 'https://webservices99.autotask.net/ATServicesRest/V1.0/';

    private bool $mine = true;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Carbon::setTestNow('2026-12-23 20:00:00'); // 3pm in New York
        config([
            'services.autotask.username' => 'api@example.com',
            'services.autotask.secret' => 'secret',
            'services.autotask.integration_code' => 'CODE',
            'services.autotask.zone_url' => self::ZONE,
        ]);
        Http::preventStrayRequests();
        $page = ['pageDetails' => ['nextPageUrl' => null]];
        Http::fake(function (Request $r) use ($page) {
            $u = $r->url();

            return match (true) {
                str_contains($u, 'Tickets/entityInformation/fields') => Http::response(['fields' => [
                    ['name' => 'status', 'picklistValues' => [
                        ['value' => '1', 'label' => 'New', 'sortOrder' => 1, 'isActive' => true],
                        ['value' => '17', 'label' => 'Waiting To Complete', 'sortOrder' => 6, 'isActive' => true],
                        ['value' => '5', 'label' => 'Complete', 'sortOrder' => 7, 'isActive' => true],
                    ]],
                    ['name' => 'priority', 'picklistValues' => [['value' => '2', 'label' => 'Medium', 'sortOrder' => 2, 'isActive' => true]]],
                ]]),
                str_contains($u, 'Tickets/query') => Http::response(['items' => $this->mine ? [['id' => 77, 'ticketNumber' => 'T20261223.0001', 'title' => 'Printer offline', 'description' => 'Front desk', 'status' => 1, 'priority' => 2, 'companyID' => 9, 'dueDateTime' => '2026-12-24T17:00:00Z']] : [], ...$page]),
                str_contains($u, 'Companies/query') => Http::response(['items' => [['id' => 9, 'companyName' => 'Cohen Electric']], ...$page]),
                str_contains($u, 'BillingCodes/query') => Http::response(['items' => [['id' => 1, 'name' => '*Regular Support B', 'useType' => 1], ['id' => 4, 'name' => 'Material', 'useType' => 3]], ...$page]),
                str_contains($u, 'ResourceServiceDeskRoles/query') => Http::response(['items' => [['roleID' => 29683, 'isDefault' => true]], ...$page]),
                str_contains($u, 'TimeEntries') && $r->method() === 'POST' => Http::response(['itemId' => 555]),
                $r->method() === 'PATCH' => Http::response(['itemId' => 77]),
                default => Http::response(['items' => [], ...$page]),
            };
        });
    }

    public function test_my_tickets_log_time_and_change_status()
    {
        $me = User::factory()->create();
        $me->forceFill(['autotask_resource_id' => 29682])->save();

        $this->actingAs($me)->get('/tools/tickets')->assertOk()->assertInertia(fn ($p) => $p
            ->component('tools/tickets')
            ->where('tickets.0.number', 'T20261223.0001')
            ->where('tickets.0.company', 'Cohen Electric')
            ->where('tickets.0.priority', 'Medium')
            ->where('workTypes', [['id' => 1, 'name' => 'Regular Support B']])
            ->where('defaultWorkType', 1)
            // Closed statuses are hidden, except Waiting To Complete.
            ->where('statuses', fn ($s) => collect($s)->pluck('label')->all() === ['New', 'Waiting To Complete']));

        $this->actingAs($me)->post('/tools/tickets/77/time', ['date' => '2026-12-23', 'start' => '14:00', 'end' => '14:45', 'work_type' => 1, 'summary' => 'Replaced the toner'])->assertSessionHasNoErrors();
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), 'TimeEntries')
            && $r['ticketID'] === 77 && $r['resourceID'] === 29682 && $r['roleID'] === 29683 && $r['hoursWorked'] == 0.75
            && $r['startDateTime'] === '2026-12-23T19:00:00Z' && $r['endDateTime'] === '2026-12-23T19:45:00Z');

        $this->actingAs($me)->post('/tools/tickets/77/time', ['date' => '2026-12-23', 'start' => '15:00', 'end' => '14:00', 'work_type' => 1, 'summary' => 'x'])->assertSessionHasErrors('end');

        $this->actingAs($me)->post('/tools/tickets/77/status', ['status' => 17])->assertSessionHasNoErrors();
        Http::assertSent(fn (Request $r) => $r->method() === 'PATCH' && $r['id'] === 77 && $r['status'] === 17);

        // Not assigned to me: refused.
        $this->mine = false;
        $this->actingAs($me)->post('/tools/tickets/88/status', ['status' => 17])->assertForbidden();

        // Not matched to Autotask: nothing to show, nothing to log.
        $other = User::factory()->create();
        $this->actingAs($other)->get('/tools/tickets')->assertInertia(fn ($p) => $p->where('matched', false));
        $this->actingAs($other)->post('/tools/tickets/77/time', [])->assertForbidden();
    }
}
