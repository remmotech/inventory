import { Head, Link } from '@inertiajs/react';
import { Copy, Download, PackageCheck } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { money } from '@/components/inventory/customer-bits';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Row = {
    id: number;
    name: string;
    sku: string | null;
    brand: string | null;
    model_number: string | null;
    barcode: string | null;
    location: string | null;
    quantity: number;
    min_quantity: number;
    suggested: number;
    price: number | null;
    cost: number | null;
};

export default function Reorder({ items }: { items: Row[] }) {
    const [qty, setQty] = useState<Record<number, string>>(() =>
        Object.fromEntries(items.map((i) => [i.id, String(i.suggested)])),
    );
    const n = (id: number) => Math.max(0, parseInt(qty[id] ?? '0', 10) || 0);
    const total = items.reduce((t, i) => t + (i.price ?? 0) * n(i.id), 0);
    const missingPrice = items.some((i) => i.price === null && n(i.id) > 0);

    const copy = () => {
        const text = items
            .filter((i) => n(i.id) > 0)
            .map((i) => {
                const what = [i.brand, i.model_number]
                    .filter(Boolean)
                    .join(' ');

                return `${n(i.id)} × ${i.name}${what ? ` (${what})` : ''}${i.sku ? ` [${i.sku}]` : ''}`;
            })
            .join('\n');
        void navigator.clipboard
            ?.writeText(text)
            .then(() =>
                toast.success(
                    'Copied: paste it into an email to your supplier.',
                ),
            );
    };

    return (
        <>
            <Head title="Reorder list" />
            <PageShell>
                <PageHeader
                    title="Reorder list"
                    description="Items at or under their low-stock minimum. The suggested amount brings each back to twice its minimum; change any number before you copy or download."
                    actions={
                        items.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                                <Button onClick={copy}>
                                    <Copy /> Copy list
                                </Button>
                                <Button variant="outline" asChild>
                                    <a href="/items/reorder/export">
                                        <Download /> CSV
                                    </a>
                                </Button>
                            </div>
                        )
                    }
                />
                {items.length ? (
                    <Panel>
                        <ul className="divide-y">
                            {items.map((i) => (
                                <li
                                    key={i.id}
                                    className="flex items-center gap-3 px-4 py-3"
                                >
                                    <div className="min-w-0 flex-1">
                                        <Link
                                            href={`/items/${i.id}`}
                                            className="block truncate font-medium hover:underline"
                                        >
                                            {i.name}
                                        </Link>
                                        <p className="truncate text-xs text-muted-foreground">
                                            Have {i.quantity} · minimum{' '}
                                            {i.min_quantity}
                                            {i.location && ` · ${i.location}`}
                                            {i.price !== null &&
                                                ` · ${money(i.price)} each`}
                                        </p>
                                    </div>
                                    <label className="flex items-center gap-1.5 text-sm">
                                        <span className="text-muted-foreground">
                                            Order
                                        </span>
                                        <Input
                                            type="number"
                                            min={0}
                                            inputMode="numeric"
                                            value={qty[i.id] ?? ''}
                                            onChange={(e) =>
                                                setQty((q) => ({
                                                    ...q,
                                                    [i.id]: e.target.value,
                                                }))
                                            }
                                            className="h-9 w-20 text-right"
                                            aria-label={`How many ${i.name} to order`}
                                        />
                                    </label>
                                </li>
                            ))}
                        </ul>
                        <p className="border-t px-4 py-3 text-sm">
                            Estimated cost:{' '}
                            <span className="font-semibold">
                                {money(total)}
                            </span>
                            {missingPrice && (
                                <span className="text-muted-foreground">
                                    {' '}
                                    (some items have no purchase price)
                                </span>
                            )}
                        </p>
                    </Panel>
                ) : (
                    <Panel>
                        <div className="flex flex-col items-center gap-2 p-8 text-center">
                            <PackageCheck className="size-8 text-muted-foreground" />
                            <p className="text-sm text-muted-foreground">
                                Nothing to reorder: every item with a low-stock
                                minimum has enough.
                            </p>
                        </div>
                    </Panel>
                )}
            </PageShell>
        </>
    );
}

Reorder.layout = {
    breadcrumbs: [
        { title: 'Items', href: '/items' },
        { title: 'Reorder list', href: '/items/reorder' },
    ],
};
