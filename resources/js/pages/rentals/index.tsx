import { Head, Link, router } from '@inertiajs/react';
import {
    CalendarClock,
    CalendarDays,
    CalendarPlus,
    Plus,
    Search,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
    EmptyState,
    PageHeader,
    PageShell,
    Pagination,
    Panel,
} from '@/components/inventory/page';
import { money as moneyText } from '@/components/inventory/customer-bits';
import { RentalRow } from '@/components/inventory/rental-row';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { Paginated, Rental } from '@/types';

type Tab = 'active' | 'due_soon' | 'overdue' | 'returned';

type Props = {
    rentals: Paginated<Rental>;
    tab: Tab;
    search: string;
    counts: { active: number; due_soon: number; overdue: number };
    warnDays: number;
    money?: { made: number; due: number; due_count: number } | null;
};

export default function RentalsIndex({
    rentals,
    tab,
    search: initialSearch,
    counts,
    warnDays,
    money = null,
}: Props) {
    const [search, setSearch] = useState(initialSearch);
    const first = useRef(true);

    const go = (next: { tab?: Tab; search?: string }) => {
        const params = Object.fromEntries(
            Object.entries({ tab, search, ...next }).filter(
                ([k, v]) => v && !(k === 'tab' && v === 'active'),
            ),
        );
        router.get('/rentals', params, {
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

        const t = setTimeout(() => go({ search }), 300);

        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [search]);

    const tabs: {
        key: Tab;
        label: string;
        count?: number;
        danger?: boolean;
    }[] = [
        { key: 'active', label: 'Out', count: counts.active },
        { key: 'due_soon', label: 'Due soon', count: counts.due_soon },
        {
            key: 'overdue',
            label: 'Overdue',
            count: counts.overdue,
            danger: counts.overdue > 0,
        },
        { key: 'returned', label: 'Returned' },
    ];

    return (
        <>
            <Head title="Rentals" />
            <PageShell>
                <PageHeader
                    title="Rentals"
                    description={`What's out, and when it has to come back. You get an alert ${warnDays} day${warnDays === 1 ? '' : 's'} before, and every day it's late.`}
                    actions={
                        <div className="flex flex-wrap gap-2">
                            <Button asChild>
                                <Link href="/rentals/create">
                                    <Plus /> New rental
                                </Link>
                            </Button>
                            <Button variant="outline" asChild>
                                <Link href="/rentals/calendar">
                                    <CalendarDays /> Calendar
                                </Link>
                            </Button>
                            <Button variant="outline" asChild>
                                <Link href="/reservations/create">
                                    <CalendarPlus /> Reserve
                                </Link>
                            </Button>
                        </div>
                    }
                />

                {counts.overdue > 0 && tab !== 'overdue' && (
                    <button
                        type="button"
                        onClick={() => go({ tab: 'overdue' })}
                        className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-left text-sm font-medium text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
                    >
                        <CalendarClock className="size-4 shrink-0" />
                        {counts.overdue} rental
                        {counts.overdue === 1 ? ' is' : 's are'} overdue — tap
                        to see
                    </button>
                )}

                {tab === 'returned' && money && (
                    <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-xl border bg-emerald-50 p-3 dark:bg-emerald-950">
                            <p className="text-xs text-emerald-800 dark:text-emerald-300">
                                Made (paid)
                            </p>
                            <p className="text-2xl font-semibold text-emerald-900 tabular-nums dark:text-emerald-100">
                                {moneyText(money.made)}
                            </p>
                        </div>
                        <div className="rounded-xl border bg-amber-50 p-3 dark:bg-amber-950">
                            <p className="text-xs text-amber-800 dark:text-amber-300">
                                Still due
                                {money.due_count > 0
                                    ? ` (${money.due_count} not paid)`
                                    : ''}
                            </p>
                            <p className="text-2xl font-semibold text-amber-900 tabular-nums dark:text-amber-100">
                                {moneyText(money.due)}
                            </p>
                        </div>
                    </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex max-w-full overflow-x-auto rounded-md border p-0.5">
                        {tabs.map((t) => (
                            <button
                                key={t.key}
                                type="button"
                                onClick={() => go({ tab: t.key })}
                                className={cn(
                                    'flex items-center gap-1.5 rounded px-3 py-1.5 text-sm whitespace-nowrap transition-colors',
                                    tab === t.key
                                        ? 'bg-primary text-primary-foreground'
                                        : 'hover:bg-accent',
                                )}
                            >
                                {t.label}
                                {t.count !== undefined && t.count > 0 && (
                                    <span
                                        className={cn(
                                            'rounded-full px-1.5 text-xs tabular-nums',
                                            t.danger
                                                ? 'bg-red-500 text-white'
                                                : tab === t.key
                                                  ? 'bg-white/20'
                                                  : 'bg-muted',
                                        )}
                                    >
                                        {t.count}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                    <div className="relative w-full flex-1 sm:w-auto sm:min-w-56">
                        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search customer, phone or item…"
                            className="pl-9"
                        />
                    </div>
                </div>

                <Panel>
                    {rentals.data.length === 0 ? (
                        <EmptyState
                            icon={CalendarClock}
                            title={
                                search
                                    ? 'No matching rentals'
                                    : tab === 'returned'
                                      ? 'Nothing returned yet'
                                      : tab === 'active'
                                        ? 'Nothing is out right now'
                                        : 'Nothing here'
                            }
                            description={
                                tab === 'active' && !search
                                    ? 'When you rent something out, add it here with the date you need it back.'
                                    : undefined
                            }
                            action={
                                tab === 'active' &&
                                !search && (
                                    <Button asChild>
                                        <Link href="/rentals/create">
                                            <Plus /> New rental
                                        </Link>
                                    </Button>
                                )
                            }
                        />
                    ) : (
                        <ul className="divide-y">
                            {rentals.data.map((r) => (
                                <RentalRow key={r.id} rental={r} />
                            ))}
                        </ul>
                    )}
                    <Pagination page={rentals} />
                </Panel>
            </PageShell>
        </>
    );
}

RentalsIndex.layout = {
    breadcrumbs: [{ title: 'Rentals', href: '/rentals' }],
};
