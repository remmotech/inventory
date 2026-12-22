<?php

namespace Tests\Feature;

use App\Models\Conversation;
use App\Models\LikelyQuestion;
use App\Models\LikelyTopic;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class GameQuestionsAdminTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->admin = User::factory()->create();
        $this->admin->forceFill(['is_admin' => true])->save();
    }

    public function test_the_first_55_questions_are_there_and_only_admins_see_the_page()
    {
        $this->assertSame(55, LikelyQuestion::count());
        $this->assertSame(['work', 'tech', 'everyday', 'fun', 'team'], LikelyTopic::orderBy('position')->pluck('key')->all());
        $this->assertSame('remember to say thank you for the little things?', LikelyQuestion::find(55)->text);
        $this->assertSame('have their sukkah up first?', LikelyQuestion::find(44)->text);
        $this->assertFalse(LikelyQuestion::where('text', 'like', '%pets%')->exists());

        $this->actingAs(User::factory()->create())->get('/admin/games')->assertForbidden();
        $this->actingAs(User::factory()->create())->post('/admin/games/import', ['text' => 'x, y?'])->assertForbidden();

        $this->actingAs($this->admin)->get('/admin/games')->assertOk()->assertInertia(fn (AssertableInertia $p) => $p
            ->component('admin/games')->has('topics', 5)->has('topics.4.questions', 5));
    }

    public function test_admins_add_edit_turn_off_and_delete_questions()
    {
        $team = LikelyTopic::where('key', 'team')->sole();

        $this->actingAs($this->admin)->post('/admin/games/questions', ['likely_topic_id' => $team->id, 'text' => 'Who’s most likely to Bring donuts on Friday'])->assertRedirect();
        $q = LikelyQuestion::latest('id')->first();
        $this->assertSame('bring donuts on Friday?', $q->text);

        // No duplicates.
        $this->actingAs($this->admin)->post('/admin/games/questions', ['likely_topic_id' => $team->id, 'text' => 'bring donuts on friday'])->assertSessionHasErrors('text');

        $fun = LikelyTopic::where('key', 'fun')->sole();
        $this->actingAs($this->admin)->put("/admin/games/questions/{$q->id}", ['text' => 'bring bagels on Friday?', 'likely_topic_id' => $fun->id])->assertRedirect();
        $this->assertSame(['bring bagels on Friday?', $fun->id], [$q->fresh()->text, $q->fresh()->likely_topic_id]);

        // Turned off: never asked.
        LikelyQuestion::where('likely_topic_id', $team->id)->update(['active' => false]);
        $this->actingAs($this->admin)->put('/admin/games/questions/51', ['active' => true])->assertRedirect();
        $c = $this->chat();
        for ($i = 0; $i < 3; $i++) {
            $r = $this->actingAs($this->admin)->postJson("/chat/{$c->id}/games", ['game' => 'likely', 'topics' => ['team']])->assertCreated();
            $this->assertSame('Who’s most likely to '.LikelyQuestion::find(51)->text, $r->json('message.meta.question'));
        }

        // Editing or deleting a question doesn't change a game that's showing it.
        $id = $r->json('message.id');
        $this->actingAs($this->admin)->delete('/admin/games/questions/51')->assertRedirect();
        $this->assertNull(LikelyQuestion::find(51));
        $this->assertStringContainsString('Who’s most likely to ', \App\Models\Message::find($id)->present()['meta']['question']);
        $this->assertStringNotContainsString('…', \App\Models\Message::find($id)->present()['meta']['question']);

        // Nothing left in that topic: a clear message.
        $this->actingAs($this->admin)->postJson("/chat/{$c->id}/games", ['game' => 'likely', 'topics' => ['team']])
            ->assertStatus(422)->assertJsonPath('errors.game.0', fn ($m) => str_contains($m, 'no questions'));
    }

    public function test_topics_can_be_added_renamed_and_deleted()
    {
        $this->actingAs($this->admin)->post('/admin/games/topics', ['title' => 'Road trips'])->assertRedirect();
        $t = LikelyTopic::where('key', 'road-trips')->sole();
        $this->actingAs($this->admin)->post('/admin/games/questions', ['likely_topic_id' => $t->id, 'text' => 'need a bathroom stop first?']);

        $this->actingAs($this->admin)->put("/admin/games/topics/{$t->id}", ['title' => 'Trips'])->assertRedirect();
        $this->assertSame(['Trips', 'road-trips'], [$t->fresh()->title, $t->fresh()->key]); // key kept
        $this->actingAs($this->admin)->put("/admin/games/topics/{$t->id}", ['title' => 'At work'])->assertSessionHasErrors('title');

        $c = $this->chat();
        $this->actingAs($this->admin)->postJson("/chat/{$c->id}/games", ['game' => 'likely', 'topics' => ['road-trips']])
            ->assertCreated()->assertJsonPath('message.meta.question', 'Who’s most likely to need a bathroom stop first?');

        $this->actingAs($this->admin)->delete("/admin/games/topics/{$t->id}")->assertRedirect();
        $this->assertSame(55, LikelyQuestion::count());
    }

    public function test_a_batch_upload_makes_topics_and_skips_repeats()
    {
        $work = LikelyTopic::where('key', 'work')->sole();
        $csv = "\xEF\xBB\xBFtopic,question\n"
            ."Road trips,\"pack snacks, drinks and napkins?\"\n"
            ."road trips,Who's most likely to fall asleep first\n"
            ."At work,Who’s most likely to fix a problem by turning it off and on again\n" // already there (#3)
            ."\n"
            ."leave the coffee pot empty?\n"; // no topic: the one picked

        $this->actingAs($this->admin)->post('/admin/games/import', [
            'file' => UploadedFile::fake()->createWithContent('questions.csv', $csv),
            'likely_topic_id' => $work->id,
        ])->assertRedirect()->assertSessionHasNoErrors();

        $trips = LikelyTopic::where('title', 'Road trips')->sole();
        $this->assertSame(['pack snacks, drinks and napkins?', 'fall asleep first?'], $trips->questions()->orderBy('id')->pluck('text')->all());
        $this->assertTrue(LikelyQuestion::where('text', 'leave the coffee pot empty?')->where('likely_topic_id', $work->id)->exists());
        $this->assertSame(58, LikelyQuestion::count());

        // Pasted text works the same; rows with no topic and none picked are refused.
        $this->actingAs($this->admin)->post('/admin/games/import', ['text' => "Holidays, wear an ugly sweater?\nJust for fun, win karaoke night?"])->assertSessionHasNoErrors();
        $this->assertSame(60, LikelyQuestion::count());
        $this->actingAs($this->admin)->post('/admin/games/import', ['text' => 'bake for the team?'])->assertSessionHasErrors('likely_topic_id');

        // Pasted for a picked topic: a comma inside a question keeps it whole, unless the first part is a topic.
        $this->actingAs($this->admin)->post('/admin/games/import', ['text' => "sing, dance and laugh at the party?\nHolidays, light the menorah first?", 'likely_topic_id' => $work->id])->assertSessionHasNoErrors();
        $this->assertSame($work->id, LikelyQuestion::where('text', 'sing, dance and laugh at the party?')->value('likely_topic_id'));
        $this->assertSame('Holidays', LikelyQuestion::where('text', 'light the menorah first?')->first()->topic->title);

        // Only text files, not too many rows.
        $this->actingAs($this->admin)->post('/admin/games/import', ['file' => UploadedFile::fake()->create('evil.php', 1, 'application/x-php')])->assertSessionHasErrors('file');
        $this->actingAs($this->admin)->post('/admin/games/import', ['text' => str_repeat("Big, question number x?\n", 1001)])->assertSessionHasErrors('file');

        // The template and a full download.
        $this->actingAs($this->admin)->get('/admin/games/export')->assertOk()->assertDownload('game-questions-template.csv');
        $all = $this->actingAs($this->admin)->get('/admin/games/export?all=1')->assertOk()->streamedContent();
        $this->assertSame(63, count(array_filter(explode("\n", $all))));
        $rows = array_map(fn ($l) => str_getcsv($l, ',', '"', ''), array_filter(explode("\n", $all)));
        $this->assertContains(['Road trips', 'pack snacks, drinks and napkins?'], $rows);
    }

    private function chat(): Conversation
    {
        $other = User::factory()->create();
        $this->actingAs($this->admin)->get("/chat/with/{$other->id}");

        return Conversation::where('type', 'direct')->latest('id')->first();
    }
}
