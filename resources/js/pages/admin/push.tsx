import { Head, router, useForm } from '@inertiajs/react';
import { Loader2, Megaphone, Send, Smartphone, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { lastSeen } from '@/lib/when';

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
    emailReady: boolean;
    people: number;
    devices: Device[];
};

export default function AdminPush({
    configured,
    emailReady,
    people,
    devices,
}: Props) {
    const alert = useForm({ title: '', message: '', email: false });
    const test = useForm({ to: '' });
    const [removing, setRemoving] = useState<number | null>(null);

    const send = (e: React.FormEvent) => {
        e.preventDefault();

        const where = [
            'everyone’s Alerts page',
            configured && devices.length > 0
                ? `${devices.length} ${devices.length === 1 ? 'phone' : 'phones'}`
                : null,
            alert.data.email && emailReady ? 'everyone’s email' : null,
        ]
            .filter(Boolean)
            .join(', ');

        if (
            confirm(
                `Send “${alert.data.title}” to ${people} people (${where})?`,
            )
        ) {
            alert.post('/admin/push/announce', {
                preserveScroll: true,
                onSuccess: () => alert.reset(),
            });
        }
    };

    const testPhone = (d: Device) => {
        test.transform(() => ({ to: `device:${d.id}` }));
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

    return (
        <>
            <Head title="Push notifications" />
            <PageShell className="mx-0 max-w-none p-0 md:p-0">
                <PageHeader
                    title="Push notifications"
                    description="Send an alert to everyone. Which daily alerts reach each person is their own choice, in Settings → Notifications."
                />

                {!configured && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                        Phone notifications aren’t switched on on the server
                        (Firebase key file missing — see “Push notifications” in
                        the README). Alerts still reach everyone’s Alerts page
                        and email.
                    </div>
                )}

                <Panel title="Send an alert to everyone">
                    <form onSubmit={send} className="space-y-3 p-4">
                        <Input
                            placeholder="Title, e.g. Stocktake on Friday"
                            value={alert.data.title}
                            maxLength={80}
                            required
                            onChange={(e) =>
                                alert.setData('title', e.target.value)
                            }
                            className="h-11"
                        />
                        {alert.errors.title && (
                            <p className="text-sm text-red-600">
                                {alert.errors.title}
                            </p>
                        )}
                        <textarea
                            placeholder="Message"
                            value={alert.data.message}
                            maxLength={500}
                            required
                            rows={3}
                            onChange={(e) =>
                                alert.setData('message', e.target.value)
                            }
                            className="w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                        />
                        {alert.errors.message && (
                            <p className="text-sm text-red-600">
                                {alert.errors.message}
                            </p>
                        )}
                        <label className="flex min-h-10 items-center gap-3 text-sm">
                            <Checkbox
                                checked={alert.data.email}
                                disabled={!emailReady}
                                onCheckedChange={(v) =>
                                    alert.setData('email', v === true)
                                }
                            />
                            Also email it to everyone
                            {!emailReady && (
                                <span className="text-muted-foreground">
                                    (email isn’t set up)
                                </span>
                            )}
                        </label>
                        <p className="text-xs text-muted-foreground">
                            Goes to all {people} people: their Alerts page
                            {configured && devices.length > 0
                                ? `, and pops up on ${devices.length} ${devices.length === 1 ? 'phone' : 'phones'}`
                                : ''}
                            . This ignores their own alert choices, so keep it
                            for things everyone needs to know.
                        </p>
                        <Button type="submit" disabled={alert.processing}>
                            {alert.processing ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <Megaphone />
                            )}
                            Send to everyone
                        </Button>
                    </form>
                </Panel>

                <Panel title={`Phones (${devices.length})`}>
                    {devices.length === 0 ? (
                        <p className="p-4 text-sm text-muted-foreground">
                            No phones yet. A phone appears here after someone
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
                                            opened {lastSeen(d.last_seen_at)}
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
                                        onClick={() => testPhone(d)}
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
    breadcrumbs: [
        { title: 'Settings', href: '/settings/profile' },
        { title: 'Push notifications', href: '/admin/push' },
    ],
};
