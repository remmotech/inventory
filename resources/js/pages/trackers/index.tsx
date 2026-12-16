import { Head, Link, router } from '@inertiajs/react';
import { Plus, Radar, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LevelBadge, levelLabel } from '@/components/inventory/badges';
import {
    BatteryBar,
    daysText,
    formatDate,
} from '@/components/inventory/battery';
import {
    EmptyState,
    PageHeader,
    PageShell,
    Panel,
    td,
    th,
} from '@/components/inventory/page';
import { ReplaceBatteryDialog } from '@/components/inventory/replace-battery-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { BatteryLevel, Tracker } from '@/types';

type Filters = { search?: string; level?: string };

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
}: {
    trackers: Tracker[];
    filters: Filters;
}) {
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
                    description="Smart tracker batteries, counted down from the day you opened them."
                    actions={
                        <Button asChild>
                            <Link href="/trackers/create">
                                <Plus /> Add tracker
                            </Link>
                        </Button>
                    }
                />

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
                            <ul className="divide-y md:hidden">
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
                                                <p className="truncate text-xs text-muted-foreground">
                                                    {t.item?.name ??
                                                        'Not attached'}{' '}
                                                    · opened{' '}
                                                    {formatDate(
                                                        t.battery_opened_at,
                                                    )}
                                                </p>
                                            </Link>
                                            <LevelBadge
                                                level={t.battery_level}
                                            />
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <div className="flex-1">
                                                <BatteryBar tracker={t} />
                                                <p className="mt-1 text-xs text-muted-foreground">
                                                    {daysText(t.days_left)}
                                                </p>
                                            </div>
                                            <ReplaceBatteryDialog tracker={t} />
                                        </div>
                                    </li>
                                ))}
                            </ul>
                            <div className="hidden overflow-x-auto md:block">
                                <table className="w-full text-sm">
                                    <thead className="border-b bg-muted/40">
                                        <tr>
                                            <th className={th}>Tracker</th>
                                            <th className={th}>Attached to</th>
                                            <th className={th}>
                                                Battery opened
                                            </th>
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
                                                    </p>
                                                </td>
                                                <td className={td}>
                                                    {t.item ? (
                                                        <Link
                                                            href={`/items/${t.item.id}`}
                                                            className="hover:underline"
                                                        >
                                                            {t.item.name}
                                                        </Link>
                                                    ) : (
                                                        <span className="text-muted-foreground">
                                                            —
                                                        </span>
                                                    )}
                                                </td>
                                                <td
                                                    className={`${td} whitespace-nowrap`}
                                                >
                                                    {formatDate(
                                                        t.battery_opened_at,
                                                    )}
                                                    <p className="text-xs text-muted-foreground">
                                                        {t.battery_type}
                                                    </p>
                                                </td>
                                                <td className={td}>
                                                    <div className="mb-1.5 flex items-center justify-between gap-2">
                                                        <LevelBadge
                                                            level={
                                                                t.battery_level
                                                            }
                                                        />
                                                        <span className="text-xs text-muted-foreground">
                                                            {daysText(
                                                                t.days_left,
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
            </PageShell>
        </>
    );
}

TrackersIndex.layout = {
    breadcrumbs: [{ title: 'Trackers', href: '/trackers' }],
};
