import { Head, Link, router } from '@inertiajs/react';
import {
    AlertTriangle,
    CalendarClock,
    Loader2,
    Plus,
    RefreshCw,
    Search,
    Users,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { SourceBadge } from '@/components/inventory/customer-bits';
import {
    EmptyState,
    PageHeader,
    PageShell,
    Pagination,
    Panel,
} from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { Customer, Paginated } from '@/types';

type Tab = 'all' | 'autotask' | 'manual';

type Props = {
    customers: Paginated<Customer>;
    tab: Tab;
    search: string;
    showInactive: boolean;
    counts: Record<Tab, number>;
    autotask: { configured: boolean; lastSync: string | null };
};

export default function CustomersIndex({
    customers,
    tab,
    search: initial,
    showInactive,
    counts,
    autotask,
}: Props) {
    const [search, setSearch] = useState(initial);
    const [syncing, setSyncing] = useState(false);
    const first = useRef(true);

    const go = (
        next: Partial<{ tab: Tab; search: string; inactive: boolean }>,
    ) => {
        const p = { tab, search, inactive: showInactive, ...next };
        router.get(
            '/customers',
            Object.fromEntries(
                Object.entries({
                    tab: p.tab === 'all' ? '' : p.tab,
                    search: p.search,
                    inactive: p.inactive ? 1 : '',
                }).filter(([, v]) => v),
            ),
            { preserveState: true, preserveScroll: true, replace: true },
        );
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

    const tabs: { key: Tab; label: string }[] = [
        { key: 'all', label: 'All' },
        { key: 'autotask', label: 'Autotask' },
        { key: 'manual', label: 'Added here' },
    ];

    return (
        <>
            <Head title="Customers" />
            <PageShell>
                <PageHeader
                    title="Customers"
                    description={
                        autotask.configured
                            ? `Autotask customers sync daily${autotask.lastSync ? ` — last ${new Date(autotask.lastSync).toLocaleString()}` : ''}.`
                            : 'Autotask isn’t connected — customers are added here. Settings → Autotask to connect.'
                    }
                    actions={
                        <>
                            {autotask.configured && (
                                <Button
                                    variant="outline"
                                    disabled={syncing}
                                    onClick={() =>
                                        router.post(
                                            '/autotask/sync',
                                            {},
                                            {
                                                onStart: () => setSyncing(true),
                                                onFinish: () =>
                                                    setSyncing(false),
                                            },
                                        )
                                    }
                                >
                                    {syncing ? (
                                        <Loader2 className="animate-spin" />
                                    ) : (
                                        <RefreshCw />
                                    )}{' '}
                                    Sync Autotask
                                </Button>
                            )}
                            <Button asChild>
                                <Link href="/customers/create">
                                    <Plus /> Add customer
                                </Link>
                            </Button>
                        </>
                    }
                />

                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex rounded-md border p-0.5">
                        {tabs.map((t) => (
                            <button
                                key={t.key}
                                type="button"
                                onClick={() => go({ tab: t.key })}
                                className={cn(
                                    'flex items-center gap-1.5 rounded px-3 py-1.5 text-sm whitespace-nowrap',
                                    tab === t.key
                                        ? 'bg-primary text-primary-foreground'
                                        : 'hover:bg-accent',
                                )}
                            >
                                {t.label}
                                <span
                                    className={cn(
                                        'rounded-full px-1.5 text-xs tabular-nums',
                                        tab === t.key
                                            ? 'bg-white/20'
                                            : 'bg-muted',
                                    )}
                                >
                                    {counts[t.key]}
                                </span>
                            </button>
                        ))}
                    </div>
                    <div className="relative w-full flex-1 sm:w-auto sm:min-w-56">
                        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search name, phone or email…"
                            className="pl-9"
                        />
                    </div>
                    <label className="flex items-center gap-2 text-sm text-muted-foreground">
                        <input
                            type="checkbox"
                            checked={showInactive}
                            onChange={(e) => go({ inactive: e.target.checked })}
                        />
                        Show inactive
                    </label>
                </div>

                <Panel>
                    {customers.data.length === 0 ? (
                        <EmptyState
                            icon={Users}
                            title={
                                search
                                    ? 'No matching customers'
                                    : 'No customers yet'
                            }
                            description={
                                autotask.configured
                                    ? 'Tap “Sync Autotask” to bring in your Autotask companies, or add one here.'
                                    : 'Add a customer, or just type a name when renting or selling.'
                            }
                        />
                    ) : (
                        <ul className="divide-y">
                            {customers.data.map((c) => (
                                <li key={c.id}>
                                    <Link
                                        href={`/customers/${c.id}`}
                                        className={cn(
                                            'flex items-center gap-3 px-4 py-3 hover:bg-muted/40',
                                            !c.is_active && 'opacity-60',
                                        )}
                                    >
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate font-medium">
                                                {c.name}
                                            </p>
                                            <p className="truncate text-xs text-muted-foreground">
                                                {[c.phone, c.email]
                                                    .filter(Boolean)
                                                    .join(' · ') || '—'}
                                            </p>
                                        </div>
                                        {!!c.failed_charges_count && (
                                            <span className="flex items-center gap-1 text-xs font-medium text-red-600">
                                                <AlertTriangle className="size-3.5" />{' '}
                                                {c.failed_charges_count}
                                            </span>
                                        )}
                                        {!!c.open_rentals_count && (
                                            <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                                <CalendarClock className="size-3.5" />{' '}
                                                {c.open_rentals_count}
                                            </span>
                                        )}
                                        <SourceBadge source={c.source} />
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
                    <Pagination page={customers} />
                </Panel>
            </PageShell>
        </>
    );
}

CustomersIndex.layout = {
    breadcrumbs: [{ title: 'Customers', href: '/customers' }],
};
