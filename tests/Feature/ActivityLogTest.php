<?php

namespace Tests\Feature;

use App\Models\Activity;
use App\Models\Category;
use App\Models\Item;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ActivityLogTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->admin = User::factory()->create(['name' => 'Shiya']);
        $this->admin->forceFill(['is_admin' => true])->save();
    }

    private function item(array $attrs = []): Item
    {
        return Item::create($attrs + ['name' => 'Dell dock', 'quantity' => 5, 'min_quantity' => 1, 'status' => 'available', 'type' => 'sellable']);
    }

    public function test_peoples_changes_are_recorded_field_by_field_with_names_not_ids()
    {
        $this->actingAs($this->admin);
        $item = $this->item();
        $cat = Category::create(['name' => 'Docks', 'color' => 'blue']);

        $item->update(['quantity' => 4, 'category_id' => $cat->id]);

        $created = Activity::where('action', 'created')->where('subject_type', 'item')->sole();
        $this->assertSame(['Shiya', 'Dell dock'], [$created->user_name, $created->subject_label]);

        $changed = Activity::where('action', 'updated')->sole();
        $this->assertSame([5, 4], $changed->changes['quantity']);
        $this->assertSame([null, 'Docks'], $changed->changes['category_id']);
    }

    public function test_nothing_is_recorded_without_a_person_and_nothing_changed_means_no_line()
    {
        $item = $this->item(); // e.g. a background job
        $this->assertSame(0, Activity::count());

        $this->actingAs($this->admin);
        $item->update(['quantity' => 5]); // same value
        $item->forceFill(['low_stock_alerted_at' => now()])->save(); // bookkeeping only
        $this->assertSame(0, Activity::count());
    }

    public function test_archive_restore_merge_and_stock_read_as_actions()
    {
        $this->actingAs($this->admin);
        $item = $this->item();
        $dup = $this->item(['name' => 'Dell dock (2)', 'quantity' => 3]);
        Activity::query()->delete();

        $this->post("/items/{$item->id}/archive");
        $this->post("/items/{$item->id}/unarchive");
        $this->post("/items/{$item->id}/merge", ['duplicate_id' => $dup->id]);
        $this->post("/items/{$item->id}/add-stock", ['quantity' => 2]);

        $this->assertSame(['archived', 'restored', 'merged', 'stock_added'],
            Activity::orderBy('id')->pluck('action')->all());
        // Merging is one line, not "changed" + "deleted".
        $merged = Activity::where('action', 'merged')->sole();
        $this->assertSame([5, 8], $merged->changes['quantity']);
        $this->assertStringContainsString('Dell dock (2)', $merged->note);
        $this->assertSame([8, 10], Activity::where('action', 'stock_added')->sole()->changes['quantity']);
    }

    public function test_passwords_and_tokens_are_never_recorded()
    {
        $this->actingAs($this->admin);
        $other = User::factory()->create(['name' => 'Dovid']);
        Activity::query()->delete();

        $other->forceFill(['password' => 'New-secret-99', 'remember_token' => 'abc', 'name' => 'Dovid K'])->save();

        $line = Activity::sole();
        $this->assertSame(['name'], array_keys($line->changes));
        $this->assertStringNotContainsString('secret', json_encode($line->getAttributes()));
    }

    public function test_admins_see_the_activity_page_with_filters_and_the_item_page_shows_its_history()
    {
        $this->actingAs($this->admin);
        $item = $this->item();
        $item->update(['quantity' => 2]);
        Category::create(['name' => 'Cables', 'color' => 'red']);

        $this->get('/admin/activity')->assertOk()->assertInertia(fn ($page) => $page
            ->component('admin/activity')
            ->where('page.total', 3)
            ->where('entries.0.type', 'category'));

        $this->get('/admin/activity?type=item')->assertInertia(fn ($page) => $page->where('page.total', 2));
        $this->get('/admin/activity?q=Cables')->assertInertia(fn ($page) => $page->where('page.total', 1));

        $this->get("/items/{$item->id}")->assertInertia(fn ($page) => $page
            ->has('history', 2)
            ->where('history.0.action', 'updated')
            ->where('history.0.changes.0.field', 'Quantity'));

        $this->actingAs(User::factory()->create())->get('/admin/activity')->assertForbidden();
    }

    public function test_entries_older_than_a_year_are_pruned()
    {
        $this->actingAs($this->admin);
        $this->item();
        Activity::query()->update(['created_at' => now()->subYear()->subDay()]);
        $this->item(['name' => 'New one']);

        $this->artisan('model:prune', ['--model' => [Activity::class]])->assertSuccessful();

        $this->assertSame(['New one'], Activity::pluck('subject_label')->all());
    }
}
