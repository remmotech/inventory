<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Setting;
use App\Models\User;
use App\Services\Backup\Backup;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Process;
use Tests\TestCase;

class BackupTest extends TestCase
{
    use RefreshDatabase;

    /**
     * No wrapping transaction (it blocks the database snapshot, VACUUM INTO): each test gets
     * a brand-new in-memory database instead.
     */
    public function refreshDatabase(): void
    {
        $this->artisan('migrate');
    }

    protected function tearDown(): void
    {
        File::deleteDirectory(storage_path('app/backups'));
        parent::tearDown();
    }

    public function test_an_encrypted_backup_goes_off_site_and_opens_with_the_password()
    {
        Item::create(['name' => 'Backup canary drill', 'quantity' => 1, 'min_quantity' => 0, 'status' => 'available', 'type' => 'sellable']);
        config([
            'inventory.backup.password' => 'correct horse battery staple',
            'inventory.backup.s3' => ['endpoint' => 's3.us-west-004.backblazeb2.com', // no https://: added 'region' => 'us-west-004', 'bucket' => 'remmo-backups', 'key' => 'KEY', 'secret' => 'SECRET', 'prefix' => 'remmo-inventory'],
        ]);
        $old = now()->subDays(40)->toIso8601String();
        $monthly = now()->subDays(40)->format('Y-m').'-01';
        Http::fake([
            '*/remmo-backups/?*' => Http::response('<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>'
                ."<Contents><Key>remmo-inventory/remmo-inventory_old_1.tar.gz.enc</Key><LastModified>{$old}</LastModified><Size>5</Size></Contents>"
                ."<Contents><Key>remmo-inventory/remmo-inventory_{$monthly}_024000.tar.gz.enc</Key><LastModified>{$old}</LastModified><Size>5</Size></Contents>"
                .'</ListBucketResult>'),
            '*' => Http::response(''),
        ]);

        $this->artisan('backup:run')->expectsOutputToContain('and sent off-site')->assertSuccessful();

        $status = Setting::get(Backup::STATUS);
        $this->assertTrue($status['ok'] && $status['offsite']);
        Http::assertSent(fn (Request $r) => $r->method() === 'PUT' && str_contains($r->url(), '/remmo-backups/remmo-inventory/remmo-inventory_')
            && str_starts_with($r->header('Authorization')[0], 'AWS4-HMAC-SHA256 Credential=KEY/'));
        // Old dailies go; the monthly one stays.
        Http::assertSent(fn (Request $r) => $r->method() === 'DELETE' && str_ends_with($r->url(), 'remmo-inventory_old_1.tar.gz.enc'));
        Http::assertNotSent(fn (Request $r) => $r->method() === 'DELETE' && str_contains($r->url(), $monthly));

        // It's not readable without the password, and opens with it.
        $file = storage_path('app/backups/'.$status['file']);
        $this->assertStringNotContainsString('SQLite format', file_get_contents($file, length: 4096));
        $out = storage_path('framework/restore-test');
        File::ensureDirectoryExists($out);
        $r = Process::env(['BACKUP_PASSWORD' => 'correct horse battery staple'])
            ->run(['bash', '-c', 'openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSWORD -in '.escapeshellarg($file).' | tar -xz -C '.escapeshellarg($out)]);
        $this->assertTrue($r->successful(), $r->errorOutput());
        $this->assertFileExists("{$out}/database.sqlite");
        $this->assertDirectoryExists("{$out}/app");
        $pdo = new \PDO('sqlite:'.$out.'/database.sqlite');
        $this->assertSame('Backup canary drill', $pdo->query("select name from items where name = 'Backup canary drill'")->fetchColumn());
        File::deleteDirectory($out);
    }

    public function test_without_a_password_nothing_leaves_the_server()
    {
        config(['inventory.backup.password' => '', 'inventory.backup.s3' => ['endpoint' => 'https://x.example', 'region' => 'r', 'bucket' => 'b', 'key' => 'k', 'secret' => 's']]);
        Http::fake();

        $this->artisan('backup:run')->expectsOutputToContain('on this server only')->assertSuccessful();

        Http::assertNothingSent();
        $this->assertStringContainsString('BACKUP_PASSWORD', Setting::get(Backup::STATUS)['error']);
    }

    public function test_admins_see_the_status_and_can_back_up_now()
    {
        $admin = User::factory()->create(['is_admin' => true]);

        $this->actingAs($admin)->get('/admin/storage')->assertOk()
            ->assertInertia(fn ($page) => $page->where('backup.offsite', false)->where('backup.status', null));
        $this->actingAs(User::factory()->create())->post('/admin/storage/backup')->assertForbidden();
    }
}
