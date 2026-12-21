import { Link, router } from '@inertiajs/react';
import { Copy, GitMerge, Loader2, Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export type SimilarItem = {
    id: number;
    name: string;
    quantity: number;
    barcode: string | null;
    sku: string | null;
    type: string;
    photo_url: string | null;
    similarity?: number;
    match?: 'name' | 'barcode';
};

async function fetchItems(
    name: string,
    except?: number | null,
    search = false,
    barcode = '',
): Promise<SimilarItem[]> {
    const q = new URLSearchParams({ name: name || barcode });

    if (barcode) {
        q.set('barcode', barcode);
    }

    if (except) {
        q.set('except', String(except));
    }

    if (search) {
        q.set('search', '1');
    }

    const res = await fetch(`/items/similar?${q}`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
    });

    return res.ok ? ((await res.json()).items ?? []) : [];
}

/** Items with the same barcode (in any format) or the same / nearly the same name. */
export function useSimilarItems(
    name: string,
    except?: number | null,
    barcode = '',
): SimilarItem[] {
    const [items, setItems] = useState<SimilarItem[]>([]);

    useEffect(() => {
        const n = name.trim();
        const b = barcode.trim();

        if (n.length < 3 && !b) {
            setItems([]);

            return;
        }

        let cancelled = false;
        const t = setTimeout(() => {
            void fetchItems(n, except, false, b)
                .then((r) => !cancelled && setItems(r))
                .catch(() => !cancelled && setItems([]));
        }, 400);

        return () => {
            cancelled = true;
            clearTimeout(t);
        };
    }, [name, except, barcode]);

    return items;
}

function Thumb({ item }: { item: SimilarItem }) {
    return item.photo_url ? (
        <img
            src={item.photo_url}
            alt=""
            className="size-10 shrink-0 rounded object-cover"
        />
    ) : (
        <div className="flex size-10 shrink-0 items-center justify-center rounded bg-muted text-muted-foreground">
            <Copy className="size-4" />
        </div>
    );
}

/**
 * Shown while adding an item: "You may already have this", with
 * "Add N to it instead" (also remembers the scanned barcode on that item).
 */
export function DuplicateWarning({
    items,
    quantity,
    barcode,
    editing,
    onAddedStock,
}: {
    items: SimilarItem[];
    quantity: number;
    barcode: string;
    editing: boolean;
    /** Ran once the stock went to the existing item (e.g. to remove the draft this came from). */
    onAddedStock?: () => void;
}) {
    const [dismissed, setDismissed] = useState<number[]>([]);
    const [busy, setBusy] = useState<number | null>(null);
    const shown = items.filter((i) => !dismissed.includes(i.id));

    if (!shown.length) {
        return null;
    }

    const qty = Math.max(1, quantity || 1);

    return (
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 sm:col-span-2 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
            <p className="font-medium">
                {editing
                    ? 'Looks like there’s another item with this name'
                    : 'You may already have this'}
            </p>
            <ul className="space-y-2">
                {shown.map((i) => (
                    <li
                        key={i.id}
                        className="flex flex-wrap items-center gap-3 rounded-md bg-background/70 p-2 dark:bg-background/20"
                    >
                        <Thumb item={i} />
                        <div className="min-w-0 flex-1">
                            <Link
                                href={`/items/${i.id}`}
                                className="block truncate font-medium underline-offset-2 hover:underline"
                            >
                                {i.name}
                            </Link>
                            <p className="text-xs opacity-80">
                                {i.quantity} in stock
                                {i.barcode
                                    ? ` · barcode ${i.barcode}`
                                    : ' · no barcode'}
                                {i.match === 'barcode'
                                    ? ' · same barcode'
                                    : i.similarity !== undefined &&
                                        i.similarity < 100
                                      ? ' · similar name'
                                      : ''}
                            </p>
                        </div>
                        <div className="flex gap-1.5">
                            {editing ? (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    asChild
                                >
                                    <Link href={`/items/${i.id}`}>
                                        <GitMerge /> Open to merge
                                    </Link>
                                </Button>
                            ) : (
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={busy !== null}
                                    onClick={() =>
                                        router.post(
                                            `/items/${i.id}/add-stock`,
                                            {
                                                quantity: qty,
                                                barcode: barcode || null,
                                            },
                                            {
                                                onStart: () => setBusy(i.id),
                                                onFinish: () => setBusy(null),
                                                onSuccess: () =>
                                                    onAddedStock?.(),
                                            },
                                        )
                                    }
                                >
                                    {busy === i.id ? (
                                        <Loader2 className="animate-spin" />
                                    ) : (
                                        <Plus />
                                    )}{' '}
                                    Add {qty} to it instead
                                </Button>
                            )}
                            <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                    setDismissed((d) => [...d, i.id])
                                }
                            >
                                Different item
                            </Button>
                        </div>
                    </li>
                ))}
            </ul>
            {!editing && barcode && (
                <p className="text-xs opacity-80">
                    Adding to an existing item also saves this barcode on it, so
                    the next scan finds it.
                </p>
            )}
        </div>
    );
}

