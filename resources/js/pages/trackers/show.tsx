import { Head, Link, router } from '@inertiajs/react';
import { Pencil, Trash2 } from 'lucide-react';
import { LevelBadge } from '@/components/inventory/badges';
import {
    BatteryBar,
    daysText,
    formatDate,
} from '@/components/inventory/battery';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { ReplaceBatteryDialog } from '@/components/inventory/replace-battery-dialog';
import { Button } from '@/components/ui/button';
import {
    BatterySourceTag,
    LastSeenTag,
    PlacementTag,
    syncedLevelText,
    timeAgo,
} from '@/components/inventory/tracker-bits';
import type { Tracker } from '@/types';

export default function TrackerShow({
    tracker,
    notSeenDays,
    syncedValidDays,
}: {
    tracker: Tracker;
    notSeenDays: number;
    syncedValidDays: number;
}) {
    const destroy = () => {
        if (
            confirm(
                `Delete tracker “${tracker.label}” and its battery history?`,
            )
        ) {
            router.delete(`/trackers/${tracker.id}`);
        }
    };

    const details: [string, React.ReactNode][] = [
        ['Model', tracker.model],
        ['Serial / ID', tracker.identifier ?? '—'],
        [
            'Attached to',
            tracker.item ? (
                <Link
                    key="i"
                    href={`/items/${tracker.item.id}`}
                    className="underline"
                >
                    {tracker.item.name}
                </Link>
            ) : (
                '—'
            ),
        ],
        ['Battery type', tracker.battery_type],
        ['Expected life', `${tracker.battery_life_days} days`],
        ['Warn before', `${tracker.warn_days_before} days`],
    ];

    return (
        <>
            <Head title={tracker.label} />
            <PageShell className="max-w-4xl">
                <PageHeader
                    title={tracker.label}
                    description={
                        <span className="flex flex-wrap items-center gap-1.5">
                            <LevelBadge level={tracker.battery_level} />
                            <PlacementTag tracker={tracker} />
                            <BatterySourceTag tracker={tracker} />
                            <LastSeenTag
                                tracker={tracker}
                                notSeenDays={notSeenDays}
                            />
                        </span>
                    }
                    actions={
                        <>
                            <ReplaceBatteryDialog
                                tracker={tracker}
                                size="default"
                                variant="default"
                            />
                            <Button variant="outline" asChild>
                                <Link href={`/trackers/${tracker.id}/edit`}>
                                    <Pencil /> Edit
                                </Link>
                            </Button>
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={destroy}
                                aria-label="Delete tracker"
                            >
                                <Trash2 />
                            </Button>
                        </>
                    }
                />

                {tracker.is_synced && (
                    <Panel
                        title="From SmartThings"
                        action={
                            <span className="text-xs text-muted-foreground">
                                Pulled {timeAgo(tracker.synced_at)}
                            </span>
                        }
                    >
                        <div className="grid gap-4 p-4 sm:grid-cols-3">
                            <div>
                                <p className="text-sm text-muted-foreground">
                                    Battery the tag reports
                                </p>
                                <p className="text-lg font-medium">
                                    {syncedLevelText(
                                        tracker.synced_battery_level,
                                    )}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    {tracker.synced_battery_at
                                        ? `Reported ${timeAgo(tracker.synced_battery_at)} (${formatDate(tracker.synced_battery_at)})`
                                        : 'No reading yet — a phone has to be near the tag'}
                                </p>
                            </div>
                            <div>
                                <p className="text-sm text-muted-foreground">
                                    Last seen by a phone
                                </p>
                                <p className="text-lg font-medium">
                                    {timeAgo(tracker.last_seen_at)}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    {formatDate(tracker.last_seen_at)}
                                </p>
                            </div>
                            <div>
                                <p className="text-sm text-muted-foreground">
                                    Name in SmartThings
                                </p>
                                <p className="text-lg font-medium">
                                    {tracker.smartthings_label ?? '—'}
                                </p>
                            </div>
                            <p className="text-xs text-muted-foreground sm:col-span-3">
                                {tracker.battery_source === 'synced'
                                    ? 'The status above uses this reading.'
                                    : `This reading isn’t used: it’s older than ${syncedValidDays} days or from before the last battery change, so the status uses the estimate below.`}
                            </p>
                        </div>
                    </Panel>
                )}

                <Panel
                    title={
                        tracker.battery_source === 'synced'
                            ? 'Estimate from the opened date (for reference)'
                            : 'Battery (estimated from the opened date)'
                    }
                >
                    <div className="grid gap-6 p-4 sm:grid-cols-3">
                        <div>
                            <p className="text-sm text-muted-foreground">
                                Opened
                            </p>
                            <p className="text-lg font-medium">
                                {formatDate(tracker.battery_opened_at)}
                            </p>
                        </div>
                        <div>
                            <p className="text-sm text-muted-foreground">Due</p>
                            <p className="text-lg font-medium">
                                {formatDate(tracker.battery_due_at)}
                            </p>
                        </div>
                        <div>
                            <p className="text-sm text-muted-foreground">
                                Remaining
                            </p>
                            <p className="text-lg font-medium">
                                {daysText(tracker.days_left)}
                            </p>
                        </div>
                        <div className="sm:col-span-3">
                            <BatteryBar tracker={tracker} className="h-3" />
                            {tracker.battery_percent !== null && (
                                <p className="mt-1.5 text-xs text-muted-foreground">
                                    {tracker.battery_source === 'synced'
                                        ? 'Bar shows the level the tag reported.'
                                        : `~${tracker.battery_percent}% of expected life left (estimated from the date only)`}
                                </p>
                            )}
                        </div>
                    </div>
                </Panel>

                <div className="grid gap-6 md:grid-cols-2">
                    <Panel title="Details">
                        <dl className="divide-y">
                            {details.map(([k, v]) => (
                                <div
                                    key={k}
                                    className="grid grid-cols-2 gap-4 px-4 py-2.5 text-sm"
                                >
                                    <dt className="text-muted-foreground">
                                        {k}
                                    </dt>
                                    <dd>{v}</dd>
                                </div>
                            ))}
                        </dl>
                        {tracker.notes && (
                            <p className="border-t px-4 py-3 text-sm whitespace-pre-line">
                                {tracker.notes}
                            </p>
                        )}
                    </Panel>

                    <Panel title="Battery history">
                        {tracker.battery_changes &&
                        tracker.battery_changes.length > 0 ? (
                            <ol className="divide-y">
                                {tracker.battery_changes.map((c, i) => (
                                    <li
                                        key={c.id}
                                        className="flex items-start gap-3 px-4 py-3 text-sm"
                                    >
                                        <span
                                            className={`mt-1.5 size-2 shrink-0 rounded-full ${i === 0 ? 'bg-green-500' : 'bg-muted-foreground/40'}`}
                                        />
                                        <div>
                                            <p className="font-medium">
                                                {formatDate(c.opened_at)}
                                                {i === 0 && (
                                                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                                                        current
                                                    </span>
                                                )}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                {[
                                                    c.notes,
                                                    c.user?.name
                                                        ? `by ${c.user.name}`
                                                        : null,
                                                ]
                                                    .filter(Boolean)
                                                    .join(' · ') || '—'}
                                            </p>
                                        </div>
                                    </li>
                                ))}
                            </ol>
                        ) : (
                            <p className="px-4 py-6 text-sm text-muted-foreground">
                                No batteries logged yet.
                            </p>
                        )}
                    </Panel>
                </div>
            </PageShell>
        </>
    );
}

TrackerShow.layout = {
    breadcrumbs: [
        { title: 'Trackers', href: '/trackers' },
        { title: 'Tracker', href: '#' },
    ],
};
