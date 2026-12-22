<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Models\Setting;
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
    public const CUSTOMER_REMINDERS = 'customer_rental_reminders';

    /**
     * Email switches admins control for everyone: setting key => whether it starts on.
     * Customer reminders start off; the team's own emails start on.
     */
    public const ADMIN_EMAILS = [
        self::CUSTOMER_REMINDERS => false,
        'customer_statements' => false,
        'emails_daily_alerts' => true,
        'emails_weekly_summary' => true,
    ];

    /** Whether an admin has this email switched on (see ADMIN_EMAILS). */
    public static function allowed(string $key): bool
    {
        return (bool) Setting::get($key, self::ADMIN_EMAILS[$key] ?? true);
    }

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
                'push_allowed' => ! in_array($key, PushSettings::EMAIL_ONLY, true),
            ])->values(),
            'sentAt' => config('inventory.alerts.daily_at', '08:00'),
            // Admins: email switches for everyone (customer reminders, daily alerts, weekly summary).
            'adminEmails' => $user->is_admin
                ? collect(self::ADMIN_EMAILS)->map(fn ($default, string $key) => self::allowed($key))->all()
                : null,
            // So people see when an admin has turned a kind of email off.
            'emailsOff' => array_keys(array_filter([
                'daily' => ! self::allowed('emails_daily_alerts'),
                'weekly_summary' => ! self::allowed('emails_weekly_summary'),
            ])),
        ]);
    }

    public function update(Request $request): RedirectResponse
    {
        $kinds = array_keys(PushSettings::KINDS);
        $data = $request->validate([
            'email' => ['present', 'array'],
            'email.*' => ['string', Rule::in(array_diff($kinds, PushSettings::PUSH_ONLY))],
            'push' => ['present', 'array'],
            'push.*' => ['string', Rule::in(array_diff($kinds, PushSettings::EMAIL_ONLY))],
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

    /** Admins: switch a kind of email on or off for everyone. */
    public function adminEmails(Request $request): RedirectResponse
    {
        abort_unless($request->user()->is_admin, 403);
        $data = $request->validate([
            'key' => ['required', Rule::in(array_keys(self::ADMIN_EMAILS))],
            'on' => ['required', 'boolean'],
        ]);
        Setting::put($data['key'], $data['on']);
        $what = [
            self::CUSTOMER_REMINDERS => 'Rental reminder emails to customers',
            'customer_statements' => 'Monthly statements to customers',
            'emails_daily_alerts' => 'Daily alert emails',
            'emails_weekly_summary' => 'Weekly summary emails',
        ][$data['key']];
        Inertia::flash('toast', ['type' => 'success', 'message' => "{$what} are ".($data['on'] ? 'on.' : 'off for everyone.')]);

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
