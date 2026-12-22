import { Head, router } from '@inertiajs/react';
import { Check, Minus, Plus, ScanLine } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Pill } from '@/components/inventory/badges';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Scanner } from '@/components/inventory/scanner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { xsrf } from '@/lib/e2e';
import { cn } from '@/lib/utils';

type Line = {
    id: number;
    item_id: number;
    name: string;
    sku: string | null;
    photo_url: string | null;
    listed_at: string | null;
    expected: number;
    counted: number;
    touched: boolean;
    extra: boolean;
};
type Props = {
    count: {
        id: number;
        location: string;
        location_id: number | null;
        status: 'open' | 'applied' | 'closed';
        lines: Line[];
    };
};
type Filter = 'all' | 'todo' | 'off';

async function send(
    url: string,
    method: string,
    body: Record<string, unknown>,
) {
    const r = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-XSRF-TOKEN': xsrf(),
        },
        body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));

    if (!r.ok) {
        throw new Error(data.message ?? 'Something went wrong.');
    }

    return data;
}

function state(l: Line): 'ok' | 'missing' | 'extra' | 'todo' | 'more' {
    if (l.extra) {
        return 'extra';
    }

    if (!l.touched) {
        return 'todo';
    }

    return l.counted === l.expected
        ? 'ok'
        : l.counted < l.expected
          ? 'missing'
          : 'more';
}

