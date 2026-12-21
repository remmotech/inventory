<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class AndroidAppTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Storage::fake('local');
    }

    /** A file that looks like an APK (APKs are zip files: they start with "PK"). */
    private function fakeApk(?string $path = null): string
    {
        $path ??= tempnam(sys_get_temp_dir(), 'apk').'.apk';
        file_put_contents($path, "PK\x03\x04".str_repeat('x', 4096));

        return $path;
    }

    public function test_nothing_published_yet()
    {
        $this->getJson('/app/android/latest')->assertOk()->assertJson(['available' => false]);
        $this->get('/app/android/download')->assertNotFound();
    }

    public function test_publish_a_file_then_the_app_sees_the_update_and_can_download_it()
    {
        $apk = $this->fakeApk();
        $this->artisan('android:publish', ['file' => $apk, '--build' => 3, '--app-version' => '1.0.3'])
            ->assertSuccessful();

        // Public: the app checks before anyone logs in. The fingerprint lets the app check
        // the download before installing it itself.
        $this->getJson('/app/android/latest')
            ->assertOk()
            ->assertJson(['available' => true, 'version_code' => 3, 'version_name' => '1.0.3', 'test' => false])
            ->assertJsonPath('url', url('/app/android/download'))
            ->assertJsonPath('sha256', hash_file('sha256', $apk));

        $this->get('/app/android/download')
            ->assertOk()
            ->assertHeader('Content-Type', 'application/vnd.android.package-archive')
            ->assertDownload('remmo-inventory-1.0.3.apk');
    }

    public function test_an_older_build_or_a_non_apk_is_refused()
    {
        $this->artisan('android:publish', ['file' => $this->fakeApk(), '--build' => 5, '--app-version' => '1.0.5'])->assertSuccessful();
        $this->artisan('android:publish', ['file' => $this->fakeApk(), '--build' => 4])->assertFailed();

        $notApk = tempnam(sys_get_temp_dir(), 'txt');
        file_put_contents($notApk, str_repeat('hello', 500));
        $this->artisan('android:publish', ['file' => $notApk, '--build' => 6])->assertFailed();

        $this->getJson('/app/android/latest')->assertJsonPath('version_code', 5);
    }

    public function test_publish_the_newest_github_release()
    {
        config(['inventory.android.github_token' => 'ghs_test', 'inventory.android.github_repo' => 'remmotech/inventory']);
        Http::preventStrayRequests();
        Http::fake([
            'api.github.com/repos/remmotech/inventory/releases?*' => Http::response([
                ['tag_name' => 'v2-website', 'assets' => []],
                ['tag_name' => 'android-1.0.7-build7', 'assets' => [['id' => 99, 'name' => 'remmo-inventory-1.0.7-test.apk']]],
            ]),
            'api.github.com/repos/remmotech/inventory/releases/assets/99' => Http::response("PK\x03\x04".str_repeat('x', 4096)),
        ]);

        $this->artisan('android:publish')->assertSuccessful();

        Http::assertSent(fn ($r) => str_contains($r->url(), 'releases/assets/99')
            && $r->hasHeader('Accept', 'application/octet-stream')
            && $r->hasHeader('Authorization', 'Bearer ghs_test'));
        $this->getJson('/app/android/latest')->assertJson(['version_code' => 7, 'version_name' => '1.0.7', 'test' => true]);
    }

    public function test_public_repo_needs_no_token()
    {
        config(['inventory.android.github_token' => null, 'inventory.android.github_repo' => 'remmotech/inventory']);
        Http::preventStrayRequests();
        Http::fake([
            'api.github.com/repos/remmotech/inventory/releases?*' => Http::response([
                ['tag_name' => 'android-1.0.1-build2', 'assets' => [['id' => 5, 'name' => 'remmo-inventory-1.0.1.apk']]],
            ]),
            'api.github.com/repos/remmotech/inventory/releases/assets/5' => Http::response("PK\x03\x04".str_repeat('x', 4096)),
        ]);

        $this->artisan('android:publish')->assertSuccessful();

        Http::assertSent(fn ($r) => ! $r->hasHeader('Authorization'));
        $this->getJson('/app/android/latest')->assertJson(['version_code' => 2, 'version_name' => '1.0.1', 'test' => false]);
    }

    public function test_private_repo_without_a_token_explains_what_to_do()
    {
        config(['inventory.android.github_token' => null]);
        Http::fake(['api.github.com/*' => Http::response(['message' => 'Not Found'], 404)]);

        $this->artisan('android:publish')->assertFailed()->expectsOutputToContain('ANDROID_GITHUB_TOKEN');
    }

    public function test_settings_page()
    {
        $this->actingAs(User::factory()->create());
        $this->get('/settings/android')->assertOk()->assertInertia(fn ($page) => $page->component('settings/android')->where('latest', null));
    }
}
