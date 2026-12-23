import { Head, Link } from '@inertiajs/react';
import { Package, Plus } from 'lucide-react';
import { Pill } from '@/components/inventory/badges';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { RentalsTabs } from '@/components/inventory/rentals-tabs';
import { Button } from '@/components/ui/button';

export type KitItem = {
    id: number;
    name: string;
    quantity: number;
    free: number;
};
export type Kit = {
    id: number;
    name: string;
    code: string;
    notes: string | null;
    items: KitItem[];
    ready: boolean;
};

export default function Kits({ kits }: { kits: Kit[] }) {
    return (
        <>
            <Head title="Rentals" />
            <PageShell>
                <PageHeader
                    title="Rentals"
                    description="Kits: sets of items rented out together. One scan of a kit's label rents out everything in it, and they come back together."
                    actions={
                        <Button asChild>
                            <Link href="/kits/create">
                                <Plus /> New kit
                            </Link>
                        </Button>
                    }
                />

                <RentalsTabs />
                {kits.length ? (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {kits.map((k) => (
                            <Link
                                key={k.id}
                                href={`/kits/${k.id}`}
                                className="rounded-xl border bg-card p-4 shadow-xs transition-colors hover:bg-accent/50"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <p className="font-medium">{k.name}</p>
                                    {k.ready ? (
                                        <Pill color="green">Ready</Pill>
                                    ) : (
                                        <Pill color="amber">Not all here</Pill>
                                    )}
                                </div>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    {k.code} · {k.items.length} item
                                    {k.items.length === 1 ? '' : 's'}
                                </p>
                                <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                                    {k.items
                                        .map(
                                            (i) =>
                                                `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ''}`,
                                        )
                                        .join(', ')}
                                </p>
                            </Link>
                        ))}
                    </div>
                ) : (
                    <Panel>
                        <div className="flex flex-col items-center gap-3 p-8 text-center">
                            <Package className="size-8 text-muted-foreground" />
                            <p className="text-sm text-muted-foreground">
                                No kits yet. Make one from items you often rent
                                out together, like a projector, its cable and a
                                clicker.
                            </p>
                            <Button asChild>
                                <Link href="/kits/create">
                                    <Plus /> New kit
                                </Link>
                            </Button>
                        </div>
                    </Panel>
                )}
            </PageShell>
        </>
    );
}

Kits.layout = {
    breadcrumbs: [
        { title: 'Rentals', href: '/rentals' },
        { title: 'Kits', href: '/kits' },
    ],
};
