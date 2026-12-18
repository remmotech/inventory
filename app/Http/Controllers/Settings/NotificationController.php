<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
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
        $mine = $request->user()->emailAlertKinds();

        return Inertia::render('settings/notifications', [
            'email' => $request->user()->email,
            'emailReady' => self::emailReady(),
            'kinds' => collect(PushSettings::KINDS)->map(fn (string $label, string $key) => [
                'key' => $key,
                'label' => $label,
                'email' => in_array($key, $mine, true),
            ])->values(),
            'sentAt' => config('inventory.alerts.daily_at', '08:00'),
        ]);
    }

    public function update(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'email' => ['present', 'array'],
            'email.*' => ['string', Rule::in(array_keys(PushSettings::KINDS))],
        ]);

        $request->user()->forceFill(['email_alerts' => array_values(array_unique($data['email']))])->save();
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

    /** A real mail service is set up (not the "log" placeholder) and alert emails aren't switched off. */
    public static function emailReady(): bool
    {
        return (bool) config('inventory.alerts.mail')
            && ! in_array(config('mail.default'), ['log', 'array', null], true);
    }
}
