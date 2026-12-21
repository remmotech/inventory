<?php

namespace App\Http\Controllers;

use App\Models\PushDevice;
use App\Models\User;
use App\Services\Push\Pusher;
use App\Notifications\Announcement;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Notification;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Push notifications.
 *  - The Android app registers its Firebase token here (register / unregister).
 *  - Admin → Push: send an alert to everyone, see the phones, test pushes.
 *    (Which alerts each person gets on their phone is their own choice in Settings → Notifications.)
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
        return Inertia::render('admin/push', [
            'configured' => $this->pusher->configured(),
            'emailReady' => ! in_array(config('mail.default'), ['log', 'array', null], true),
            'people' => User::count(),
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

    /**
     * Send an alert to everyone: it shows on everyone's Alerts page, pops up on every phone with
     * the app, and is emailed to everyone if ticked. Not affected by people's own alert choices.
     */
    public function announce(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:80'],
            'message' => ['required', 'string', 'max:500'],
            'email' => ['boolean'],
        ]);

        $users = User::all();
        $phones = PushDevice::count();

        Notification::send($users, new Announcement(
            title: $data['title'],
            message: $data['message'],
            from: $request->user()->name,
            email: (bool) ($data['email'] ?? false),
        ));

        $parts = [str('person')->plural($users->count())->prepend($users->count().' ')->toString()];

        if ($this->pusher->configured() && $phones > 0) {
            $parts[] = "{$phones} ".str('phone')->plural($phones);
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Alert sent to '.implode(' and ', $parts).'.']);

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
            ($data['title'] ?? null) ?: 'Test notification',
            ($data['body'] ?? null) ?: 'Push notifications from Remmo Inventory are working.',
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
