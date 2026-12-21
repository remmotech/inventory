import { Head, Link, router } from '@inertiajs/react';
import { RefreshCw, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ActivityList } from '@/components/inventory/activity-list';
import type { ActivityEntry } from '@/components/inventory/activity-list';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Props = {
    filters: { user: number | null; type: string | null; q: string };
    people: { id: number; name: string }[];
    types: { key: string; label: string }[];
    entries: ActivityEntry[];
    page: {
        current: number;
        last: number;
        total: number;
        prev: string | null;
        next: string | null;
    };
};

const selectClass =
    'h-9 rounded-md border border-input bg-background px-2 text-sm shadow-xs';

export default function AdminActivity({
    filters,
    people,
    types,
    entries,
    page,
}: Props) {
    const [q, setQ] = useState(filters.q);

    const apply = (next: Partial<Props['filters']>) => {
        const f = { ...filters, q, ...next };
        router.get(
            '/admin/activity',
            {
                ...(f.user ? { user: f.user } : {}),
                ...(f.type ? { type: f.type } : {}),
                ...(f.q ? { q: f.q } : {}),
            },
            { preserveState: true, preserveScroll: true, replace: true },
        );
    };

    // Typing: search after a short pause.
    useEffect(() => {
        if (q === filters.q) {
            return;
        }

        const t = window.setTimeout(() => apply({ q }), 400);

        return () => window.clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [q]);

    return (
        <>
            <Head title="Activity" />
            <PageShell className="mx-0 max-w-none p-0 md:p-0">
                <PageHeader
                    title="Activity"
                    description="Who added, changed, sold, rented, archived or deleted what. Kept for a year. Automatic syncs (SmartThings, Autotask) aren’t listed."
                />

                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-48 flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={q}
                            onChange={(e) => setQ(e.target.value)}
                            placeholder="Search names and notes"
                            className="pl-8"
                        />
                    </div>
                    <select
                        aria-label="Person"
                        className={selectClass}
                        value={filters.user ?? ''}
                        onChange={(e) =>
                            apply({
                                user: e.target.value
                                    ? Number(e.target.value)
                                    : null,
                            })
                        }
                    >
                        <option value="">Everyone</option>
                        {people.map((p) => (
                            <option key={p.id} value={p.id}>
                                {p.name}
                            </option>
                        ))}
                    </select>
                    <select
                        aria-label="What"
                        className={selectClass}
                        value={filters.type ?? ''}
                        onChange={(e) =>
                            apply({ type: e.target.value || null })
                        }
                    >
                        <option value="">Everything</option>
                        {types.map((t) => (
                            <option key={t.key} value={t.key}>
                                {t.label}
                            </option>
                        ))}
                    </select>
                    <Button
                        variant="outline"
                        size="icon"
                        aria-label="Refresh"
                        onClick={() =>
                            router.reload({ only: ['entries', 'page'] })
                        }
                    >
                        <RefreshCw />
                    </Button>
                </div>

                <Panel
                    title={`${page.total} ${page.total === 1 ? 'entry' : 'entries'}`}
                >
                    <ActivityList
                        entries={entries}
                        empty="Nothing recorded yet. Changes people make from now on appear here."
                    />
                </Panel>

                {page.last > 1 && (
                    <div className="flex items-center justify-between text-sm">
                        {page.prev ? (
                            <Link href={page.prev} preserveScroll>
                                <Button variant="outline" size="sm">
                                    Newer
                                </Button>
                            </Link>
                        ) : (
                            <span />
                        )}
                        <span className="text-muted-foreground">
                            Page {page.current} of {page.last}
                        </span>
                        {page.next ? (
                            <Link href={page.next} preserveScroll>
                                <Button variant="outline" size="sm">
                                    Older
                                </Button>
                            </Link>
                        ) : (
                            <span />
                        )}
                    </div>
                )}
            </PageShell>
        </>
    );
}

AdminActivity.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings/profile' },
        { title: 'Activity', href: '/admin/activity' },
    ],
};
