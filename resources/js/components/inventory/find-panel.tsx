import { router, useForm } from '@inertiajs/react';
import {
    ExternalLink,
    Loader2,
    MapPinned,
    RefreshCw,
    TriangleAlert,
    Unplug,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { timeAgo } from './tracker-bits';

export type FindStatus = {
    connected: boolean;
    /** SmartThings home (location ID) it's limited to, if chosen. */
    home: string | null;
    last_sync: string | null;
    last_error: string | null;
    located: number | null;
};

function xsrfToken(): string {
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);

    return match ? decodeURIComponent(match[1]) : '';
}

/**
 * Trackers → tag locations through SmartThings Find (unofficial; admins only).
 * Sign-in: open Samsung's page, sign in with the separate account, copy the ms-app://
 * address it ends on, paste it here.
 */
export function FindPanel({ status }: { status: FindStatus }) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [editingHome, setEditingHome] = useState(false);
    const homeForm = useForm({ home: status.home ?? '' });

    if (status.connected) {
        return (
            <div className="flex flex-wrap items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm dark:border-emerald-900 dark:bg-emerald-950">
                <MapPinned className="mt-0.5 size-5 shrink-0 text-emerald-600" />
                <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="font-medium">
                        Tag locations: SmartThings Find connected
                    </p>
                    <p className="text-muted-foreground">
                        {status.located ?? 0} located · updated{' '}
                        {timeAgo(status.last_sync)} · every hour
                        {status.last_error ? ` · ${status.last_error}` : ''}
                    </p>
                    {editingHome ? (
                        <form
                            className="flex flex-wrap items-center gap-2 pt-1"
                            onSubmit={(e) => {
                                e.preventDefault();
                                homeForm.put('/trackers/find/home', {
                                    preserveScroll: true,
                                    onSuccess: () => setEditingHome(false),
                                });
                            }}
                        >
                            <Input
                                value={homeForm.data.home}
                                onChange={(e) =>
                                    homeForm.setData('home', e.target.value)
                                }
                                placeholder="https://my.smartthings.com/location/… (empty = any home)"
                                className="h-9 min-w-0 flex-1 text-xs"
                            />
                            <Button
                                size="sm"
                                type="submit"
                                disabled={homeForm.processing}
                            >
                                Save
                            </Button>
                            {homeForm.errors.home && (
                                <p className="w-full text-xs text-red-600">
                                    {homeForm.errors.home}
                                </p>
                            )}
                        </form>
                    ) : (
                        <p className="text-muted-foreground">
                            Home:{' '}
                            {status.home ? (
                                <span className="font-mono text-xs">
                                    {status.home.slice(0, 8)}…
                                </span>
                            ) : (
                                'any the account can see'
                            )}{' '}
                            ·{' '}
                            <button
                                type="button"
                                className="underline underline-offset-2"
                                onClick={() => setEditingHome(true)}
                            >
                                change
                            </button>
                        </p>
                    )}
                </div>
                <div className="flex gap-2">
                    <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() =>
                            router.post(
                                '/trackers/find/sync',
                                {},
                                {
                                    preserveScroll: true,
                                    onStart: () => setBusy(true),
                                    onFinish: () => setBusy(false),
                                },
                            )
                        }
                    >
                        {busy ? (
                            <Loader2 className="animate-spin" />
                        ) : (
                            <RefreshCw />
                        )}
                        Update now
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Disconnect SmartThings Find"
                        onClick={() =>
                            confirm(
                                'Disconnect SmartThings Find? Last known locations are kept.',
                            ) &&
                            router.delete('/trackers/find', {
                                preserveScroll: true,
                            })
                        }
                    >
                        <Unplug />
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3 text-sm">
                <MapPinned className="size-5 text-muted-foreground" />
                <p className="min-w-0 flex-1 text-muted-foreground">
                    Tag locations aren’t available from SmartThings’ normal
                    connection. Admins can connect SmartThings Find (unofficial)
                    to see where tags are.
                    {status.last_error ? ` (${status.last_error})` : ''}
                </p>
                <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setOpen(true)}
                >
                    Connect SmartThings Find
                </Button>
            </div>
            <FindConnectDialog open={open} onClose={() => setOpen(false)} />
        </>
    );
}

