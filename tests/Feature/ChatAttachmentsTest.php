<?php

namespace Tests\Feature;

use App\Models\Conversation;
use App\Models\Message;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Voice notes and files: encrypted on the device; the server only keeps scrambled bytes. */
class ChatAttachmentsTest extends TestCase
{
    use RefreshDatabase;

    private User $shiya;

    private User $dovid;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->withoutDefer();
        Storage::fake('local');
        $this->shiya = User::factory()->create(['name' => 'Shiya']);
        $this->dovid = User::factory()->create(['name' => 'Dovid']);
    }

    private function dm(): Conversation
    {
        $this->actingAs($this->shiya)->get("/chat/with/{$this->dovid->id}");

        return Conversation::where('type', 'direct')->sole();
    }

    private function upload(User $u, Conversation $c, string $kind = 'voice', int $kb = 40, ?string $clientId = null)
    {
        return $this->actingAs($u)->post("/chat/{$c->id}/attachments", [
            'kind' => $kind,
            'blob' => UploadedFile::fake()->create('encrypted.bin', $kb, 'application/octet-stream'),
            'cipher' => json_encode(ChatTest::enc('{"v":1,"att":"'.$kind.'"}')),
            'client_id' => $clientId,
        ], ['Accept' => 'application/json']);
    }

    public function test_a_voice_note_is_kept_scrambled_and_only_members_get_it()
    {
        $c = $this->dm();
        $r = $this->upload($this->shiya, $c)->assertCreated()->assertJsonPath('message.kind', 'voice')->assertJsonPath('message.body', '');
        $m = Message::find($r->json('message.id'));

        $this->assertNotNull($m->attachmentPath());
        Storage::disk('local')->assertExists($m->attachmentPath());

        // Members: download only, never shown as a page.
        $file = $this->actingAs($this->dovid)->get("/chat/{$c->id}/attachments/{$m->id}")->assertOk();
        $this->assertSame('application/octet-stream', $file->headers->get('Content-Type'));
        $this->assertSame('nosniff', $file->headers->get('X-Content-Type-Options'));
        $this->assertStringContainsString('sandbox', $file->headers->get('Content-Security-Policy'));
        $this->assertStringStartsWith('attachment', $file->headers->get('Content-Disposition'));

        // Not anyone else, and not through another chat.
        $this->actingAs(User::factory()->create())->get("/chat/{$c->id}/attachments/{$m->id}")->assertForbidden();
        $this->actingAs($this->shiya)->get('/chat');
        $team = Conversation::where('type', 'team')->sole();
        $this->actingAs($this->shiya)->get("/chat/{$team->id}/attachments/{$m->id}")->assertForbidden();

        // Counts as unread; the list says what it is without decrypting it.
        $this->actingAs($this->dovid)->get('/dashboard')->assertInertia(fn ($page) => $page->where('chatUnread', 1));
        $this->actingAs($this->dovid)->get('/chat')->assertInertia(fn ($page) => $page
            ->where('conversations.1.last.body', '🎤 Voice message')->where('conversations.1.last.cipher', null));
    }

    public function test_deleting_or_disappearing_takes_the_file_with_it()
    {
        $c = $this->dm();
        $m = Message::find($this->upload($this->shiya, $c, 'file')->json('message.id'));
        $path = $m->attachmentPath();

        $this->actingAs($this->shiya)->deleteJson("/chat/{$c->id}/messages/{$m->id}", ['for' => 'everyone'])->assertOk();
        Storage::disk('local')->assertMissing($path);
        $this->actingAs($this->dovid)->get("/chat/{$c->id}/attachments/{$m->id}")->assertNotFound();

        $m2 = Message::find($this->upload($this->shiya, $c, 'voice')->json('message.id'));
        $m2->forceFill(['expires_at' => now()->subMinute()])->save();
        app(\App\Services\Chat\Chat::class)->expire();
        Storage::disk('local')->assertMissing($m2->attachmentPath());
    }

    public function test_limits_and_no_readable_content()
    {
        $c = $this->dm();

        // Only voice notes and files, encrypted details, 25 MB at most, sent once.
        $this->upload($this->shiya, $c, 'image')->assertStatus(422);
        $this->upload($this->shiya, $c, 'file', 49 * 1024)->assertStatus(422);
        $this->actingAs($this->shiya)->post("/chat/{$c->id}/attachments", [
            'kind' => 'file', 'blob' => UploadedFile::fake()->create('x.bin', 1), 'cipher' => json_encode(['plain' => 'hello']),
        ], ['Accept' => 'application/json'])->assertStatus(422);

        $id = (string) \Illuminate\Support\Str::uuid();
        $first = $this->upload($this->shiya, $c, 'file', 10, $id)->json('message.id');
        $this->assertSame($first, $this->upload($this->shiya, $c, 'file', 10, $id)->json('message.id'));
        $this->assertCount(1, Storage::disk('local')->files('chat-files'));

        // Voice notes and files can be deleted, not edited.
        $this->actingAs($this->shiya)->patchJson("/chat/{$c->id}/messages/{$first}", ['cipher' => ChatTest::enc('x')])->assertStatus(422);
        $this->actingAs(User::factory()->create())->post("/chat/{$c->id}/attachments", [
            'kind' => 'file', 'blob' => UploadedFile::fake()->create('x.bin', 1), 'cipher' => json_encode(ChatTest::enc('x')),
        ], ['Accept' => 'application/json'])->assertForbidden();
    }

    public function test_voice_notes_and_files_can_get_reactions()
    {
        $c = $this->dm();
        $id = $this->upload($this->shiya, $c, 'file')->json('message.id');

        $this->actingAs($this->dovid)->postJson("/chat/{$c->id}/messages/{$id}/react", ['emoji' => '👍'])
            ->assertOk()->assertJsonPath('message.reactions.0.emoji', '👍');
    }
}
