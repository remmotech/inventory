<?php

namespace App\Http\Controllers;

use App\Models\Item;
use App\Models\ItemPhoto;
use App\Models\Message;
use App\Models\RentalPhoto;
use App\Models\User;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Admin → Storage: what takes up the server's disk (chat files, photos, the database,
 * logs), who uses how much for chat files, and clean-up tools.
 */
class StorageController extends Controller
{
    public function index(): Response
    {
        $root = storage_path();
        $db = config('database.connections.sqlite.database');
        $dbBytes = collect([$db, "{$db}-wal", "{$db}-shm"])->filter(fn ($f) => is_string($f) && is_file($f))->sum(fn ($f) => filesize($f));

        $perPerson = Message::whereIn('kind', Message::ATTACHMENT_KINDS)->whereNull('deleted_at')
            ->get(['user_id', 'meta', 'kind'])
            ->groupBy('user_id')
            ->map(fn ($msgs, $userId) => [
                'user_id' => (int) $userId,
                'files' => $msgs->count(),
                'voice' => $msgs->where('kind', 'voice')->count(),
                'bytes' => (int) $msgs->sum(fn (Message $m) => (int) ($m->meta['bytes'] ?? 0)),
            ]);
        $names = User::whereIn('id', $perPerson->keys())->pluck('name', 'id');
        $orphans = $this->orphans();

        return Inertia::render('admin/storage', [
            'disk' => [
                'total' => (int) (@disk_total_space($root) ?: 0),
                'free' => (int) (@disk_free_space($root) ?: 0),
            ],
            'parts' => [
                ['key' => 'chat', 'label' => 'Chat files and voice notes', 'bytes' => $this->size(Storage::disk('local')->path('chat-files'))],
                ['key' => 'items', 'label' => 'Item photos', 'bytes' => $this->size(Storage::disk('public')->path('items'))],
                ['key' => 'rentals', 'label' => 'Rental condition photos', 'bytes' => $this->size(Storage::disk('public')->path('rentals'))],
                ['key' => 'database', 'label' => 'Database', 'bytes' => $dbBytes],
                ['key' => 'logs', 'label' => 'Logs', 'bytes' => $this->size(storage_path('logs'))],
            ],
            'people' => $perPerson->map(fn ($p) => [...$p, 'name' => $names[$p['user_id']] ?? 'Former member'])->sortByDesc('bytes')->values(),
            'limitPerPerson' => 1024 * 1024 * 1024,
            'orphans' => ['count' => count($orphans), 'bytes' => (int) collect($orphans)->sum(fn ($f) => @filesize($f) ?: 0)],
            'oldChatFiles' => collect([3, 6, 12])->mapWithKeys(fn ($m) => [$m => $this->oldChatFiles($m)->count()]),
            'backup' => [
                'status' => \App\Models\Setting::get(\App\Services\Backup\Backup::STATUS),
                'offsite' => \App\Services\Backup\S3::fromConfig() !== null,
                'encrypted' => filled(config('inventory.backup.password')),
                'running' => \Illuminate\Support\Facades\Cache::has('backup:running'),
            ],
        ]);
    }

    /** Back up now (runs after the page answers; the status shows when it's done). */
    public function backupNow(): RedirectResponse
    {
        if (\Illuminate\Support\Facades\Cache::add('backup:running', true, now()->addHour())) {
            dispatch(function () {
                try {
                    \Illuminate\Support\Facades\Artisan::call('backup:run');
                } finally {
                    \Illuminate\Support\Facades\Cache::forget('backup:running');
                }
            })->afterResponse();
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Backing up… this page shows when it’s done.']);

        return back();
    }

    /** Delete files on disk that nothing points to any more (left over from deletes or failed uploads). */
    public function cleanOrphans(): RedirectResponse
    {
        $files = $this->orphans();
        $bytes = 0;

        foreach ($files as $f) {
            $bytes += @filesize($f) ?: 0;
            @unlink($f);
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => count($files).' leftover file(s) removed, '.$this->human($bytes).' freed.']);

        return back();
    }

    /** Delete chat files and voice notes older than some months (the messages say "deleted"). */
    public function cleanOldChatFiles(Request $request): RedirectResponse
    {
        $months = (int) $request->validate(['months' => ['required', 'integer', 'in:3,6,12']])['months'];
        $count = 0;

        $this->oldChatFiles($months)->chunkById(200, function ($messages) use (&$count) {
            foreach ($messages as $m) {
                DB::transaction(function () use ($m) {
                    $m->forgetAttachment();
                    $m->forceFill(['body' => '', 'cipher' => null, 'meta' => null, 'deleted_at' => now()])->save();
                    $m->reactions()->delete();
                });
                $count++;
            }
        });

        Inertia::flash('toast', ['type' => 'success', 'message' => "{$count} chat file(s) older than {$months} months deleted."]);

        return back();
    }

    /** Empty the log files (they only help with fixing problems). */
    public function clearLogs(): RedirectResponse
    {
        foreach (File::glob(storage_path('logs/*.log')) as $f) {
            str_ends_with($f, '/laravel.log') ? @file_put_contents($f, '') : @unlink($f);
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Logs cleared.']);

        return back();
    }

    /** @return \Illuminate\Database\Eloquent\Builder<Message> */
    private function oldChatFiles(int $months)
    {
        return Message::whereIn('kind', Message::ATTACHMENT_KINDS)->whereNull('deleted_at')
            ->where('created_at', '<', now()->subMonths($months));
    }

    /** @return list<string> absolute paths of files nothing refers to */
    private function orphans(): array
    {
        $out = [];

        // Chat files: named by the id in their message.
        $known = Message::whereIn('kind', Message::ATTACHMENT_KINDS)->whereNull('deleted_at')->get(['meta'])
            ->map(fn (Message $m) => $m->meta['file'] ?? null)->filter()->flip();
        $chatDir = Storage::disk('local')->path('chat-files');

        foreach (is_dir($chatDir) ? File::files($chatDir) : [] as $f) {
            // Brand-new files may belong to an upload still being saved.
            if (! isset($known[$f->getFilename()]) && $f->getMTime() < time() - 3600) {
                $out[] = $f->getPathname();
            }
        }

        // Photos on the public disk.
        $used = ItemPhoto::pluck('path')->merge(Item::whereNotNull('photo_path')->pluck('photo_path'))
            ->merge(RentalPhoto::query()->get()->map(fn ($p) => $p->getRawOriginal('path')))
            ->map(fn ($p) => ltrim((string) $p, '/'))->flip();
        $public = Storage::disk('public');

        foreach (['items', 'rentals'] as $dir) {
            foreach ($public->exists($dir) ? $public->allFiles($dir) : [] as $path) {
                if (! isset($used[$path]) && @filemtime($public->path($path)) < time() - 3600) {
                    $out[] = $public->path($path);
                }
            }
        }

        return $out;
    }

    private function size(string $dir): int
    {
        if (! is_dir($dir)) {
            return 0;
        }

        $bytes = 0;

        foreach (File::allFiles($dir) as $f) {
            $bytes += $f->getSize();
        }

        return $bytes;
    }

    private function human(int $bytes): string
    {
        $units = ['B', 'KB', 'MB', 'GB', 'TB'];
        $i = $bytes > 0 ? min(4, (int) floor(log($bytes, 1024))) : 0;

        return round($bytes / (1024 ** $i), 1).' '.$units[$i];
    }
}
