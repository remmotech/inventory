import { router, useForm } from '@inertiajs/react';
import {
    Box,
    Calculator,
    Cloud,
    CloudOff,
    EyeOff,
    KeyRound,
    Loader2,
    LogIn,
    Package,
    RefreshCw,
    TrendingDown,
    Truck,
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
    DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { SmartThingsStatus, Tracker } from '@/types';
import { Pill } from './badges';
import { daysText, formatDate } from './battery';
import { Field } from './fields';

/** "3 h ago", "6 days ago", "5 months ago". */
export function timeAgo(iso: string | null | undefined): string {
    if (!iso) {
        return 'never';
    }

    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    const steps: [number, string][] = [
        [60, 'second'],
        [60, 'minute'],
        [24, 'hour'],
        [30, 'day'],
        [12, 'month'],
        [Infinity, 'year'],
    ];
    let v = s;

    for (const [size, unit] of steps) {
        if (v < size) {
            const n = Math.floor(v);

            return unit === 'second'
                ? 'just now'
                : `${n} ${unit}${n === 1 ? '' : 's'} ago`;
        }

        v /= size;
    }

    return '';
}

export function daysSince(iso: string | null | undefined): number | null {
    return iso
        ? Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
        : null;
}

const levelWords: Record<string, string> = {
    FULL: 'Full',
    HIGH: 'High',
    MEDIUM: 'Medium',
    LOW: 'Low',
    VERY_LOW: 'Very low',
    CRITICAL: 'Critical',
    EMPTY: 'Empty',
};

export const syncedLevelText = (level: string | null) =>
    level ? (levelWords[level] ?? level.replace(/_/g, ' ').toLowerCase()) : '—';

/** One line under the battery bar: the reading and/or the countdown. */
export function batteryText(t: Tracker): string {
    if (t.battery_source === 'synced') {
        return `Tag reports ${syncedLevelText(t.synced_battery_level).toLowerCase()} · ${daysText(t.days_left).toLowerCase()} (predicted)`;
    }

    if (t.battery_source === 'predicted') {
        return `${daysText(t.days_left)} (predicted)`;
    }

    return daysText(t.days_left);
}

/** "in 23 h", "in 40 min", or "expired". */
export function timeUntil(iso: string | null | undefined): string {
    if (!iso) {
        return '';
    }

    const min = Math.round((new Date(iso).getTime() - Date.now()) / 60000);

    if (min <= 0) {
        return 'expired';
    }

    return min < 60
        ? `in ${min} min`
        : `in ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

export const dateTime = (iso: string | null | undefined) =>
    iso
        ? new Date(iso).toLocaleString([], {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
          })
        : '—';

/** Where the level comes from, and how fresh it is. */
export function BatterySourceTag({ tracker: t }: { tracker: Tracker }) {
    if (t.battery_source === 'synced') {
        return (
            <Pill color="blue" className="whitespace-nowrap">
                <Cloud className="size-3" /> Synced ·{' '}
                {timeAgo(t.synced_battery_at)}
            </Pill>
        );
    }

    if (t.battery_source === 'predicted') {
        return (
            <Pill color="indigo" className="whitespace-nowrap">
                <TrendingDown className="size-3" /> Predicted · from{' '}
                {formatDate(t.synced_battery_at)} reading
            </Pill>
        );
    }

    if (t.battery_source === 'estimate') {
        return (
            <Pill color="slate" className="whitespace-nowrap">
                <Calculator className="size-3" /> Estimate · opened{' '}
                {formatDate(t.battery_opened_at)}
            </Pill>
        );
    }

    return (
        <Pill color="slate" className="whitespace-nowrap">
            No battery data
        </Pill>
    );
}

/** "On Sony A7 · out with Maya" / "On Light stand · in inventory" / "Not on an item". */
export function PlacementTag({ tracker: t }: { tracker: Tracker }) {
    if (!t.item) {
        return (
            <Pill color="slate" className="whitespace-nowrap">
                <Box className="size-3" /> Spare · not on an item
            </Pill>
        );
    }

    const rental = t.item.rentals?.[0];

    if (rental || t.item.status === 'rented') {
        return (
            <Pill color="violet" className="max-w-full truncate">
                <Truck className="size-3 shrink-0" />
                <span className="truncate">
                    On {t.item.name} · out
                    {rental ? ` with ${rental.customer_name}` : ' on rental'}
                </span>
            </Pill>
        );
    }

    return (
        <Pill color="teal" className="max-w-full truncate">
            <Package className="size-3 shrink-0" />
            <span className="truncate">On {t.item.name} · in inventory</span>
        </Pill>
    );
}

/** Synced tags only: when a phone last picked it up. Warns after notSeenDays. */
export function LastSeenTag({
    tracker: t,
    notSeenDays,
}: {
    tracker: Tracker;
    notSeenDays: number;
}) {
    if (!t.is_synced) {
        return null;
    }

    const days = daysSince(t.last_seen_at);
    const stale = days === null || (notSeenDays > 0 && days >= notSeenDays);

    return (
        <Pill color={stale ? 'orange' : 'slate'} className="whitespace-nowrap">
            {stale && <EyeOff className="size-3" />}
            Seen {timeAgo(t.last_seen_at)}
        </Pill>
    );
}

function localInput(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');

    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Paste a SmartThings token (lasts 24 h) to refresh every tag and add new ones. */
export function SmartThingsSyncDialog({
    status,
    label = 'Paste token',
}: {
    status: SmartThingsStatus;
    label?: string;
}) {
    const [open, setOpen] = useState(false);
    const form = useForm({ token: '', expires_at: '' });

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        form.transform((d) => ({
            token: d.token,
            expires_at: d.expires_at
                ? new Date(d.expires_at).toISOString()
                : '',
        }));
        form.post('/trackers/smartthings/sync', {
            preserveScroll: true,
            onSuccess: () => {
                setOpen(false);
                form.reset();
            },
            onError: () => form.setData('token', ''),
        });
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(o) => {
                setOpen(o);

                if (o) {
                    form.setData(
                        'expires_at',
                        localInput(new Date(Date.now() + 24 * 3600 * 1000)),
                    );
                } else {
                    form.reset();
                    form.clearErrors();
                }
            }}
        >
            <DialogTrigger asChild>
                <Button variant={status.connected ? 'outline' : 'default'}>
                    <KeyRound /> {label}
                </Button>
            </DialogTrigger>
            <DialogContent>
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>Connect SmartThings</DialogTitle>
                        <DialogDescription>
                            Updates every tag’s battery and last-seen time, and
                            adds tags you don’t have yet. While the token is
                            valid the app re-syncs every hour.
                        </DialogDescription>
                    </DialogHeader>
                    <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                        <li>
                            Open{' '}
                            <a
                                href="https://account.smartthings.com/tokens"
                                target="_blank"
                                rel="noreferrer"
                                className="font-medium text-foreground underline"
                            >
                                account.smartthings.com/tokens
                            </a>{' '}
                            and make a token.
                        </li>
                        <li>
                            Tick{' '}
                            <b className="text-foreground">
                                Devices → See all devices
                            </b>
                            , and{' '}
                            <b className="text-foreground">
                                Locations → See all locations
                            </b>{' '}
                            to show your home’s name here.
                        </li>
                        <li>
                            Paste it below. It’s stored encrypted and deleted
                            when it expires.
                        </li>
                    </ol>
                    <Field
                        label="Token"
                        htmlFor="st-token"
                        error={form.errors.token}
                    >
                        <div className="relative">
                            <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                id="st-token"
                                type="password"
                                autoComplete="off"
                                spellCheck={false}
                                value={form.data.token}
                                onChange={(e) =>
                                    form.setData('token', e.target.value.trim())
                                }
                                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                                className="h-11 pl-9 font-mono"
                                required
                            />
                        </div>
                    </Field>
                    <Field
                        label="Token expires"
                        htmlFor="st-expires"
                        error={form.errors.expires_at}
                        hint="New tokens last 24 hours from when you made them. If you made it earlier, set the time shown on the tokens page."
                    >
                        <Input
                            id="st-expires"
                            type="datetime-local"
                            value={form.data.expires_at}
                            onChange={(e) =>
                                form.setData('expires_at', e.target.value)
                            }
                            className="h-11"
                        />
                    </Field>
                    <DialogFooter>
                        <Button
                            type="submit"
                            disabled={form.processing || !form.data.token}
                        >
                            {form.processing ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <RefreshCw />
                            )}{' '}
                            Connect &amp; sync
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

/** Banner on the Trackers page: linked or not, which home, how many tags, when the token expires. */
/** Full page visit (not Inertia): the sign-in happens on SmartThings' own site. */
function SignInWithSmartThings({
    label = 'Sign in with SmartThings',
}: {
    label?: string;
}) {
    return (
        <Button size="sm" asChild>
            <a href="/trackers/smartthings/connect">
                <LogIn /> {label}
            </a>
        </Button>
    );
}

export function SmartThingsStatusBar({
    status,
}: {
    status: SmartThingsStatus;
}) {
    const [busy, setBusy] = useState(false);
    const home = status.homes.length ? status.homes.join(', ') : null;

    const syncNow = () =>
        router.post(
            '/trackers/smartthings/sync',
            {},
            {
                preserveScroll: true,
                onStart: () => setBusy(true),
                onFinish: () => setBusy(false),
            },
        );

    // Synced through SmartThings Find instead: the token banner would only say "expired".
    if (!status.connected && status.via_find) {
        return null;
    }

    if (!status.connected && !status.last_sync) {
        return (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3 text-sm">
                <CloudOff className="size-5 text-muted-foreground" />
                <p className="min-w-0 flex-1 text-muted-foreground">
                    {status.oauth_available
                        ? 'SmartThings not connected. Sign in once to pull your SmartTags’ battery and last-seen times; it stays connected.'
                        : 'SmartThings not connected. Paste a token to pull your SmartTags’ battery and last-seen times.'}
                </p>
                {status.oauth_available && <SignInWithSmartThings />}
                <SmartThingsSyncDialog
                    status={status}
                    label={
                        status.oauth_available
                            ? 'Paste a token instead'
                            : 'Connect SmartThings'
                    }
                />
            </div>
        );
    }

    return (
        <div
            className={
                status.connected
                    ? 'flex flex-wrap items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm dark:border-blue-900 dark:bg-blue-950'
                    : 'flex flex-wrap items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950'
            }
        >
            {status.connected ? (
                <Cloud className="mt-0.5 size-5 shrink-0 text-blue-600" />
            ) : (
                <CloudOff className="mt-0.5 size-5 shrink-0 text-amber-600" />
            )}
            <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-medium">
                    {status.connected
                        ? 'SmartThings connected'
                        : status.mode === null && status.last_error
                          ? 'SmartThings disconnected'
                          : 'SmartThings token expired'}
                    {home && (
                        <span className="font-normal text-muted-foreground">
                            {' '}
                            · {home}
                        </span>
                    )}
                </p>
                <p className="text-muted-foreground">
                    {status.linked}{' '}
                    {status.linked === 1 ? 'tracker' : 'trackers'} linked · last
                    synced {timeAgo(status.last_sync)}
                </p>
                <p
                    className={
                        status.connected
                            ? 'text-muted-foreground'
                            : 'text-amber-800 dark:text-amber-200'
                    }
                >
                    {status.mode === 'oauth'
                        ? `Signed in with SmartThings · renews itself · syncs every hour${status.last_error ? ` (${status.last_error})` : ''}`
                        : status.connected
                          ? `Token expires ${dateTime(status.expires_at)} (${timeUntil(status.expires_at)}) · re-syncs hourly until then`
                          : `Showing data from the last sync. ${status.oauth_available ? 'Sign in again' : 'Paste a new token'} to update.${status.last_error ? ` (${status.last_error})` : ''}`}
                </p>
            </div>
            <div className="flex gap-2">
                {status.connected && (
                    <>
                        <Button size="sm" onClick={syncNow} disabled={busy}>
                            {busy ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <RefreshCw />
                            )}{' '}
                            Sync now
                        </Button>
                        <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Disconnect SmartThings"
                            onClick={() =>
                                confirm(
                                    'Disconnect SmartThings? Synced readings are kept.',
                                ) &&
                                router.delete('/trackers/smartthings', {
                                    preserveScroll: true,
                                })
                            }
                        >
                            <Unplug />
                        </Button>
                    </>
                )}
                {status.connected &&
                    status.mode === 'token' &&
                    status.oauth_available && (
                        <SignInWithSmartThings label="Stay connected" />
                    )}
                {!status.connected && status.oauth_available && (
                    <SignInWithSmartThings label="Sign in again" />
                )}
                {!status.connected && (
                    <SmartThingsSyncDialog
                        status={status}
                        label={
                            status.oauth_available
                                ? 'Paste a token'
                                : 'Paste new token'
                        }
                    />
                )}
            </div>
        </div>
    );
}