function FindConnectDialog({
    open,
    onClose,
}: {
    open: boolean;
    onClose: () => void;
}) {
    const form = useForm({ address: '', home: '' });
    const [starting, setStarting] = useState(false);
    const [startError, setStartError] = useState<string | null>(null);
    const [started, setStarted] = useState(false);

    const startSignIn = async () => {
        setStarting(true);
        setStartError(null);

        // Open the tab first (browsers block pop-ups opened after a wait).
        const tab = window.open('about:blank', '_blank');

        try {
            const res = await fetch('/trackers/find/start', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-XSRF-TOKEN': xsrfToken(),
                },
            });
            const data = (await res.json()) as {
                url?: string;
                message?: string;
            };

            if (!res.ok || !data.url) {
                throw new Error(
                    data.message ?? `Couldn’t start (${res.status}).`,
                );
            }

            if (tab) {
                tab.location.href = data.url;
            } else {
                window.open(data.url, '_blank');
            }

            setStarted(true);
        } catch (e) {
            tab?.close();
            setStartError(e instanceof Error ? e.message : 'Couldn’t start.');
        } finally {
            setStarting(false);
        }
    };

    const connect = (e: React.FormEvent) => {
        e.preventDefault();
        form.post('/trackers/find/connect', {
            preserveScroll: true,
            onSuccess: () => {
                form.reset();
                onClose();
            },
        });
    };

    return (
        <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
                <form onSubmit={connect} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>Connect SmartThings Find</DialogTitle>
                        <DialogDescription>
                            Do this once, on a computer (not in the Android
                            app). After that it stays connected and updates tag
                            locations every hour.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="flex gap-2 rounded-md bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                        <TriangleAlert className="size-4 shrink-0" />
                        <p>
                            Unofficial: this signs in the way Samsung’s own app
                            does, and Samsung may block it. Use the{' '}
                            <b>separate Samsung account</b> that only has the
                            work tags shared with it, and that isn’t signed in
                            on any phone or watch.
                        </p>
                    </div>

                    <ol className="list-decimal space-y-3 pl-5 text-sm">
                        <li>
                            In this browser, press <b>F12</b> to open the
                            developer tools, go to the <b>Network</b> tab and
                            tick <b>Preserve log</b>. (They follow you into the
                            new tab.)
                        </li>
                        <li className="space-y-2">
                            <span>
                                Open the Samsung sign-in and log in with the
                                separate account.
                            </span>
                            <div>
                                <Button
                                    type="button"
                                    size="sm"
                                    onClick={startSignIn}
                                    disabled={starting}
                                >
                                    {starting ? (
                                        <Loader2 className="animate-spin" />
                                    ) : (
                                        <ExternalLink />
                                    )}
                                    {started
                                        ? 'Open it again'
                                        : 'Open Samsung sign-in'}
                                </Button>
                            </div>
                            {startError && (
                                <p className="text-sm text-red-600">
                                    {startError}
                                </p>
                            )}
                        </li>
                        <li>
                            After signing in, the page ends blank or on an error
                            — that’s expected. In the Network tab (or the
                            Console), find the address that starts with{' '}
                            <code className="rounded bg-muted px-1">
                                ms-app://
                            </code>{' '}
                            and copy all of it. If the browser offers to open an
                            app for it, choose Cancel.
                        </li>
                        <li className="space-y-2">
                            <span>Paste it here:</span>
                            <Input
                                value={form.data.address}
                                onChange={(e) =>
                                    form.setData('address', e.target.value)
                                }
                                placeholder="ms-app://s-1-15-2-…"
                                className="h-11 font-mono text-xs"
                                autoComplete="off"
                                spellCheck={false}
                            />
                            {form.errors.address && (
                                <p className="text-sm text-red-600">
                                    {form.errors.address}
                                </p>
                            )}
                        </li>
                        <li className="space-y-2">
                            <span>
                                Optional: only use one SmartThings home — paste
                                its link from my.smartthings.com.
                            </span>
                            <Input
                                value={form.data.home}
                                onChange={(e) =>
                                    form.setData('home', e.target.value)
                                }
                                placeholder="https://my.smartthings.com/location/…"
                                className="h-11 text-xs"
                                autoComplete="off"
                            />
                            {form.errors.home && (
                                <p className="text-sm text-red-600">
                                    {form.errors.home}
                                </p>
                            )}
                        </li>
                    </ol>

                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={
                                form.processing ||
                                !form.data.address
                                    .trim()
                                    .startsWith('ms-app://')
                            }
                        >
                            {form.processing && (
                                <Loader2 className="animate-spin" />
                            )}
                            Connect
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
