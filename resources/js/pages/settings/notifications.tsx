import { Head, router, useForm } from '@inertiajs/react';
import { Loader2, Mail, Smartphone } from 'lucide-react';
import Heading from '@/components/heading';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';

type Kind = {
    key: string;
    label: string;
    email: boolean;
    email_allowed?: boolean;
    push: boolean;
    push_allowed?: boolean;
};

type Props = {
    email: string;
    emailReady: boolean;
    pushReady: boolean;
    phones: number;
    kinds: Kind[];
    sentAt: string;
    adminEmails: Record<string, boolean> | null;
    emailsOff: string[];
};

const ADMIN_EMAILS: [string, string, string][] = [
    [
        'emails_daily_alerts',
        'Daily alert emails to the team',
        'Rentals due or overdue, batteries, low stock: for everyone who ticked them above.',
    ],
    [
        'emails_weekly_summary',
        'Weekly summary emails',
        'Monday mornings, for everyone who ticked it above.',
    ],
    [
        'customer_rental_reminders',
        'Rental reminder emails to customers',
        'Customers with an email address get a reminder the day before their rental is due, when it’s overdue, and once a week after while it’s still out.',
    ],
    [
        'customer_statements',
        'Monthly statements to customers',
        'On the 1st, customers with an email address and something to report get what they owe, what’s still out, and last month’s rentals, sales and charges.',
    ],
];

type Channel = 'email' | 'push';