export default function StockCountShow({ count }: Props) {
    const open = count.status === 'open';
    const [lines, setLines] = useState<Line[]>(count.lines);
    const [scanning, setScanning] = useState(false);
    const [busy, setBusy] = useState(false);
    const [filter, setFilter] = useState<Filter>('all');
    const [finishing, setFinishing] = useState(false);
    const [zero, setZero] = useState(false);
    const [last, setLast] = useState<number | null>(null);

    const stats = useMemo(() => {
        const s = { todo: 0, ok: 0, off: 0 };
        lines.forEach((l) => {
            const st = state(l);
            s[st === 'todo' ? 'todo' : st === 'ok' ? 'ok' : 'off']++;
        });

        return s;
    }, [lines]);
    const shown = lines.filter((l) =>
        filter === 'todo'
            ? state(l) === 'todo'
            : filter === 'off'
              ? !['ok', 'todo'].includes(state(l))
              : true,
    );

    const update = (id: number, patch: Partial<Line>) =>
        setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));

    const onCode = async (code: string) => {
        if (busy) {
            return;
        }

        setBusy(true);

        try {
            const { line } = await send(
                `/stock-counts/${count.id}/scan`,
                'POST',
                { code },
            );
            setLines((ls) =>
                ls.some((l) => l.id === line.id)
                    ? ls.map((l) =>
                          l.id === line.id
                              ? { ...l, counted: line.counted, touched: true }
                              : l,
                      )
                    : [
                          ...ls,
                          {
                              id: line.id,
                              item_id: line.item_id,
                              name: line.name,
                              sku: null,
                              photo_url: null,
                              listed_at: null,
                              expected: line.expected,
                              counted: line.counted,
                              touched: true,
                              extra: line.extra,
                          },
                      ],
            );
            setLast(line.id);
            toast.success(`${line.name}: ${line.counted}`, { duration: 1200 });
            navigator.vibrate?.(60);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Couldn’t count it.');
        } finally {
            setBusy(false);
        }
    };

    const setCounted = async (l: Line, value: number) => {
        const v = Math.max(0, value);
        const before = { counted: l.counted, touched: l.touched };
        update(l.id, { counted: v, touched: true });

        try {
            await send(`/stock-counts/${count.id}/lines/${l.id}`, 'PUT', {
                counted: v,
            });
        } catch (e) {
            update(l.id, before);
            toast.error(e instanceof Error ? e.message : 'Not saved.');
        }
    };

    return (
        <>
            <Head title={`Count: ${count.location}`} />
            <PageShell>
                <PageHeader
                    title={`Count: ${count.location}`}
                    description={
                        open
                            ? 'Scan each thing you find (each scan adds 1), or type the number. Rented-out units aren’t expected on the shelf.'
                            : count.status === 'applied'
                              ? 'Finished: the counted quantities were applied.'
                              : 'Finished without changing anything.'
                    }
                    actions={
                        open && (
                            <Button onClick={() => setFinishing(true)}>
                                <Check /> Finish
                            </Button>
                        )
                    }
                />

                <div className="grid grid-cols-3 gap-2">
                    {(
                        [
                            ['all', 'Counted OK', stats.ok],
                            ['todo', 'Not counted yet', stats.todo],
                            ['off', 'Off', stats.off],
                        ] as const
                    ).map(([key, label, n]) => (
                        <button
                            key={key}
                            type="button"
                            onClick={() =>
                                setFilter(filter === key ? 'all' : key)
                            }
                            className={cn(
                                'rounded-xl border p-3 text-left',
                                filter === key &&
                                    key !== 'all' &&
                                    'border-[#F07569] bg-[#F07569]/5',
                            )}
                        >
                            <p
                                className={cn(
                                    'text-2xl font-semibold tabular-nums',
                                    key === 'off' && n > 0 && 'text-red-600',
                                )}
                            >
                                {n}
                            </p>
                            <p className="text-xs text-muted-foreground">
                                {label}
                            </p>
                        </button>
                    ))}
                </div>

                {open && (
                    <Panel>
                        <div className="p-4">
                            {scanning ? (
                                <div className="space-y-2">
                                    <Scanner
                                        onCode={(c) => void onCode(c)}
                                        paused={busy}
                                    />
                                    <Button
                                        variant="outline"
                                        className="w-full"
                                        onClick={() => setScanning(false)}
                                    >
                                        Stop scanning
                                    </Button>
                                </div>
                            ) : (
                                <Button
                                    className="h-12 w-full"
                                    onClick={() => setScanning(true)}
                                >
                                    <ScanLine /> Scan items
                                </Button>
                            )}
                        </div>
                    </Panel>
                )}

                <Panel
                    title={
                        filter === 'todo'
                            ? 'Not counted yet'
                            : filter === 'off'
                              ? 'Off'
                              : 'Items'
                    }
                >
                    <ul className="divide-y">
                        {shown.map((l) => {
                            const st = state(l);

                            return (
                                <li
                                    key={l.id}
                                    className={cn(
                                        'flex items-center gap-3 px-4 py-2.5',
                                        last === l.id && 'bg-[#F07569]/5',
                                    )}
                                >
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-medium">
                                            {l.name}
                                        </p>
                                        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                                            Expected {l.expected}
                                            {st === 'missing' && (
                                                <Pill color="red">
                                                    {l.expected - l.counted}{' '}
                                                    missing
                                                </Pill>
                                            )}
                                            {st === 'more' && (
                                                <Pill color="amber">
                                                    {l.counted - l.expected}{' '}
                                                    more than listed
                                                </Pill>
                                            )}
                                            {st === 'extra' && (
                                                <Pill color="amber">
                                                    Not listed here
                                                    {l.listed_at
                                                        ? ` (listed at ${l.listed_at})`
                                                        : ''}
                                                </Pill>
                                            )}
                                            {st === 'ok' && (
                                                <Pill color="green">OK</Pill>
                                            )}
                                        </p>
                                    </div>
                                    {open ? (
                                        <div className="flex items-center gap-1">
                                            <Button
                                                variant="outline"
                                                size="icon"
                                                aria-label="One less"
                                                onClick={() =>
                                                    void setCounted(
                                                        l,
                                                        l.counted - 1,
                                                    )
                                                }
                                                disabled={l.counted === 0}
                                            >
                                                <Minus />
                                            </Button>
                                            <Input
                                                type="number"
                                                min={0}
                                                inputMode="numeric"
                                                value={
                                                    l.touched ? l.counted : ''
                                                }
                                                placeholder="–"
                                                onChange={(e) =>
                                                    update(l.id, {
                                                        counted: Math.max(
                                                            0,
                                                            parseInt(
                                                                e.target
                                                                    .value ||
                                                                    '0',
                                                                10,
                                                            ) || 0,
                                                        ),
                                                    })
                                                }
                                                onBlur={(e) => {
                                                    if (e.target.value !== '') {
                                                        void setCounted(
                                                            l,
                                                            parseInt(
                                                                e.target.value,
                                                                10,
                                                            ) || 0,
                                                        );
                                                    }
                                                }}
                                                className="h-9 w-16 text-center"
                                                aria-label={`Counted ${l.name}`}
                                            />
                                            <Button
                                                variant="outline"
                                                size="icon"
                                                aria-label="One more"
                                                onClick={() =>
                                                    void setCounted(
                                                        l,
                                                        l.counted + 1,
                                                    )
                                                }
                                            >
                                                <Plus />
                                            </Button>
                                        </div>
                                    ) : (
                                        <span className="text-sm tabular-nums">
                                            {l.touched ? l.counted : '–'}
                                        </span>
                                    )}
                                </li>
                            );
                        })}
                        {!shown.length && (
                            <li className="p-6 text-center text-sm text-muted-foreground">
                                {filter === 'all'
                                    ? 'No items here yet: scan to add them.'
                                    : 'Nothing here.'}
                            </li>
                        )}
                    </ul>
                </Panel>
            </PageShell>

            <Dialog open={finishing} onOpenChange={setFinishing}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Finish the count</DialogTitle>
                        <DialogDescription>
                            {stats.off} item{stats.off === 1 ? '' : 's'} off,{' '}
                            {stats.todo} not counted. Apply sets each counted
                            item’s quantity to what you counted (plus any out on
                            rent). Items found but listed somewhere else aren’t
                            changed.
                        </DialogDescription>
                    </DialogHeader>
                    {stats.todo > 0 && (
                        <label className="flex cursor-pointer items-start gap-2 text-sm">
                            <Checkbox
                                className="mt-0.5"
                                checked={zero}
                                onCheckedChange={(v) => setZero(v === true)}
                            />
                            <span>
                                Items I didn’t count aren’t there (set them to
                                0)
                                <span className="block text-xs text-muted-foreground">
                                    Leave this off to keep their quantities as
                                    they are.
                                </span>
                            </span>
                        </label>
                    )}
                    <DialogFooter className="gap-2">
                        <Button
                            variant="outline"
                            onClick={() =>
                                router.post(
                                    `/stock-counts/${count.id}/finish`,
                                    { apply: false },
                                )
                            }
                        >
                            Close without changes
                        </Button>
                        <Button
                            onClick={() =>
                                router.post(
                                    `/stock-counts/${count.id}/finish`,
                                    {
                                        apply: true,
                                        uncounted_zero: zero,
                                    },
                                )
                            }
                        >
                            Apply counts
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

StockCountShow.layout = {
    breadcrumbs: [
        { title: 'Items', href: '/items' },
        { title: 'Stock counts', href: '/stock-counts' },
        { title: 'Count', href: '#' },
    ],
};