/** On an item's page: pick another item and fold it into this one. */
export function MergeDialog({
    itemId,
    itemName,
    suggestions,
}: {
    itemId: number;
    itemName: string;
    suggestions: SimilarItem[];
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<SimilarItem[]>(suggestions);
    const [picked, setPicked] = useState<SimilarItem | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) {
            return;
        }

        const q = query.trim();

        if (!q) {
            setResults(suggestions);

            return;
        }

        let cancelled = false;
        const t = setTimeout(
            () =>
                fetchItems(q, itemId, true).then(
                    (r) => !cancelled && setResults(r),
                ),
            300,
        );

        return () => {
            cancelled = true;
            clearTimeout(t);
        };
    }, [query, open, itemId, suggestions]);

    const merge = () =>
        picked &&
        router.post(
            `/items/${itemId}/merge`,
            { duplicate_id: picked.id },
            {
                preserveScroll: true,
                onStart: () => setBusy(true),
                onFinish: () => setBusy(false),
                onSuccess: () => setOpen(false),
                onError: (e) =>
                    setError(Object.values(e)[0] ?? 'Could not merge.'),
            },
        );

    return (
        <Dialog
            open={open}
            onOpenChange={(o) => {
                setOpen(o);
                setPicked(null);
                setQuery('');
                setError(null);
            }}
        >
            <DialogTrigger asChild>
                <Button variant="outline">
                    <GitMerge /> Merge duplicate
                </Button>
            </DialogTrigger>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Merge a duplicate into this item</DialogTitle>
                    <DialogDescription>
                        The other item’s quantity is added here, and its photos,
                        barcodes, trackers, rentals and sales move over. Then
                        it’s deleted.
                    </DialogDescription>
                </DialogHeader>

                {!picked ? (
                    <div className="space-y-3">
                        <div className="relative">
                            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="Search by name, SKU or barcode…"
                                className="pl-9"
                                autoFocus
                            />
                        </div>
                        {!query && suggestions.length > 0 && (
                            <p className="text-xs text-muted-foreground">
                                Same barcode or a similar name:
                            </p>
                        )}
                        <ul className="max-h-72 space-y-1 overflow-y-auto">
                            {results.map((i) => (
                                <li key={i.id}>
                                    <button
                                        type="button"
                                        onClick={() => setPicked(i)}
                                        className="flex w-full items-center gap-3 rounded-md p-2 text-left hover:bg-accent"
                                    >
                                        <Thumb item={i} />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate font-medium">
                                                {i.name}
                                            </span>
                                            <span className="text-xs text-muted-foreground">
                                                #{i.id} · {i.quantity} in stock
                                                {i.barcode
                                                    ? ` · ${i.barcode}`
                                                    : ''}
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            ))}
                            {results.length === 0 && (
                                <li className="py-6 text-center text-sm text-muted-foreground">
                                    {query
                                        ? 'No matching items.'
                                        : 'Search for the item to merge.'}
                                </li>
                            )}
                        </ul>
                    </div>
                ) : (
                    <div className="space-y-3 text-sm">
                        <div
                            className={cn(
                                'flex items-center gap-3 rounded-md border p-2',
                            )}
                        >
                            <Thumb item={picked} />
                            <div className="min-w-0">
                                <p className="truncate font-medium">
                                    {picked.name}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    #{picked.id} · {picked.quantity} in stock
                                </p>
                            </div>
                        </div>
                        <p>
                            Merge it into <b>{itemName}</b>? Its{' '}
                            {picked.quantity}{' '}
                            {picked.quantity === 1 ? 'unit is' : 'units are'}{' '}
                            added here and item #{picked.id} is deleted. This
                            can’t be undone.
                        </p>
                        {error && <p className="text-red-600">{error}</p>}
                        <DialogFooter>
                            <Button
                                variant="ghost"
                                onClick={() => setPicked(null)}
                            >
                                Back
                            </Button>
                            <Button onClick={merge} disabled={busy}>
                                {busy ? (
                                    <Loader2 className="animate-spin" />
                                ) : (
                                    <GitMerge />
                                )}{' '}
                                Merge
                            </Button>
                        </DialogFooter>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
