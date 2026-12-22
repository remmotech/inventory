<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Rental;
use App\Models\RentalPhoto;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class RentalConditionTest extends TestCase
{
    use RefreshDatabase;

    public function test_condition_going_out_and_coming_back()
    {
        Storage::fake('public');
        $this->withoutVite();
        $u = User::factory()->create();
        $item = Item::create(['name' => 'Laptop', 'type' => 'rentable', 'quantity' => 1, 'status' => 'available']);

        $this->actingAs($u)->post('/rentals', ['item_id' => $item->id, 'quantity' => 1, 'customer_name' => 'Acme', 'rented_at' => today()->toDateString(), 'due_at' => today()->addDays(3)->toDateString(), 'out_condition' => 'Small scratch on lid'])->assertSessionHasNoErrors();
        $rental = Rental::sole();
        $this->assertSame('Small scratch on lid', $rental->out_condition);

        // Photos going out, any time.
        $this->actingAs($u)->post("/rentals/{$rental->id}/condition", ['stage' => 'out', 'photos' => [UploadedFile::fake()->image('a.jpg'), UploadedFile::fake()->image('b.png')]])->assertSessionHasNoErrors();
        $this->assertSame(2, $rental->photos()->where('stage', 'out')->count());
        Storage::disk('public')->assertExists($rental->photos()->first()->path);

        // Only images; not "coming back" before it's back; at most 6 per stage.
        $this->actingAs($u)->post("/rentals/{$rental->id}/condition", ['stage' => 'out', 'photos' => [UploadedFile::fake()->create('x.php', 1, 'application/x-php')]])->assertSessionHasErrors('photos.0');
        $this->actingAs($u)->post("/rentals/{$rental->id}/condition", ['stage' => 'in', 'note' => 'x'])->assertSessionHasErrors('stage');
        $this->actingAs($u)->post("/rentals/{$rental->id}/condition", ['stage' => 'out', 'photos' => array_map(fn ($i) => UploadedFile::fake()->image("p{$i}.jpg"), range(1, 6))])->assertSessionHasNoErrors();
        $this->assertSame(6, $rental->photos()->where('stage', 'out')->count());

        // The edit page has them; editing the rental doesn't wipe the note.
        $this->actingAs($u)->get("/rentals/{$rental->id}/edit")->assertInertia(fn ($p) => $p->has('rental.photos', 6)->where('rental.out_condition', 'Small scratch on lid')->missing('rental.photos.0.path'));
        $this->actingAs($u)->put("/rentals/{$rental->id}", ['item_id' => $item->id, 'quantity' => 1, 'customer_name' => 'Acme', 'rented_at' => today()->toDateString(), 'due_at' => today()->addDays(5)->toDateString()])->assertSessionHasNoErrors();
        $this->assertSame('Small scratch on lid', $rental->fresh()->out_condition);

        // Coming back with a note and a photo.
        $this->actingAs($u)->post("/rentals/{$rental->id}/return", ['in_condition' => 'Charger missing', 'photos' => [UploadedFile::fake()->image('back.jpg')]])->assertSessionHasNoErrors();
        $rental->refresh();
        $this->assertNotNull($rental->returned_at);
        $this->assertSame('Charger missing', $rental->in_condition);
        $this->assertSame(1, $rental->photos()->where('stage', 'in')->count());
        $this->actingAs($u)->post("/rentals/{$rental->id}/return")->assertRedirect(); // plain return still works

        // Deleting a photo (only through its own rental) removes the file.
        $photo = $rental->photos()->first();
        $other = Rental::create(['item_id' => $item->id, 'customer_name' => 'B', 'rented_at' => today(), 'due_at' => today()]);
        $this->actingAs($u)->delete("/rentals/{$other->id}/photos/{$photo->id}")->assertNotFound();
        $this->actingAs($u)->delete("/rentals/{$rental->id}/photos/{$photo->id}")->assertRedirect();
        Storage::disk('public')->assertMissing($photo->path);

        // Deleting the rental removes all its photo files.
        $paths = $rental->photos()->get()->map(fn ($p) => $p->getRawOriginal('path'))->all();
        $this->actingAs($u)->delete("/rentals/{$rental->id}");
        $this->assertSame(0, RentalPhoto::count());
        foreach ($paths as $p) {
            Storage::disk('public')->assertMissing($p);
        }
    }
}
