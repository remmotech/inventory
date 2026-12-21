<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class OfflineDraftsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create());
    }

    private function send(string $draftId, array $data = [])
    {
        return $this->withHeaders([
            'X-Draft-Id' => $draftId,
            'Accept' => 'application/json',
            'X-Requested-With' => 'XMLHttpRequest',
        ])->post('/items', $data + ['name' => 'HDMI cable', 'quantity' => 3, 'status' => 'available']);
    }

    public function test_a_draft_sent_twice_is_saved_once()
    {
        $id = '3f2c1a9e-8b7d-4c6e-9a5b-1d2e3f4a5b6c';

        $this->send($id)->assertRedirect();
        // The answer got lost on the way; the phone sends it again.
        $this->send($id)->assertOk()->assertJson(['saved' => true, 'duplicate' => true]);

        $this->assertSame(1, Item::count());

        // Another draft is a different thing.
        $this->send('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', ['name' => 'USB-C cable'])->assertRedirect();
        $this->assertSame(2, Item::count());
    }

    public function test_a_draft_the_server_refused_can_be_sent_again_once_fixed()
    {
        $id = '11111111-2222-3333-4444-555555555555';

        $this->send($id, ['name' => ''])->assertStatus(422)->assertJsonValidationErrors('name');
        $this->send($id)->assertRedirect();

        $this->assertSame(['HDMI cable'], Item::pluck('name')->all());
    }

    public function test_normal_requests_are_untouched()
    {
        $this->post('/items', ['name' => 'A', 'quantity' => 1, 'status' => 'available'])->assertRedirect();
        $this->post('/items', ['name' => 'A', 'quantity' => 1, 'status' => 'available']);
        $this->assertSame(2, Item::where('name', 'A')->count());
    }
}
