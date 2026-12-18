import { Head, useForm } from '@inertiajs/react';
import { Loader2, Mail } from 'lucide-react';
import Heading from '@/components/heading';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';

type Kind = { key: string; label: string; email: boolean };

type Props = {
    email: string;
    emailReady: boolean;
    kinds: Kind[];
    sentAt: string;
};

export default function NotificationSettings({
    email,
    emailReady,
    kinds,
    sentAt,
}: Props) {
    const form = useForm({
        email: kinds.filter((k) => k.email).map((k) => k.key),
    });
    const test = useForm({});

    const toggle = (key: string, on: boolean) =>
        form.setData(
            'email',
            on
                ? [...form.data.email, key]
                : form.data.email.filter((k) => k !== key),
        );

    const all = form.data.email.length === kinds.length;

    return (
        <>
            <Head title="Notifications" />
            <div className="space-y-6">
                <Heading
                    variant="small"
                    title="Email alerts"
                    description={`Choose which alerts are emailed to ${email}. The alert check runs every day at ${sentAt}; you only get an email when one of your choices comes up.`}
                />

                {!emailReady && (
                    <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                        Email isn’t switched on on the server yet. You can still
                        choose, and emails start once it is.
                    </p>
                )}

                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        form.put('/settings/notifications', {
                            preserveScroll: true,
                        });
                    }}
                    className="space-y-1"
                >
                    {kinds.map((k) => (
                        <label
                            key={k.key}
                            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-muted/50"
                        >
                            <Checkbox
                                checked={form.data.email.includes(k.key)}
                                onCheckedChange={(v) =>
                                    toggle(k.key, v === true)
                                }
                            />
                            <span className="text-sm">{k.label}</span>
                        </label>
                    ))}

                    <button
                        type="button"
                        className="px-2 pt-1 text-sm text-primary underline-offset-4 hover:underline"
                        onClick={() =>
                            form.setData(
                                'email',
                                all ? [] : kinds.map((k) => k.key),
                            )
                        }
                    >
                        {all ? 'Untick all' : 'Tick all'}
                    </button>

                    <div className="flex flex-wrap gap-2 pt-4">
                        <Button
                            type="submit"
                            disabled={form.processing || !form.isDirty}
                        >
                            {form.processing && (
                                <Loader2 className="animate-spin" />
                            )}
                            Save
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            disabled={test.processing || !emailReady}
                            onClick={() =>
                                test.post('/settings/notifications/test', {
                                    preserveScroll: true,
                                })
                            }
                        >
                            {test.processing ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <Mail />
                            )}
                            Send me a test email
                        </Button>
                    </div>
                </form>

                <p className="text-sm text-muted-foreground">
                    Alerts always show on the Alerts page too. Phone
                    notifications for the Android app are chosen by an admin.
                </p>
            </div>
        </>
    );
}

NotificationSettings.layout = {
    breadcrumbs: [{ title: 'Notifications', href: '/settings/notifications' }],
};
