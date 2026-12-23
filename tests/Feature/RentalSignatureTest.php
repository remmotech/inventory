<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Rental;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class RentalSignatureTest extends TestCase
{
    use RefreshDatabase;

    private function png(): string
    {
        $im = imagecreatetruecolor(120, 40);
        imagefill($im, 0, 0, imagecolorallocate($im, 255, 255, 255));
        imageline($im, 5, 30, 110, 8, imagecolorallocate($im, 0, 0, 0));
        ob_start();
        imagepng($im);

        return 'data:image/png;base64,'.base64_encode(ob_get_clean());
    }

    public function test_the_customer_signs_going_out_and_coming_back()
    {
        $this->withoutVite();
        Storage::fake('local');
        $u = User::factory()->create();
        $item = Item::create(['name' => 'Projector', 'type' => 'rentable', 'quantity' => 1, 'status' => 'available']);
        $rental = Rental::create(['item_id' => $item->id, 'customer_name' => 'Acme', 'rented_at' => today(), 'due_at' => today()->addDays(3)]);

        $this->actingAs($u)->post("/rentals/{$rental->id}/sign", ['stage' => 'out', 'name' => 'Moshe Acme', 'image' => $this->png()])->assertSessionHasNoErrors();
        $rental->refresh();
        $this->assertSame('Moshe Acme', $rental->out_signed_by);
        Storage::disk('local')->assertExists($rental->out_signature_path);
        $this->actingAs($u)->get("/rentals/{$rental->id}/signature/out")->assertOk()->assertHeader('Content-Type', 'image/png');
        // The path never reaches the page.
        $this->actingAs($u)->get("/rentals/{$rental->id}/edit")->assertInertia(fn ($p) => $p->where('rental.out_signed_by', 'Moshe Acme')->missing('rental.out_signature_path'));

        // Not a PNG, or coming back before it's back: refused.
        $this->actingAs($u)->post("/rentals/{$rental->id}/sign", ['stage' => 'out', 'name' => 'X', 'image' => 'data:image/png;base64,'.base64_encode('<?php echo 1;')])->assertSessionHasErrors('image');
        $this->actingAs($u)->post("/rentals/{$rental->id}/sign", ['stage' => 'in', 'name' => 'X', 'image' => $this->png()])->assertSessionHasErrors('stage');

        // Signing while marking it returned.
        $this->actingAs($u)->post("/rentals/{$rental->id}/return", ['signature' => $this->png(), 'signed_by' => 'Moshe Acme'])->assertSessionHasNoErrors();
        $this->assertNotNull($rental->fresh()->in_signed_at);
        $this->actingAs($u)->get("/rentals/{$rental->id}/signature/in")->assertOk();

        // Deleting the rental removes the signatures.
        $dir = "rental-signatures/{$rental->id}";
        $this->actingAs(User::factory()->create(['is_admin' => true]))->delete("/rentals/{$rental->id}");
        $this->assertSame([], Storage::disk('local')->allFiles($dir));
        $this->get("/rentals/{$rental->id}/signature/out")->assertNotFound();
    }
}