export default function NotificationSettings({
    email,
    emailReady,
    pushReady,
    phones,
    kinds,
    sentAt,
    adminEmails,
    emailsOff,
}: Props) {
    const allowed = (channel: Channel, k: Kind) =>
        channel === 'push'
            ? k.push_allowed !== false
            : k.email_allowed !== false;
    const form = useForm({
        email: kinds.filter((k) => k.email).map((k) => k.key),
        push: kinds.filter((k) => k.push).map((k) => k.key),
    });
    const testEmail = useForm({});
    const testPush = useForm({});

    const toggle = (channel: Channel, key: string, on: boolean) =>
        form.setData(
            channel,
            on
                ? [...form.data[channel], key]
                : form.data[channel].filter((k) => k !== key),
        );

    const all = (channel: Channel) =>
        form.data[channel].length ===
        kinds.filter((k) => allowed(channel, k)).length;
    const setAll = (channel: Channel) =>
        form.setData(
            channel,
            all(channel)
                ? []
                : kinds.filter((k) => allowed(channel, k)).map((k) => k.key),
        );

    return (
        <>
            <Head title="Notifications" />
            <div className="space-y-6">
                <Heading
                    variant="small"
                    title="Alerts"
                    description={`The alert check runs every day at ${sentAt}. Choose what reaches you by email (${email}) and on your phone. Everything always shows on the Alerts page too.`}
                />

                {emailsOff.length > 0 && (
                    <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                        An admin has turned off{' '}
                        {emailsOff
                            .map((k) =>
                                k === 'daily'
                                    ? 'the daily alert emails'
                                    : 'the weekly summary email',
                            )
                            .join(' and ')}{' '}
                        for everyone, so {emailsOff.length > 1 ? 'they' : 'it'}{' '}
                        won’t be sent even if ticked. Phone alerts aren’t
                        affected.
                    </p>
                )}

                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        form.put('/settings/notifications', {
                            preserveScroll: true,
                        });
                    }}
                    className="space-y-4"
                >
                    <div className="overflow-hidden rounded-lg border">
                        <div className="grid grid-cols-[1fr_4.5rem_4.5rem] items-center gap-2 border-b bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground">
                            <span>Alert</span>
                            <button
                                type="button"
                                className="flex flex-col items-center gap-0.5 hover:text-foreground"
                                onClick={() => setAll('email')}
                                title={all('email') ? 'Untick all' : 'Tick all'}
                            >
                                <Mail className="size-4" /> Email
                            </button>
                            <button
                                type="button"
                                className="flex flex-col items-center gap-0.5 hover:text-foreground"
                                onClick={() => setAll('push')}
                                title={all('push') ? 'Untick all' : 'Tick all'}
                            >
                                <Smartphone className="size-4" /> Phone
                            </button>
                        </div>
                        {kinds.map((k) => (
                            <div
                                key={k.key}
                                className="grid min-h-12 grid-cols-[1fr_4.5rem_4.5rem] items-center gap-2 border-b px-3 text-sm last:border-b-0"
                            >
                                <span>
                                    {k.label}
                                    {k.key.startsWith('chat_') && (
                                        <span className="block text-xs text-muted-foreground">
                                            {k.key === 'chat_team'
                                                ? 'Off unless you tick it. Not while you have the chat open.'
                                                : 'Not while you have the chat open.'}
                                        </span>
                                    )}
                                    {k.key === 'app_update' && (
                                        <span className="block text-xs text-muted-foreground">
                                            When a new version comes out (off
                                            unless you tick it)
                                        </span>
                                    )}
                                </span>
                                {k.email_allowed === false ? (
                                    <span
                                        className="flex h-12 items-center justify-center text-muted-foreground"
                                        title="Phone only"
                                    >
                                        —
                                    </span>
                                ) : (
                                    <label className="flex h-12 cursor-pointer items-center justify-center">
                                        <Checkbox
                                            aria-label={`${k.label} by email`}
                                            checked={form.data.email.includes(
                                                k.key,
                                            )}
                                            onCheckedChange={(v) =>
                                                toggle(
                                                    'email',
                                                    k.key,
                                                    v === true,
                                                )
                                            }
                                        />
                                    </label>
                                )}
                                {k.push_allowed === false ? (
                                    <span
                                        className="flex h-12 items-center justify-center text-muted-foreground"
                                        title="Email only"
                                    >
                                        —
                                    </span>
                                ) : (
                                    <label className="flex h-12 cursor-pointer items-center justify-center">
                                        <Checkbox
                                            aria-label={`${k.label} on my phone`}
                                            checked={form.data.push.includes(
                                                k.key,
                                            )}
                                            onCheckedChange={(v) =>
                                                toggle(
                                                    'push',
                                                    k.key,
                                                    v === true,
                                                )
                                            }
                                        />
                                    </label>
                                )}
                            </div>
                        ))}
                    </div>

                    <Button
                        type="submit"
                        disabled={form.processing || !form.isDirty}
                    >
                        {form.processing && (
                            <Loader2 className="animate-spin" />
                        )}
                        Save
                    </Button>
                </form>

                {adminEmails && (
                    <div className="space-y-3 rounded-lg border p-4">
                        <div>
                            <p className="text-sm font-medium">
                                Emails for everyone (admins)
                            </p>
                            <p className="text-sm text-muted-foreground">
                                Switching one off stops it for everybody,
                                whatever they ticked.
                                {!emailReady &&
                                    ' Email isn’t set up on the server yet.'}
                            </p>
                        </div>
                        {ADMIN_EMAILS.map(([key, label, hint]) => (
                            <label
                                key={key}
                                className="flex cursor-pointer items-start gap-3 text-sm"
                            >
                                <Checkbox
                                    className="mt-0.5"
                                    checked={adminEmails[key] ?? false}
                                    onCheckedChange={(v) =>
                                        router.put(
                                            '/settings/notifications/admin-emails',
                                            { key, on: v === true },
                                            { preserveScroll: true },
                                        )
                                    }
                                />
                                <span>
                                    <span className="block font-medium">
                                        {label}
                                    </span>
                                    <span className="block text-xs text-muted-foreground">
                                        {hint}
                                    </span>
                                </span>
                            </label>
                        ))}
                    </div>
                )}

                <div className="space-y-3 rounded-lg border p-4">
                    <p className="text-sm font-medium">Check it works</p>
                    <ul className="space-y-1 text-sm text-muted-foreground">
                        <li>
                            Email:{' '}
                            {emailReady
                                ? `goes to ${email}.`
                                : 'not switched on on the server yet.'}
                        </li>
                        <li>
                            Phone:{' '}
                            {!pushReady
                                ? 'not switched on on the server yet.'
                                : phones > 0
                                  ? `${phones} ${phones === 1 ? 'phone' : 'phones'} signed up.`
                                  : 'no phone yet — open the Android app, log in and tap Allow when it asks about notifications.'}
                        </li>
                    </ul>
                    <div className="flex flex-wrap gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            disabled={testEmail.processing || !emailReady}
                            onClick={() =>
                                testEmail.post('/settings/notifications/test', {
                                    preserveScroll: true,
                                })
                            }
                        >
                            {testEmail.processing ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <Mail />
                            )}
                            Test email
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            disabled={
                                testPush.processing ||
                                !pushReady ||
                                phones === 0
                            }
                            onClick={() =>
                                testPush.post(
                                    '/settings/notifications/test-push',
                                    { preserveScroll: true },
                                )
                            }
                        >
                            {testPush.processing ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <Smartphone />
                            )}
                            Test my phone
                        </Button>
                    </div>
                </div>
            </div>
        </>
    );
}

NotificationSettings.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings' },
        { title: 'Notifications', href: '/settings/notifications' },
    ],
};
