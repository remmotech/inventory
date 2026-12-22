<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Rental;
use App\Models\StockCount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class RolesAndStorageTest extends TestCase
{
    use RefreshDatabase;

    public function test_limited_role()
    {
        $this->withoutVite();
        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();
        $helper = User::factory()->create();

        // An admin sets someone to Limited.
        $this->actingAs($admin)->put("/admin/users/{$helper->id}", ['name' => $helper->name, 'email' => $helper->email, 'is_admin' => false, 'role' => 'limited'])->assertRedirect();
        $this->assertTrue($helper->fresh()->isLimited());
        $this->actingAs($admin)->get('/admin/users')->assertInertia(fn ($p) => $p->where('users.1.role', 'limited'));
        $this->actingAs($admin)->put("/admin/users/{$helper->id}", ['name' => $helper->name, 'email' => $helper->email, 'role' => 'boss'])->assertSessionHasErrors('role');

        $helper = $helper->fresh();
        $item = Item::create(['name' => 'Drill', 'type' => 'rentable', 'quantity' => 2, 'purchase_price' => 100, 'status' => 'available']);

        // Can rent out and return…
        $this->actingAs($helper)->post('/rentals', ['item_id' => $item->id, 'quantity' => 1, 'customer_name' => 'Acme', 'rented_at' => today()->toDateString(), 'due_at' => today()->addDay()->toDateString()])->assertSessionHasNoErrors();
        $rental = Rental::sole();
        $this->actingAs($helper)->post("/rentals/{$rental->id}/return")->assertRedirect();

        // …but can't delete, see Reports, or change prices.
        $this->actingAs($helper)->delete("/rentals/{$rental->id}")->assertForbidden();
        $this->actingAs($helper)->delete("/items/{$item->id}")->assertForbidden();
        $this->actingAs($helper)->get('/reports')->assertForbidden();
        $this->actingAs($helper)->put("/items/{$item->id}", ['name' => 'Big drill', 'quantity' => 2, 'type' => 'rentable', 'status' => 'available', 'purchase_price' => 1])->assertRedirect();
        $this->assertSame(['Big drill', '100.00'], [$item->fresh()->name, $item->fresh()->purchase_price]);

        // Counting yes, applying no.
        $this->actingAs($helper)->post('/stock-counts')->assertRedirect();
        $count = StockCount::sole();
        $this->actingAs($helper)->post("/stock-counts/{$count->id}/finish", ['apply' => true])->assertForbidden();
        $this->actingAs($helper)->post("/stock-counts/{$count->id}/finish", ['apply' => false])->assertRedirect();

        // An admin is never limited.
        $admin->forceFill(['role' => 'limited'])->save();
        $this->actingAs($admin->fresh())->get('/reports')->assertOk();
    }

    public function test_storage_page_and_cleanup()
    {
        $this->withoutVite();
        Storage::fake('local');
        Storage::fake('public');
        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();

        Storage::disk('local')->put('chat-files/'.str_repeat('a', 8).'-0000-0000-0000-000000000000', 'x');
        Storage::disk('public')->put('items/lost.jpg', 'x');
        touch(Storage::disk('local')->path('chat-files/aaaaaaaa-0000-0000-0000-000000000000'), time() - 7200);
        touch(Storage::disk('public')->path('items/lost.jpg'), time() - 7200);
        Storage::disk('public')->put('items/new.jpg', 'x'); // too new to count as left over

        $this->actingAs(User::factory()->create())->get('/admin/storage')->assertForbidden();
        $this->actingAs($admin)->get('/admin/storage')->assertOk()->assertInertia(fn ($p) => $p
            ->component('admin/storage')->where('orphans.count', 2)->has('parts', 5));

        $this->actingAs($admin)->post('/admin/storage/orphans')->assertRedirect();
        Storage::disk('public')->assertMissing('items/lost.jpg');
        Storage::disk('public')->assertExists('items/new.jpg');
        $this->actingAs($admin)->post('/admin/storage/old-chat-files', ['months' => 5])->assertSessionHasErrors('months');
        $this->actingAs($admin)->post('/admin/storage/old-chat-files', ['months' => 6])->assertRedirect();
        $this->actingAs($admin)->post('/admin/storage/logs')->assertRedirect();
    }
}
