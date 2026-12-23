<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\MaintenanceTask;
use App\Models\User;
use App\Notifications\InventoryAlert;
use App\Services\Points;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class MaintenanceTest extends TestCase
{
    use RefreshDatabase;

    public function test_checks_repeat_alert_when_due_and_earn_remmies()
    {
        $this->withoutVite();
        Carbon::setTestNow('2027-01-10 10:00:00');
        Notification::fake();
        $u = User::factory()->create();
        $gen = Item::create(['name' => 'Generator', 'type' => 'rentable', 'quantity' => 1, 'status' => 'available']);

        $this->actingAs($u)->post('/maintenance', ['title' => 'Test run', 'item_id' => $gen->id, 'every' => 3, 'unit' => 'months', 'next_due' => '2027-01-08'])->assertSessionHasNoErrors();
        $task = MaintenanceTask::first();
        $this->assertSame(90, $task->every_days);
        $this->assertSame('overdue', $task->status);

        // The daily alert includes it once, not again the next day.
        $this->artisan('inventory:check-alerts')->assertSuccessful();
        Notification::assertSentTo($u, InventoryAlert::class, fn ($n) => collect($n->lines)->contains(fn ($l) => $l['kind'] === 'maintenance' && $l['level'] === 'overdue'));
        $this->assertNotNull($task->fresh()->alerted_at);
        $this->actingAs($u)->get('/items')->assertInertia(fn ($p) => $p->where('maintenanceDue', 1));

        // Done: next one from today, Remmies once.
        $this->actingAs($u)->post("/maintenance/{$task->id}/done", ['note' => 'Ran 15 minutes'])->assertSessionHasNoErrors();
        $task->refresh();
        $this->assertSame('2027-04-10', $task->next_due->toDateString());
        $this->assertNull($task->alerted_at);
        $this->assertSame(Points::value('maintenance_done'), Points::earned($u));
        // Done again early: logged, but no more Remmies.
        $this->actingAs($u)->post("/maintenance/{$task->id}/done")->assertSessionHasNoErrors();
        $this->assertSame(Points::value('maintenance_done'), Points::earned($u));
        $this->assertSame(2, $task->logs()->count());

        $this->actingAs($u)->get("/items/{$gen->id}")->assertInertia(fn ($p) => $p->where('maintenance.0.title', 'Test run'));
        $this->actingAs($u)->get('/maintenance')->assertOk()->assertInertia(fn ($p) => $p->component('maintenance/index')->has('recent', 2));
    }
}
