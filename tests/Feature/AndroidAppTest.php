<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\Process;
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
        $this->artisan('android:publish', ['file' => $this->fakeApk(), '--build' => 3, '--app-version' => '1.0.3'])
            ->assertSuccessful();

        // Public: the app checks before anyone logs in.
        $this->getJson('/app/android/latest')
            ->assertOk()
            ->assertJson(['available' => true, 'version_code' => 3, 'version_name' => '1.0.3', 'test' => false])
            ->assertJsonPath('url', url('/app/android/download'));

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
        Process::fake([
            'gh release list *' => Process::result(json_encode([
                ['tagName' => 'v2-website', 'isPrerelease' => false],
                ['tagName' => 'android-1.0.7-build7', 'isPrerelease' => true],
            ])),
            'gh release download *' => function (PendingProcess $process) {
                $this->fakeApk(storage_path('app/android/download/remmo-inventory-1.0.7-test.apk'));

                return Process::result();
            },
        ]);

        $this->artisan('android:publish')->assertSuccessful();

        Process::assertRan(fn (PendingProcess $p) => is_array($p->command) && in_array('android-1.0.7-build7', $p->command, true));
        $this->getJson('/app/android/latest')->assertJson(['version_code' => 7, 'version_name' => '1.0.7', 'test' => true]);
    }

    public function test_settings_page()
    {
        $this->actingAs(User::factory()->create());
        $this->get('/settings/android')->assertOk()->assertInertia(fn ($page) => $page->component('settings/android')->where('latest', null));
    }
}
