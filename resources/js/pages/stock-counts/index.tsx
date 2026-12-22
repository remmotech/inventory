import { Head, Link, useForm } from '@inertiajs/react';
import { ClipboardList, Loader2 } from 'lucide-react';
import { Pill } from '@/components/inventory/badges';
import { NativeSelect } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';

type Count = {
    id: number;
    location: string;
    user: string | null;
    status: 'open' | 'applied' | 'closed';
    lines: number;
    counted: number;
    off: number;
    at: string;
};

const STATUS = {
    open: ['In progress', 'blue'],
    applied: ['Applied', 'green'],
    closed: ['Closed, no changes', 'slate'],
} as const;

export default function StockCounts({
    counts,
    locations,
}: {
    counts: Count[];
    locations: { id: number; name: string }[];
}) {
    const form = useForm({ location_id: '' });

    return (
        <>
            <Head title="Stock counts" />
            <PageShell>
                <PageHeader
                    title="Stock counts"
                    description="Walk a shelf or room scanning what's there. The app shows what's missing, what's extra and what's in the wrong place, and can fix the quantities."
                />
                <Panel title="Start a count">
                    <form
                        className="flex flex-wrap items-end gap-2 p-4"
                        onSubmit={(e) => {
                            e.preventDefault();
                            form.transform((d) => ({
                                location_id: d.location_id
                                    ? Number(d.location_id)
                                    : null,
                            }));
                            form.post('/stock-counts');
                        }}
                    >
                        <label className="min-w-56 flex-1 space-y-1 text-sm">
                            <span className="font-medium">Where</span>
                            <NativeSelect
                                value={form.data.location_id}
                                onChange={(e) =>
                                    form.setData('location_id', e.target.value)
                                }
                                className="h-11"
                            >
                                <option value="">
                                    Everything (all locations)
                                </option>
                                {locations.map((l) => (
                                    <option key={l.id} value={l.id}>
                                        {l.name}
                                    </option>
                                ))}
                            </NativeSelect>
                        </label>
                        <Button
                            type="submit"
                            className="h-11"
                            disabled={form.processing}
                        >
                            {form.processing ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <ClipboardList />
                            )}
                            Start counting
                        </Button>
                    </form>
                </Panel>

                {counts.length > 0 && (
                    <Panel title="Counts">
                        <ul className="divide-y">
                            {counts.map((c) => (
                                <li key={c.id}>
                                    <Link
                                        href={`/stock-counts/${c.id}`}
                                        className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate font-medium">
                                                {c.location}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                {new Date(c.at).toLocaleString(
                                                    undefined,
                                                    {
                                                        month: 'short',
                                                        day: 'numeric',
                                                        hour: 'numeric',
                                                        minute: '2-digit',
                                                    },
                                                )}
                                                {c.user && ` · ${c.user}`} ·{' '}
                                                {c.counted} of {c.lines} counted
                                                {c.off > 0 && ` · ${c.off} off`}
                                            </p>
                                        </div>
                                        <Pill color={STATUS[c.status][1]}>
                                            {STATUS[c.status][0]}
                                        </Pill>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </Panel>
                )}
            </PageShell>
        </>
    );
}

StockCounts.layout = {
    breadcrumbs: [
        { title: 'Items', href: '/items' },
        { title: 'Stock counts', href: '/stock-counts' },
    ],
};
