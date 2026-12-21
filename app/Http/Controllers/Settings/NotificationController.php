<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Services\Push\Pusher;
use App\Support\PushSettings;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use Throwable;

/** Settings → Notifications: each person picks the alert emails they want. */
class NotificationController extends Controller
{
    public function edit(Request $request): Response
    {
        $user = $request->user();
        $email = $user->emailAlertKinds();
        $push = $user->pushAlertKinds();

        return Inertia::render('settings/notifications', [
            'email' => $user->email,
            'emailReady' => self::emailReady(),
            'pushReady' => app(Pusher::class)->configured(),
            'phones' => $user->pushDevices()->count(),
            'kinds' => collect(PushSettings::KINDS)->map(fn (string $label, string $key) => [
                'key' => $key,
                'label' => $label,
                'email' => in_array($key, $email, true),
                'email_allowed' => ! in_array($key, PushSettings::PUSH_ONLY, true),
                'push' => in_array($key, $push, true),
            ])->values(),
            'sentAt' => config('inventory.alerts.daily_at', '08:00'),
        ]);
    }

    public function update(Request $request): RedirectResponse
    {
        $kinds = array_keys(PushSettings::KINDS);
        $data = $request->validate([
            'email' => ['present', 'array'],
            'email.*' => ['string', Rule::in(array_diff($kinds, PushSettings::PUSH_ONLY))],
            'push' => ['present', 'array'],
            'push.*' => ['string', Rule::in($kinds)],
        ]);

        $request->user()->forceFill([
            'email_alerts' => array_values(array_unique($data['email'])),
            'push_alerts' => array_values(array_unique($data['push'])),
        ])->save();
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Notification settings saved.']);

        return back();
    }

    public function test(Request $request): RedirectResponse
    {
        $user = $request->user();

        if (! self::emailReady()) {
            Inertia::flash('toast', ['type' => 'error', 'message' => 'Email isn’t switched on on the server yet.']);

            return back();
        }

        try {
            Mail::raw(
                "Hi {$user->name},\n\nThis is a test email from Remmo Inventory. Alert emails will arrive at this address.\n\nChange them any time in Settings → Notifications: ".url('/settings/notifications'),
                fn ($m) => $m->to($user->email, $user->name)->subject('Test email from Remmo Inventory'),
            );
        } catch (Throwable $e) {
            report($e);
            Inertia::flash('toast', ['type' => 'error', 'message' => 'The email could not be sent: '.$e->getMessage()]);

            return back();
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => "Test email sent to {$user->email}."]);

        return back();
    }

    /** "Send a test to my phone". */
    public function testPush(Request $request, Pusher $pusher): RedirectResponse
    {
        if (! $pusher->configured()) {
            Inertia::flash('toast', ['type' => 'error', 'message' => 'Phone notifications aren’t switched on on the server yet.']);

            return back();
        }

        $result = $pusher->send([$request->user()], 'Test notification', 'Notifications from Remmo Inventory reach this phone.', '/settings/notifications');

        Inertia::flash('toast', match (true) {
            $result['sent'] + $result['failed'] + $result['removed'] === 0 => ['type' => 'error', 'message' => 'No phone yet: open the Android app, log in and allow notifications.'],
            $result['failed'] > 0 => ['type' => 'error', 'message' => "Couldn’t reach your phone: {$result['error']}"],
            default => ['type' => 'success', 'message' => 'Test sent to '.$result['sent'].' '.str('phone')->plural($result['sent']).'.'],
        });

        return back();
    }

    /** A real mail service is set up (not the "log" placeholder) and alert emails aren't switched off. */
    public static function emailReady(): bool
    {
        return (bool) config('inventory.alerts.mail')
            && ! in_array(config('mail.default'), ['log', 'array', null], true);
    }
}
