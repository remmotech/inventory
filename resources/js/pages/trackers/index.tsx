import { Head, Link, router } from '@inertiajs/react';
import { Archive, Plus, Radar, Search, Map as MapIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LevelBadge, levelLabel } from '@/components/inventory/badges';
import { BatteryBar, formatDate } from '@/components/inventory/battery';
import {
    EmptyState,
    PageHeader,
    PageShell,
    Panel,
    td,
    th,
} from '@/components/inventory/page';
import { FindPanel } from '@/components/inventory/find-panel';
import type { FindStatus } from '@/components/inventory/find-panel';
import { ReplaceBatteryDialog } from '@/components/inventory/replace-battery-dialog';
import {
    BatterySourceTag,
    batteryText,
    LastSeenTag,
    PlacementTag,
    SmartThingsStatusBar,
    syncedLevelText,
} from '@/components/inventory/tracker-bits';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { BatteryLevel, SmartThingsStatus, Tracker } from '@/types';

type Filters = { search?: string; level?: string; archived?: string };

const levels: (BatteryLevel | '')[] = [
    '',
    'overdue',
    'due_soon',
    'ok',
    'unknown',
];

export default function TrackersIndex({
    trackers,
    filters,
    smartthings,
    find,
    archivedCount,
    ignoredTags = [],
}: {
    trackers: Tracker[];
    filters: Filters;
    smartthings: SmartThingsStatus;
    /** SmartThings Find (tag locations), for admins only. */
    find: FindStatus | null;
    archivedCount: number;
    /** Deleted SmartThings tags that syncs leave out (shown in the archived view). */
    ignoredTags?: {
        id: number;
        label: string | null;
        serial: string | null;
        created_at: string;
    }[];
}) {
    const showingArchived = !!filters.archived;
    const [search, setSearch] = useState(filters.search ?? '');
    const first = useRef(true);

    const apply = (next: Filters) => {
        const merged = Object.fromEntries(
            Object.entries({ ...filters, ...next }).filter(([, v]) => v),
        );
        router.get('/trackers', merged, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
        });
    };

    useEffect(() => {
        if (first.current) {
            first.current = false;

            return;
        }

        const t = setTimeout(() => apply({ search }), 300);

        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [search]);

    return (
        <>
            <Head title="Trackers" />
            <PageShell>
                <PageHeader
                    title="Trackers"
                    description={
                        showingArchived
                            ? 'Archived trackers — hidden from the list, dashboard and alerts.'
                            : 'Battery from the tag’s own reading where SmartThings has one, otherwise counted from the day you opened it.'
                    }
                    actions={
                        <>
                            <Button variant="outline" asChild>
                                <Link href="/trackers/map">
                                    <MapIcon /> Map
                                </Link>
                            </Button>
                            <Button asChild>
                                <Link href="/trackers/create">
                                    <Plus /> Add tracker
                                </Link>
                            </Button>
                        </>
                    }
                />

                {!showingArchived && (
                    <SmartThingsStatusBar status={smartthings} />
                )}
                {!showingArchived && find && <FindPanel status={find} />}

                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-full flex-1 sm:w-auto sm:min-w-56">
                        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search label, ID or item…"
                            className="pl-9"
                        />
                    </div>
                    <div className="flex max-w-full overflow-x-auto rounded-md border p-0.5">
                        {levels.map((l) => (
                            <button
                                key={l || 'all'}
                                type="button"
                                onClick={() => apply({ level: l })}
                                className={cn(
                                    'rounded px-3 py-1.5 text-sm whitespace-nowrap transition-colors',
                                    (filters.level ?? '') === l
                                        ? 'bg-primary text-primary-foreground'
                                        : 'hover:bg-accent',
                                )}
                            >
                                {l ? levelLabel[l] : 'All'}
                            </button>
                        ))}
                    </div>
                    {(archivedCount > 0 || showingArchived) && (
                        <Button
                            variant={showingArchived ? 'default' : 'outline'}
                            size="sm"
                            onClick={() =>
                                apply({ archived: showingArchived ? '' : '1' })
                            }
                        >
                            <Archive /> Archived ({archivedCount})
                        </Button>
                    )}
                </div>

                <Panel>
                    {trackers.length === 0 ? (
                        <EmptyState
                            icon={Radar}
                            title={
                                filters.level || filters.search
                                    ? 'No matching trackers'
                                    : 'No trackers yet'
                            }
                            description="Add your AirTags or other trackers and the date you opened each battery. You'll get an alert before it runs out."
                            action={
                                <Button asChild>
                                    <Link href="/trackers/create">
                                        <Plus /> Add tracker
                                    </Link>
                                </Button>
                            }
                        />
                    ) : (
                        <>
                            {/* Phones: cards */}
                            <ul className="divide-y lg:hidden">
                                {trackers.map((t) => (
                                    <li
                                        key={t.id}
                                        className="space-y-2 px-3 py-3"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <Link
                                                href={`/trackers/${t.id}`}
                                                className="min-w-0"
                                            >
                                                <p className="truncate font-medium">
                                                    {t.label}
                                                </p>
                                                {t.smartthings_label &&
                                                    t.smartthings_label !==
                                                        t.label && (
                                                        <p className="truncate text-xs text-muted-foreground">
                                                            “
                                                            {
                                                                t.smartthings_label
                                                            }
                                                            ” in SmartThings
                                                        </p>
                                                    )}
                                            </Link>
                                            <LevelBadge
                                                level={t.battery_level}
                                            />
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            <PlacementTag tracker={t} />
                                            <BatterySourceTag tracker={t} />
                                            <LastSeenTag
                                                tracker={t}
                                                notSeenDays={
                                                    smartthings.notSeenDays
                                                }
                                            />
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <div className="flex-1">
                                                <BatteryBar tracker={t} />
                                                <p className="mt-1 text-xs text-muted-foreground">
                                                    {batteryText(t)}
                                                </p>
                                            </div>
                                            <ReplaceBatteryDialog tracker={t} />
                                        </div>
                                    </li>
                                ))}
                            </ul>
                            <div className="hidden overflow-x-auto lg:block">
                                <table className="w-full text-sm">
                                    <thead className="border-b bg-muted/40">
                                        <tr>
                                            <th className={th}>Tracker</th>
                                            <th className={th}>Where</th>
                                            <th className={th}>Battery info</th>
                                            <th className={`${th} w-48`}>
                                                Battery life
                                            </th>
                                            <th className={th}>
                                                <span className="sr-only">
                                                    Actions
                                                </span>
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {trackers.map((t) => (
                                            <tr
                                                key={t.id}
                                                className="hover:bg-muted/40"
                                            >
                                                <td className={td}>
                                                    <Link
                                                        href={`/trackers/${t.id}`}
                                                        className="font-medium hover:underline"
                                                    >
                                                        {t.label}
                                                    </Link>
                                                    <p className="text-xs text-muted-foreground">
                                                        {t.model}
                                                        {t.identifier
                                                            ? ` · ${t.identifier}`
                                                            : ''}
                                                        {t.smartthings_label &&
                                                        t.smartthings_label !==
                                                            t.label
                                                            ? ` · “${t.smartthings_label}” in SmartThings`
                                                            : ''}
                                                    </p>
                                                </td>
                                                <td className={td}>
                                                    <PlacementTag tracker={t} />
                                                </td>
                                                <td className={td}>
                                                    <div className="flex flex-col items-start gap-1">
                                                        <BatterySourceTag
                                                            tracker={t}
                                                        />
                                                        <LastSeenTag
                                                            tracker={t}
                                                            notSeenDays={
                                                                smartthings.notSeenDays
                                                            }
                                                        />
                                                    </div>
                                                    {t.battery_source ===
                                                        'synced' &&
                                                        t.battery_opened_at && (
                                                            <p className="mt-1 text-xs text-muted-foreground">
                                                                Opened{' '}
                                                                {formatDate(
                                                                    t.battery_opened_at,
                                                                )}
                                                            </p>
                                                        )}
                                                </td>
                                                <td className={td}>
                                                    <div className="mb-1.5 flex items-center justify-between gap-2">
                                                        <LevelBadge
                                                            level={
                                                                t.battery_level
                                                            }
                                                        />
                                                        <span className="text-xs text-muted-foreground">
                                                            {t.battery_source ===
                                                            'synced'
                                                                ? syncedLevelText(
                                                                      t.synced_battery_level,
                                                                  )
                                                                : batteryText(
                                                                      t,
                                                                  )}
                                                        </span>
                                                    </div>
                                                    <BatteryBar tracker={t} />
                                                </td>
                                                <td
                                                    className={`${td} text-right`}
                                                >
                                                    <ReplaceBatteryDialog
                                                        tracker={t}
                                                    />
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </Panel>
                {showingArchived && ignoredTags.length > 0 && (
                    <Panel title="Deleted SmartThings tags (not synced back)">
                        <ul className="divide-y">
                            {ignoredTags.map((t) => (
                                <li
                                    key={t.id}
                                    className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm"
                                >
                                    <div className="min-w-0 flex-1">
                                        <p className="font-medium">
                                            {t.label ?? 'SmartThings tag'}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {t.serial
                                                ? `Serial ${t.serial} · `
                                                : ''}
                                            deleted {formatDate(t.created_at)}
                                        </p>
                                    </div>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() =>
                                            router.delete(
                                                `/trackers/ignored/${t.id}`,
                                                {
                                                    preserveScroll: true,
                                                },
                                            )
                                        }
                                    >
                                        Sync it again
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    </Panel>
                )}
            </PageShell>
        </>
    );
}

TrackersIndex.layout = {
    breadcrumbs: [{ title: 'Trackers', href: '/trackers' }],
};
