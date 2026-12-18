import { Head, router, useForm } from '@inertiajs/react';
import { BellRing, Loader2, Send, Smartphone, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';

type Kind = { key: string; label: string; enabled: boolean };

type Device = {
    id: number;
    name: string;
    user: string | null;
    email: string | null;
    is_mine: boolean;
    last_seen_at: string | null;
};

type Props = {
    configured: boolean;
    kinds: Kind[];
    devices: Device[];
};

function ago(iso: string | null): string {
    if (!iso) {
        return 'never';
    }

    const days = Math.floor(
        (Date.now() - new Date(iso).getTime()) / 86_400_000,
    );

    return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

export default function AdminPush({ configured, kinds, devices }: Props) {
    const settings = useForm({
        kinds: kinds.filter((k) => k.enabled).map((k) => k.key),
    });

    const test = useForm({ to: 'me', title: '', body: '' });
    const [removing, setRemoving] = useState<number | null>(null);

    const toggle = (key: string, on: boolean) =>
        settings.setData(
            'kinds',
            on
                ? [...settings.data.kinds, key]
                : settings.data.kinds.filter((k) => k !== key),
        );

    const sendTest = (to: string) => {
        test.transform((d) => ({ ...d, to }));
        test.post('/admin/push/test', { preserveScroll: true });
    };

    const remove = (d: Device) => {
        if (!confirm(`Stop sending notifications to ${d.name} (${d.user})?`)) {
            return;
        }

        setRemoving(d.id);
        router.delete(`/admin/push/devices/${d.id}`, {
            preserveScroll: true,
            onFinish: () => setRemoving(null),
        });
    };

    const hasMine = devices.some((d) => d.is_mine);

    return (
        <>
            <Head title="Push notifications" />
            <PageShell className="max-w-3xl">
                <PageHeader
                    title="Push notifications"
                    description="Alerts sent to phones with the Android app, even when the app is closed."
                />

                {!configured && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                        <p className="font-medium">
                            Push isn’t switched on yet on the server.
                        </p>
                        <p className="mt-1">
                            Upload the Firebase key file to{' '}
                            <code className="rounded bg-amber-100 px-1 dark:bg-amber-900/60">
                                storage/app/private/firebase-service-account.json
                            </code>{' '}
                            — see “Push notifications” in the README. You can
                            still choose the settings below.
                        </p>
                    </div>
                )}

                <Panel title="What gets pushed">
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            settings.put('/admin/push', {
                                preserveScroll: true,
                            });
                        }}
                        className="space-y-1 p-4"
                    >
                        <p className="pb-2 text-sm text-muted-foreground">
                            The daily alert check (rentals, batteries, low
                            stock) always shows on the Alerts page. Ticked types
                            are also pushed to phones.
                        </p>
                        {kinds.map((k) => (
                            <label
                                key={k.key}
                                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-muted/50"
                            >
                                <Checkbox
                                    checked={settings.data.kinds.includes(
                                        k.key,
                                    )}
                                    onCheckedChange={(v) =>
                                        toggle(k.key, v === true)
                                    }
                                />
                                <span className="text-sm">{k.label}</span>
                            </label>
                        ))}
                        <div className="pt-3">
                            <Button
                                type="submit"
                                disabled={
                                    settings.processing || !settings.isDirty
                                }
                            >
                                {settings.processing && (
                                    <Loader2 className="animate-spin" />
                                )}
                                Save
                            </Button>
                        </div>
                    </form>
                </Panel>

                <Panel title="Send a test">
                    <div className="space-y-3 p-4">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <Input
                                placeholder="Title (optional)"
                                value={test.data.title}
                                maxLength={80}
                                onChange={(e) =>
                                    test.setData('title', e.target.value)
                                }
                            />
                            <Input
                                placeholder="Message (optional)"
                                value={test.data.body}
                                maxLength={300}
                                onChange={(e) =>
                                    test.setData('body', e.target.value)
                                }
                            />
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button
                                type="button"
                                onClick={() => sendTest('me')}
                                disabled={test.processing || !configured}
                            >
                                {test.processing ? (
                                    <Loader2 className="animate-spin" />
                                ) : (
                                    <Send />
                                )}
                                Send to my phone
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => {
                                    if (
                                        confirm(
                                            'Send this test to every phone that has the app?',
                                        )
                                    ) {
                                        sendTest('all');
                                    }
                                }}
                                disabled={test.processing || !configured}
                            >
                                <BellRing /> Send to everyone
                            </Button>
                        </div>
                        {configured && !hasMine && (
                            <p className="text-sm text-muted-foreground">
                                Your phone isn’t listed yet: open the Android
                                app, log in, and tap “Allow” when it asks about
                                notifications.
                            </p>
                        )}
                    </div>
                </Panel>

                <Panel title={`Phones (${devices.length})`}>
                    {devices.length === 0 ? (
                        <p className="p-4 text-sm text-muted-foreground">
                            No phones yet. Each phone appears here after someone
                            opens the Android app and allows notifications.
                        </p>
                    ) : (
                        <ul className="divide-y">
                            {devices.map((d) => (
                                <li
                                    key={d.id}
                                    className="flex items-center gap-3 px-4 py-3"
                                >
                                    <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                                        <Smartphone className="size-4" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-medium">
                                            {d.name}
                                            {d.is_mine && (
                                                <span className="ml-2 text-xs font-normal text-muted-foreground">
                                                    (you)
                                                </span>
                                            )}
                                        </p>
                                        <p className="truncate text-xs text-muted-foreground">
                                            {d.user ?? 'Unknown user'} · last
                                            opened {ago(d.last_seen_at)}
                                        </p>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        title="Send a test to this phone"
                                        aria-label={`Send a test to ${d.name}`}
                                        disabled={
                                            test.processing || !configured
                                        }
                                        onClick={() =>
                                            sendTest(`device:${d.id}`)
                                        }
                                    >
                                        <Send />
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        title="Remove this phone"
                                        aria-label={`Remove ${d.name}`}
                                        disabled={removing === d.id}
                                        onClick={() => remove(d)}
                                    >
                                        <Trash2 />
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </Panel>
            </PageShell>
        </>
    );
}

AdminPush.layout = {
    breadcrumbs: [{ title: 'Push notifications', href: '/admin/push' }],
};
