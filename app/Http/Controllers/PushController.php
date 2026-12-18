<?php

namespace App\Http\Controllers;

use App\Models\PushDevice;
use App\Models\User;
use App\Services\Push\Pusher;
use App\Support\PushSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Push notifications.
 *  - The Android app registers its Firebase token here (register / unregister).
 *  - Admin → Push: which alert types are pushed, which phones receive them, test pushes.
 */
class PushController extends Controller
{
    public function __construct(private Pusher $pusher) {}

    /** Called by the Android app after the user allows notifications. */
    public function register(Request $request): JsonResponse
    {
        $data = $request->validate([
            'token' => ['required', 'string', 'min:20', 'max:512'],
            'name' => ['nullable', 'string', 'max:120'],
        ]);

        // A phone belongs to whoever is signed in on it now.
        PushDevice::updateOrCreate(
            ['token' => $data['token']],
            ['user_id' => $request->user()->id, 'name' => $data['name'] ?? null, 'last_seen_at' => now()],
        );

        return response()->json(['ok' => true]);
    }

    public function unregister(Request $request): JsonResponse
    {
        $token = (string) $request->validate(['token' => ['required', 'string', 'max:512']])['token'];

        PushDevice::where('token', $token)->where('user_id', $request->user()->id)->delete();

        return response()->json(['ok' => true]);
    }

    public function index(Request $request): Response
    {
        $enabled = PushSettings::enabled();

        return Inertia::render('admin/push', [
            'configured' => $this->pusher->configured(),
            'kinds' => collect(PushSettings::KINDS)->map(fn (string $label, string $key) => [
                'key' => $key,
                'label' => $label,
                'enabled' => in_array($key, $enabled, true),
            ])->values(),
            'devices' => PushDevice::with('user:id,name,email')->latest('last_seen_at')->get()
                ->map(fn (PushDevice $d) => [
                    'id' => $d->id,
                    'name' => $d->name ?: 'Android phone',
                    'user' => $d->user?->name,
                    'email' => $d->user?->email,
                    'is_mine' => $d->user_id === $request->user()->id,
                    'last_seen_at' => $d->last_seen_at?->toIso8601String(),
                ]),
        ]);
    }

    public function update(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'kinds' => ['present', 'array'],
            'kinds.*' => ['string', Rule::in(array_keys(PushSettings::KINDS))],
        ]);

        PushSettings::setEnabled($data['kinds']);
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Push settings saved.']);

        return back();
    }

    public function test(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'to' => ['required', 'string', 'regex:/^(me|all|device:\d+)$/'],
            'title' => ['nullable', 'string', 'max:80'],
            'body' => ['nullable', 'string', 'max:300'],
        ]);

        if (! $this->pusher->configured()) {
            Inertia::flash('toast', ['type' => 'error', 'message' => 'Push isn’t set up on the server yet (Firebase key file missing).']);

            return back();
        }

        $to = match (true) {
            $data['to'] === 'me' => [$request->user()],
            $data['to'] === 'all' => User::all(),
            default => PushDevice::whereKey((int) substr($data['to'], 7))->get(),
        };

        $result = $this->pusher->send(
            $to,
            $data['title'] ?: 'Test notification',
            $data['body'] ?: 'Push notifications from Remmo Inventory are working.',
            '/dashboard',
        );

        $message = match (true) {
            $result['sent'] + $result['failed'] + $result['removed'] === 0 => 'No phones to send to. Open the Android app and allow notifications first.',
            $result['failed'] > 0 => "Sent to {$result['sent']}, failed for {$result['failed']}: {$result['error']}",
            default => "Sent to {$result['sent']} ".str('phone')->plural($result['sent']).'.'
                .($result['removed'] ? " Removed {$result['removed']} that no longer have the app." : ''),
        };

        Inertia::flash('toast', ['type' => $result['failed'] || $result['sent'] === 0 ? 'error' : 'success', 'message' => $message]);

        return back();
    }

    public function destroyDevice(PushDevice $device): RedirectResponse
    {
        $device->delete();
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Phone removed. It will sign up again the next time the app is opened there.']);

        return back();
    }
}
