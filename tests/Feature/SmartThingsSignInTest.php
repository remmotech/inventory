<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\SmartThings\Connection;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class SmartThingsSignInTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Http::preventStrayRequests();
        config(['services.smartthings.client_id' => 'client-123', 'services.smartthings.client_secret' => 'secret-456']);
        $this->actingAs(User::factory()->create());
    }

    private function fakeSmartThings(array $tokenResponses): void
    {
        Http::fake([
            'api.smartthings.com/oauth/token' => Http::sequence($tokenResponses),
            'api.smartthings.com/v1/*' => Http::response(['items' => [], '_links' => []]),
        ]);
    }

    private function tokens(string $access, string $refresh): array
    {
        return ['access_token' => $access, 'refresh_token' => $refresh, 'token_type' => 'bearer', 'expires_in' => 86399, 'scope' => 'r:devices:* r:locations:*'];
    }

    /** Start the sign-in and come back from SmartThings with a code. */
    private function signIn(): void
    {
        $this->get('/trackers/smartthings/connect')->assertRedirect();
        $state = session('smartthings_oauth_state');
        $this->withSession(['smartthings_oauth_state' => $state])
            ->get('/trackers/smartthings/callback?code=abc&state='.$state)
            ->assertRedirect('/trackers');
    }

    public function test_sign_in_sends_you_to_smartthings_with_the_right_details()
    {
        $response = $this->get('/trackers/smartthings/connect');

        $url = $response->headers->get('Location');
        $this->assertStringStartsWith('https://api.smartthings.com/oauth/authorize?', $url);
        parse_str(parse_url($url, PHP_URL_QUERY), $q);
        $this->assertSame(['client-123', 'code', 'r:devices:* r:locations:*', url('/trackers/smartthings/callback')], [$q['client_id'], $q['response_type'], $q['scope'], $q['redirect_uri']]);
        $this->assertSame(session('smartthings_oauth_state'), $q['state']);

        config(['services.smartthings.client_id' => null]);
        $this->get('/trackers/smartthings/connect')->assertNotFound();
    }

    public function test_coming_back_with_a_code_connects_and_syncs()
    {
        $this->fakeSmartThings([Http::response($this->tokens('access-1', 'refresh-1'))]);

        $this->signIn();

        Http::assertSent(fn (Request $r) => $r->url() === 'https://api.smartthings.com/oauth/token'
            && $r['grant_type'] === 'authorization_code' && $r['code'] === 'abc'
            && $r['redirect_uri'] === url('/trackers/smartthings/callback')
            && $r->hasHeader('Authorization', 'Basic '.base64_encode('client-123:secret-456')));
        // The first sync ran with the new token.
        Http::assertSent(fn (Request $r) => str_starts_with($r->url(), 'https://api.smartthings.com/v1/') && $r->hasHeader('Authorization', 'Bearer access-1'));

        $status = app(Connection::class)->status(0);
        $this->assertSame([true, 'oauth', null], [$status['connected'], $status['mode'], $status['expires_at']]);
    }

    public function test_a_wrong_or_missing_state_is_refused()
    {
        $this->fakeSmartThings([Http::response($this->tokens('a', 'r'))]);
        $this->withSession(['smartthings_oauth_state' => 'the-real-state'])
            ->get('/trackers/smartthings/callback?code=abc&state=forged')
            ->assertRedirect('/trackers');
        $this->get('/trackers/smartthings/callback?code=abc&state=')->assertRedirect('/trackers');
        Http::assertNothingSent();
        $this->assertFalse(app(Connection::class)->status(0)['connected']);
    }

    public function test_the_access_token_renews_itself_with_the_refresh_token()
    {
        $this->fakeSmartThings([
            Http::response($this->tokens('access-1', 'refresh-1')),
            Http::response($this->tokens('access-2', 'refresh-2')),
            Http::response($this->tokens('access-3', 'refresh-3')),
        ]);
        $this->signIn();
        $connection = app(Connection::class);

        $this->assertSame('access-1', $connection->token()); // still fresh: no call

        $this->travel(23)->hours(); // under an hour left → renew
        $this->assertSame('access-2', $connection->token());
        Http::assertSent(fn (Request $r) => $r->url() === 'https://api.smartthings.com/oauth/token'
            && $r['grant_type'] === 'refresh_token' && $r['refresh_token'] === 'refresh-1');

        // Refresh tokens are single-use: the next renewal uses the new one.
        $this->travel(24)->hours();
        $this->assertSame('access-3', $connection->token());
        Http::assertSent(fn (Request $r) => ($r['refresh_token'] ?? null) === 'refresh-2');
    }

    public function test_a_revoked_sign_in_asks_to_connect_again()
    {
        $this->fakeSmartThings([
            Http::response($this->tokens('access-1', 'refresh-1')),
            Http::response(['error' => 'invalid_grant'], 400),
        ]);
        $this->signIn();
        $this->travel(2)->days();

        $connection = app(Connection::class);
        $this->assertNull($connection->token());

        $status = $connection->status(0);
        $this->assertFalse($status['connected']);
        $this->assertStringContainsString('Connect again', $status['last_error']);
    }
}
