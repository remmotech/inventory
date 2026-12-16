import { Head, Link, router } from '@inertiajs/react';
import { Plus, Receipt, Search, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatDate } from '@/components/inventory/battery';
import { ChargeStatusBadge, money } from '@/components/inventory/customer-bits';
import {
    EmptyState,
    PageHeader,
    PageShell,
    Pagination,
    Panel,
} from '@/components/inventory/page';
import { Pill } from '@/components/inventory/badges';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Paginated, Sale } from '@/types';

export default function SalesIndex({
    sales,
    search: initial,
}: {
    sales: Paginated<Sale>;
    search: string;
}) {
    const [search, setSearch] = useState(initial);
    const first = useRef(true);

    useEffect(() => {
        if (first.current) {
            first.current = false;

            return;
        }

        const t = setTimeout(
            () =>
                router.get('/sales', search ? { search } : {}, {
                    preserveState: true,
                    replace: true,
                }),
            300,
        );

        return () => clearTimeout(t);
    }, [search]);

    const undo = (s: Sale) => {
        if (
            confirm(
                `Undo this sale? ${s.quantity} × ${s.item_name} go back into stock.`,
            )
        ) {
            router.delete(`/sales/${s.id}`, { preserveScroll: true });
        }
    };

    return (
        <>
            <Head title="Sales" />
            <PageShell>
                <PageHeader
                    title="Sales"
                    description="Everything you've sold, with what went on the invoice."
                    actions={
                        <Button asChild>
                            <Link href="/sales/create">
                                <Plus /> Sell an item
                            </Link>
                        </Button>
                    }
                />

                <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search item or customer…"
                        className="pl-9"
                    />
                </div>

                <Panel>
                    {sales.data.length === 0 ? (
                        <EmptyState
                            icon={Receipt}
                            title="No sales yet"
                            description="Mark an item as Sellable, then tap Sell on it."
                        />
                    ) : (
                        <ul className="divide-y">
                            {sales.data.map((s) => (
                                <li key={s.id} className="space-y-2 px-4 py-3">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="truncate font-medium">
                                                {s.item_id ? (
                                                    <Link
                                                        href={`/items/${s.item_id}`}
                                                        className="hover:underline"
                                                    >
                                                        {s.item_name}
                                                    </Link>
                                                ) : (
                                                    s.item_name
                                                )}
                                                {s.quantity > 1 && (
                                                    <span className="text-muted-foreground">
                                                        {' '}
                                                        ×{s.quantity}
                                                    </span>
                                                )}
                                            </p>
                                            <p className="truncate text-sm text-muted-foreground">
                                                {s.customer ? (
                                                    <Link
                                                        href={`/customers/${s.customer.id}`}
                                                        className="underline"
                                                    >
                                                        {s.customer.name}
                                                    </Link>
                                                ) : (
                                                    'No customer'
                                                )}
                                                {' · '}
                                                {formatDate(s.sold_at)}
                                            </p>
                                        </div>
                                        <div className="shrink-0 text-right">
                                            <p className="font-semibold tabular-nums">
                                                {money(s.total_customer)}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                profit {money(s.total_profit)}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                        <Pill
                                            color={
                                                s.invoice_taxable
                                                    ? 'amber'
                                                    : 'blue'
                                            }
                                        >
                                            {s.invoice_taxable
                                                ? 'Taxable invoice'
                                                : 'Non-taxable invoice'}
                                        </Pill>
                                        <span className="text-muted-foreground">
                                            Invoice {money(s.total_invoice)}
                                        </span>
                                        {s.charge && (
                                            <ChargeStatusBadge
                                                charge={s.charge}
                                            />
                                        )}
                                        {s.charge?.status !== 'posted' && (
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                className="ml-auto h-7"
                                                onClick={() => undo(s)}
                                            >
                                                <Undo2 /> Undo
                                            </Button>
                                        )}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                    <Pagination page={sales} />
                </Panel>
            </PageShell>
        </>
    );
}

SalesIndex.layout = {
    breadcrumbs: [{ title: 'Sales', href: '/sales' }],
};
