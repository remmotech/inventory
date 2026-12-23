<?php

namespace Tests\Feature;

use App\Models\Conversation;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ChatContactsTabTest extends TestCase
{
    use RefreshDatabase;

    public function test_calling_a_contact_uses_or_starts_the_direct_chat()
    {
        $me = User::factory()->create();
        $dov = User::factory()->create(['name' => 'Dov']);

        $this->actingAs($me)->get('/chat')->assertOk()
            ->assertInertia(fn ($page) => $page->where('people.0.name', 'Dov')->where('people.0.direct_id', null));

        $id = $this->actingAs($me)->postJson("/chat/with/{$dov->id}/start")->assertOk()->json('id');
        $this->assertSame(Conversation::DIRECT, Conversation::find($id)->type);

        // Same chat again, and the Contacts tab knows it now.
        $this->actingAs($me)->postJson("/chat/with/{$dov->id}/start")->assertOk()->assertJsonPath('id', $id);
        $this->actingAs($me)->get('/chat')->assertInertia(fn ($page) => $page->where('people.0.direct_id', $id));

        $this->actingAs($me)->postJson("/chat/with/{$me->id}/start")->assertStatus(422);
    }
}
