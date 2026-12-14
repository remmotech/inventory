import { Head, Link, router } from '@inertiajs/react';
import { Boxes, ImageIcon, Plus, Radar, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
    CategoryBadge,
    StatusBadge,
    StatusLabel,
} from '@/components/inventory/badges';
import { NativeSelect } from '@/components/inventory/fields';
import {
    EmptyState,
    PageHeader,
    PageShell,
    Pagination,
    Panel,
    td,
    th,
} from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Category, Item, Option, Paginated } from '@/types';

type Filters = {
    search?: string;
    category?: string;
    location?: string;
    status?: string;
    low?: string;
};

type Props = {
    items: Paginated<Item>;
    filters: Filters;
    categories: Category[];
    locations: Option[];
    statuses: string[];
};

export default function ItemsIndex({
    items,
    filters,
    categories,
    locations,
    statuses,
}: Props) {
    const [search, setSearch] = useState(filters.search ?? '');
    const first = useRef(true);

    const apply = (next: Filters) => {
        const merged = { ...filters, ...next };
        const clean = Object.fromEntries(
            Object.entries(merged).filter(([, v]) => v !== '' && v != null),
        );
        router.get('/items', clean, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
        });
    };

    // Debounced search as you type.
    useEffect(() => {
        if (first.current) {
            first.current = false;

            return;
        }

        const t = setTimeout(() => apply({ search }), 300);

        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [search]);

    const hasFilters = Object.values(filters).some(Boolean);

    return (
        <>
            <Head title="Items" />
            <PageShell>
                <PageHeader
                    title="Items"
                    description={`${items.total} item${items.total === 1 ? '' : 's'}`}
                    actions={
                        <Button asChild>
                            <Link href="/items/create">
                                <Plus /> Add item
                            </Link>
                        </Button>
                    }
                />

                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-56 flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search name, SKU or serial…"
                            className="pl-9"
                        />
                    </div>
                    <NativeSelect
                        className="w-auto"
                        value={filters.category ?? ''}
                        onChange={(e) => apply({ category: e.target.value })}
                        aria-label="Category"
                    >
                        <option value="">All categories</option>
                        {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                                {c.name}
                            </option>
                        ))}
                    </NativeSelect>
                    <NativeSelect
                        className="w-auto max-w-56"
                        value={filters.location ?? ''}
                        onChange={(e) => apply({ location: e.target.value })}
                        aria-label="Location"
                    >
                        <option value="">All locations</option>
                        {locations.map((l) => (
                            <option key={l.id} value={l.id}>
                                {l.name}
                            </option>
                        ))}
                    </NativeSelect>
                    <NativeSelect
                        className="w-auto"
                        value={filters.status ?? ''}
                        onChange={(e) => apply({ status: e.target.value })}
                        aria-label="Status"
                    >
                        <option value="">Any status</option>
                        {statuses.map((s) => (
                            <option key={s} value={s}>
                                {StatusLabel(s)}
                            </option>
                        ))}
                    </NativeSelect>
                    <Button
                        variant={filters.low ? 'default' : 'outline'}
                        onClick={() => apply({ low: filters.low ? '' : '1' })}
                    >
                        Low stock
                    </Button>
                    {hasFilters && (
                        <Button
                            variant="ghost"
                            onClick={() => {
                                setSearch('');
                                router.get('/items', {}, { replace: true });
                            }}
                        >
                            <X /> Clear
                        </Button>
                    )}
                </div>

                <Panel>
                    {items.data.length === 0 ? (
                        <EmptyState
                            icon={Boxes}
                            title={
                                hasFilters
                                    ? 'No matching items'
                                    : 'No items yet'
                            }
                            description={
                                hasFilters
                                    ? 'Try a different search or clear the filters.'
                                    : 'Add your first item to start tracking your inventory.'
                            }
                            action={
                                !hasFilters && (
                                    <Button asChild>
                                        <Link href="/items/create">
                                            <Plus /> Add item
                                        </Link>
                                    </Button>
                                )
                            }
                        />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="border-b bg-muted/40">
                                    <tr>
                                        <th className={th}>Item</th>
                                        <th className={th}>Category</th>
                                        <th className={th}>Location</th>
                                        <th className={`${th} text-right`}>
                                            Qty
                                        </th>
                                        <th className={th}>Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {items.data.map((item) => (
                                        <tr
                                            key={item.id}
                                            className="cursor-pointer hover:bg-muted/40"
                                            onClick={() =>
                                                router.visit(
                                                    `/items/${item.id}`,
                                                )
                                            }
                                        >
                                            <td className={td}>
                                                <div className="flex items-center gap-3">
                                                    <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted">
                                                        {item.photo_url ? (
                                                            <img
                                                                src={
                                                                    item.photo_url
                                                                }
                                                                alt=""
                                                                className="size-full object-cover"
                                                            />
                                                        ) : (
                                                            <ImageIcon className="size-4 text-muted-foreground" />
                                                        )}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <Link
                                                            href={`/items/${item.id}`}
                                                            className="font-medium hover:underline"
                                                            onClick={(e) =>
                                                                e.stopPropagation()
                                                            }
                                                        >
                                                            {item.name}
                                                        </Link>
                                                        <p className="flex items-center gap-2 text-xs text-muted-foreground">
                                                            {item.sku ??
                                                                'No SKU'}
                                                            {!!item.trackers_count && (
                                                                <span className="inline-flex items-center gap-0.5">
                                                                    <Radar className="size-3" />
                                                                    {
                                                                        item.trackers_count
                                                                    }
                                                                </span>
                                                            )}
                                                        </p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className={td}>
                                                <CategoryBadge
                                                    category={item.category}
                                                />
                                            </td>
                                            <td
                                                className={`${td} text-muted-foreground`}
                                            >
                                                {item.location?.name ?? '—'}
                                            </td>
                                            <td
                                                className={`${td} text-right tabular-nums`}
                                            >
                                                <span
                                                    className={
                                                        item.is_low_stock
                                                            ? 'font-semibold text-amber-700 dark:text-amber-400'
                                                            : ''
                                                    }
                                                >
                                                    {item.quantity}
                                                </span>
                                            </td>
                                            <td className={td}>
                                                <StatusBadge
                                                    status={item.status}
                                                />
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                    <Pagination page={items} />
                </Panel>
            </PageShell>
        </>
    );
}

ItemsIndex.layout = {
    breadcrumbs: [{ title: 'Items', href: '/items' }],
};
