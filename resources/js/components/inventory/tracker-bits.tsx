import { useForm } from '@inertiajs/react';
import {
    Box,
    Calculator,
    Cloud,
    EyeOff,
    KeyRound,
    Loader2,
    Package,
    RefreshCw,
    Truck,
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
import type { Tracker } from '@/types';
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

/** One line under the battery bar: the reading or the countdown. */
export function batteryText(t: Tracker): string {
    if (t.battery_source === 'synced') {
        return `Tag reports ${syncedLevelText(t.synced_battery_level).toLowerCase()} battery`;
    }

    return daysText(t.days_left);
}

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

/** Paste a SmartThings token (lasts 24 h) to refresh every tag and add new ones. */
export function SmartThingsSyncDialog({
    lastSync,
}: {
    lastSync: string | null;
}) {
    const [open, setOpen] = useState(false);
    const form = useForm({ token: '' });

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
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

                if (!o) {
                    form.reset();
                    form.clearErrors();
                }
            }}
        >
            <DialogTrigger asChild>
                <Button variant="outline">
                    <RefreshCw /> Sync SmartThings
                </Button>
            </DialogTrigger>
            <DialogContent>
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>Sync SmartTags</DialogTitle>
                        <DialogDescription>
                            Updates every tag’s battery and last-seen time, and
                            adds tags you don’t have yet.
                            {lastSync
                                ? ` Last synced ${timeAgo(lastSync)}.`
                                : ''}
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
                            Tick only{' '}
                            <b className="text-foreground">
                                Devices → See all devices
                            </b>
                            .
                        </li>
                        <li>
                            Paste it here. It works for 24 hours and isn’t
                            saved.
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
                            Sync now
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
