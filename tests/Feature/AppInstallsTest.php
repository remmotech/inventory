<?php

namespace Tests\Feature;

use App\Http\Controllers\AppInstallController;
use App\Models\AppInstall;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AppInstallsTest extends TestCase
{
    use RefreshDatabase;

    private const UA = 'Mozilla/5.0 (Linux; Android 14; SM-S711U Build/UP1A.231005.007; wv) AppleWebKit/537.36';

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    private function checkin(User $user, string $id, string $version, int $build)
    {
        return $this->actingAs($user)->withHeader('User-Agent', self::UA)
            ->postJson('/app/checkin', ['install_id' => $id, 'version' => $version, 'build' => $build]);
    }

    public function test_the_app_reports_its_version_each_time_it_opens()
    {
        $this->postJson('/app/checkin', ['install_id' => str_repeat('a', 36), 'version' => '1.1.0', 'build' => 3])->assertUnauthorized();

        $user = User::factory()->create();
        $id = '6f1c2b9e-1234-4abc-9def-0123456789ab';

        $this->checkin($user, $id, '1.0.1', 2)->assertOk();
        $this->travel(2)->days();
        $this->checkin($user, $id, '1.1.0', 3)->assertOk();

        $install = AppInstall::sole();
        $this->assertSame(['1.1.0', 3, 'SM-S711U', '14'], [$install->app_version, $install->app_build, $install->device, $install->android_version]);
        $this->assertTrue($install->first_seen_at->lt($install->last_seen_at));

        $this->checkin($user, 'bad id!', '1.1.0', 3)->assertUnprocessable();
    }

    public function test_admins_see_installs_and_versions()
    {
        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();
        $other = User::factory()->create();

        $this->checkin($admin, str_repeat('a', 36), '1.1.0', 3);
        $this->checkin($other, str_repeat('b', 36), '1.0.1', 2);
        $this->checkin($other, str_repeat('c', 36), '1.0.0', 1);
        AppInstall::where('install_id', str_repeat('c', 36))->update(['last_seen_at' => now()->subDays(60)]);

        // The phones list is on Settings → Android app, for admins only.
        $this->actingAs($other)->get('/settings/android')->assertOk()->assertInertia(fn ($page) => $page->where('installs', null));
        $this->actingAs($admin)->get('/admin/installs')->assertRedirect('/settings/android#phones');

        $this->actingAs($admin)->get('/settings/android')->assertOk()
            ->assertInertia(fn ($page) => $page->component('settings/android')
                ->where('installs.summary.online', 2)
                ->where('installs.summary.active', 2)
                ->where('installs.summary.people', 2)
                ->where('installs.summary.total', 3)
                ->has('installs.versions', 2)
                ->where('installs.versions.0.version', '1.1.0')
                ->has('installs.installs', 3));

        $this->travel(5)->minutes();
        $this->actingAs($admin)->get('/settings/android')
            ->assertInertia(fn ($page) => $page->where('installs.summary.online', 0)->where('installs.installs.0.online', false));

        $this->actingAs($other)->delete('/admin/installs/'.AppInstall::first()->id)->assertForbidden();
        $this->actingAs($admin)->delete('/admin/installs/'.AppInstall::first()->id)->assertRedirect();
        $this->assertSame(2, AppInstall::count());
    }

    public function test_phone_model_is_read_from_the_user_agent()
    {
        $this->assertSame(['SM-S711U', '14'], AppInstallController::fromUserAgent(self::UA));
        $this->assertSame([null, '10'], AppInstallController::fromUserAgent('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36'));
        $this->assertSame([null, null], AppInstallController::fromUserAgent('curl/8.0'));
    }
}
