import { Head, Link, router } from '@inertiajs/react';
import { Archive, ArchiveRestore, MapPin, Pencil, Trash2 } from 'lucide-react';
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

const mapsUrl = (lat: number, lng: number) =>
    `https://www.google.com/maps?q=${lat},${lng}`;

/** Tag's own position → phone that last saw it → assigned home/room. */
function TrackerLocation({ tracker: t }: { tracker: Tracker }) {
    const hasPos = t.location_lat !== null && t.location_lng !== null;
    const place = [t.home_name, t.room_name].filter(Boolean).join(' · ');

    return (
        <div className="space-y-1 text-sm">
            {hasPos ? (
                <p>
                    <a
                        href={mapsUrl(t.location_lat!, t.location_lng!)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium underline"
                    >
                        <MapPin className="size-4" />
                        {t.location_source === 'phone'
                            ? 'Near the phone that last saw it'
                            : t.location_source === 'find'
                              ? 'Tag’s position (SmartThings Find)'
                              : 'Tag’s position'}
                    </a>{' '}
                    <span className="text-muted-foreground">
                        · {timeAgo(t.location_at)}
                        {t.location_accuracy_m
                            ? ` · ±${t.location_accuracy_m} m`
                            : ''}
                    </span>
                </p>
            ) : (
                <p className="text-muted-foreground">
                    {t.location_checked_at
                        ? `No position shared — SmartThings keeps tag positions in SmartThings Find (checked ${timeAgo(t.location_checked_at)}).`
                        : 'Not checked yet — sync to ask SmartThings.'}
                </p>
            )}
            {place && (
                <p className="text-muted-foreground">
                    Assigned in SmartThings to{' '}
                    {t.home_lat !== null && t.home_lng !== null ? (
                        <a
                            href={mapsUrl(t.home_lat, t.home_lng)}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-foreground underline"
                        >
                            {place}
                        </a>
                    ) : (
                        <span className="font-medium text-foreground">
                            {place}
                        </span>
                    )}{' '}
                    (the home/room it’s set to, not a live position)
                </p>
            )}
            {!hasPos && t.last_seen_at && (
                <p className="text-muted-foreground">
                    Last seen by a phone {timeAgo(t.last_seen_at)} — open
                    SmartThings Find for where.
                </p>
            )}
        </div>
    );
}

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
                tracker.smartthings_device_id
                    ? `Delete “${tracker.label}” and its battery history? SmartThings syncs won’t add it back (you can undo that under Archived). To just hide it, use Archive instead.`
                    : `Delete tracker “${tracker.label}” and its battery history?`,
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
                            {!tracker.is_archived && (
                                <ReplaceBatteryDialog
                                    tracker={tracker}
                                    size="default"
                                    variant="default"
                                />
                            )}
                            {tracker.is_archived ? (
                                <Button
                                    onClick={() =>
                                        router.post(
                                            `/trackers/${tracker.id}/restore`,
                                        )
                                    }
                                >
                                    <ArchiveRestore /> Restore
                                </Button>
                            ) : (
                                <Button
                                    variant="outline"
                                    onClick={() =>
                                        confirm(
                                            `Archive “${tracker.label}”? It’s hidden from the list, dashboard and alerts, but kept with its history. You can restore it any time.`,
                                        ) &&
                                        router.post(
                                            `/trackers/${tracker.id}/archive`,
                                        )
                                    }
                                >
                                    <Archive /> Archive
                                </Button>
                            )}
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

                {tracker.is_archived && (
                    <div className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
                        Archived {formatDate(tracker.archived_at)} — not shown
                        in lists or alerts. SmartThings syncs still update it.
                    </div>
                )}

                {tracker.reading_before_opened &&
                    tracker.battery_source === 'synced' && (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
                            SmartThings last reported{' '}
                            <b>
                                {syncedLevelText(
                                    tracker.synced_battery_level,
                                ).toLowerCase()}
                            </b>{' '}
                            on {formatDate(tracker.synced_battery_at)}, before
                            the opened date entered here (
                            {formatDate(tracker.battery_opened_at)}).
                            SmartThings stays the source of truth until the tag
                            reports again — once a phone has been near it, sync
                            to update.
                        </div>
                    )}

                {(tracker.battery_source === 'synced' ||
                    tracker.battery_source === 'predicted') && (
                    <div className="rounded-lg border bg-muted/40 px-4 py-3 text-sm">
                        <p className="font-medium">
                            {(tracker.days_left ?? 0) < 0
                                ? `Probably ran out around ${formatDate(tracker.battery_due_at)}`
                                : `Predicted to run out around ${formatDate(tracker.battery_due_at)} (${daysText(tracker.days_left).toLowerCase()})`}
                        </p>
                        <p className="text-muted-foreground">
                            From the tag’s{' '}
                            {syncedLevelText(
                                tracker.synced_battery_level,
                            ).toLowerCase()}{' '}
                            reading on {formatDate(tracker.synced_battery_at)}
                            {tracker.battery_opened_at
                                ? ` and how fast it has used its battery since ${formatDate(tracker.battery_opened_at)}`
                                : ` (no opened date, so it assumes a ${tracker.battery_life_days}-day battery)`}
                            . Tags only report rough levels, so treat this as an
                            estimate. The reading is kept, so this keeps
                            counting down even when SmartThings isn’t synced.
                        </p>
                    </div>
                )}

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
                            <div className="sm:col-span-3">
                                <p className="text-sm text-muted-foreground">
                                    Location
                                </p>
                                <TrackerLocation tracker={tracker} />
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
                                    ? 'The status uses this reading and the prediction from it.'
                                    : tracker.battery_source === 'predicted'
                                      ? `This reading is older than ${syncedValidDays} days, so the status uses only the prediction from it.`
                                      : 'This reading is from before the last battery change, so it isn’t used.'}
                            </p>
                            {!!tracker.readings?.length && (
                                <div className="sm:col-span-3">
                                    <p className="mb-1 text-sm text-muted-foreground">
                                        Readings the tag has reported
                                    </p>
                                    <ul className="flex flex-wrap gap-1.5">
                                        {tracker.readings.map((r) => (
                                            <li
                                                key={r.id}
                                                className="rounded-full bg-muted px-2.5 py-0.5 text-xs"
                                            >
                                                {syncedLevelText(r.level)} ·{' '}
                                                {formatDate(r.reported_at)}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </div>
                    </Panel>
                )}

                <Panel
                    title={
                        tracker.battery_source === 'synced' ||
                        tracker.battery_source === 'predicted'
                            ? 'Battery'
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
                            {tracker.estimated_due_at &&
                                tracker.estimated_due_at !==
                                    tracker.battery_due_at && (
                                    <p className="text-xs text-muted-foreground">
                                        By opened date alone:{' '}
                                        {formatDate(tracker.estimated_due_at)}
                                    </p>
                                )}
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
                                        : tracker.battery_source === 'predicted'
                                          ? `~${tracker.battery_percent}% left (predicted from the tag's last reading)`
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
