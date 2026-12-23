import { Head } from '@inertiajs/react';
import { Minus, Plus, Printer, Search } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { isNativeApp } from '@/components/native-app';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';

type LabelItem = {
    id: number;
    name: string;
    code: string | null;
    /** Kits: the page their QR opens (items: /items/{id}). */
    url?: string | null;
    category: string | null;
    location: string | null;
};

/**
 * Label sizes. "roll" = a label printer: one label per page, the page is the label.
 * "sheet" = sticker sheets on a normal printer (labels in a grid).
 */
type Layout = {
    key: string;
    name: string;
    hint: string;
    kind: 'roll' | 'sheet';
    page: string; // CSS @page size
    w: string; // one label
    h: string;
    cols?: number;
    padTop?: string;
    padLeft?: string;
    gapX?: string;
    perPage?: number;
};

const LAYOUTS: Layout[] = [
    {
        key: 'roll-2x1',
        name: 'Label printer 2 × 1 in',
        hint: 'Zebra, Rollo, Dymo 30336 and similar',
        kind: 'roll',
        page: '2in 1in',
        w: '2in',
        h: '1in',
    },
    {
        key: 'roll-62x29',
        name: 'Label printer 62 × 29 mm',
        hint: 'Brother QL DK-11209',
        kind: 'roll',
        page: '62mm 29mm',
        w: '62mm',
        h: '29mm',
    },
    {
        key: 'letter-30',
        name: 'Letter sheet, 30 labels',
        hint: 'Avery 5160 / 8160 (2⅝ × 1 in)',
        kind: 'sheet',
        page: 'letter',
        w: '2.625in',
        h: '1in',
        cols: 3,
        padTop: '0.5in',
        padLeft: '0.1875in',
        gapX: '0.125in',
        perPage: 30,
    },
    {
        key: 'a4-24',
        name: 'A4 sheet, 24 labels',
        hint: '70 × 37 mm, 3 across × 8 down',
        kind: 'sheet',
        page: 'A4',
        w: '70mm',
        h: '37mm',
        cols: 3,
        padTop: '0.5mm',
        padLeft: '0mm',
        gapX: '0mm',
        perPage: 24,
    },
];

function Label({
    item,
    layout,
    origin,
    showCode,
    showLocation,
}: {
    item: LabelItem;
    layout: Layout;
    origin: string;
    showCode: boolean;
    showLocation: boolean;
}) {
    return (
        <div
            className="label-cell flex items-center gap-[4%] overflow-hidden bg-white p-[4%] text-black"
            style={{ width: layout.w, height: layout.h }}
        >
            <QRCodeSVG
                value={`${origin}${item.url ?? `/items/${item.id}`}`}
                level="M"
                className="h-full w-auto shrink-0"
                style={{ aspectRatio: '1 / 1' }}
            />
            <div className="min-w-0 flex-1 leading-tight">
                <p className="line-clamp-2 text-[9pt] font-semibold break-words">
                    {item.name}
                </p>
                {showCode && (
                    <p className="truncate font-mono text-[7pt]">
                        {item.code ?? `#${item.id}`}
                    </p>
                )}
                {showLocation && item.location && (
                    <p className="truncate text-[7pt]">{item.location}</p>
                )}
            </div>
        </div>
    );
}

export default function ItemLabels({
    items,
    selected,
}: {
    items: LabelItem[];
    selected: number[];
}) {
    const [chosen, setChosen] = useState<Set<number>>(new Set(selected));
    const [copies, setCopies] = useState(1);
    // How many of each, when they came from "scan many" on the Scan page (?ids=1,2&n=20,3).
    const [counts, setCounts] = useState<Record<number, number>>(() => {
        if (typeof window === 'undefined') {
            return {};
        }

        const q = new URLSearchParams(window.location.search);
        const n = (q.get('n') ?? '').split(',').map(Number);

        return Object.fromEntries(
            selected
                .map((id, i) => [id, n[i]] as const)
                .filter(([, c]) => Number.isFinite(c) && c > 0)
                .map(([id, c]) => [id, Math.min(500, c)]),
        );
    });
    const [layoutKey, setLayoutKey] = useState(() => {
        try {
            return localStorage.getItem('labels.layout') ?? 'roll-2x1';
        } catch {
            return 'roll-2x1';
        }
    });
    const [skip, setSkip] = useState(0); // sheets: labels already used on a part-used sheet
    const [showCode, setShowCode] = useState(true);
    const [showLocation, setShowLocation] = useState(false);
    const [q, setQ] = useState('');
    const layout = LAYOUTS.find((l) => l.key === layoutKey) ?? LAYOUTS[0];
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const inApp = typeof window !== 'undefined' && isNativeApp();

    const shown = useMemo(() => {
        const t = q.trim().toLowerCase();

        return t
            ? items.filter((i) =>
                  [i.name, i.code, i.category, i.location].some((v) =>
                      v?.toLowerCase().includes(t),
                  ),
              )
            : items;
    }, [items, q]);

    const toPrint = items
        .filter((i) => chosen.has(i.id))
        .flatMap((i) =>
            Array.from({ length: (counts[i.id] ?? 1) * copies }, () => i),
        );

    // Sheets: the empty spots on a part-used sheet first, then the labels, a page at a time.
    const sheets: (LabelItem | null)[][] = [];

    if (layout.kind === 'sheet') {
        const cells = [...Array.from({ length: skip }, () => null), ...toPrint];
        const per = layout.perPage ?? 30;

        for (let n = 0; n < cells.length; n += per) {
            sheets.push(cells.slice(n, n + per));
        }
    }

    // While this page is open, printing prints only the labels.
    useEffect(() => {
        document.body.classList.add('printing-labels');

        return () => document.body.classList.remove('printing-labels');
    }, []);

    const pickLayout = (key: string) => {
        setLayoutKey(key);
        setSkip(0);

        try {
            localStorage.setItem('labels.layout', key);
        } catch {
            // ignore
        }
    };

    const toggle = (id: number, on: boolean) =>
        setChosen((prev) => {
            const next = new Set(prev);

            if (on) {
                next.add(id);
            } else {
                next.delete(id);
            }

            return next;
        });

    const allShownChosen =
        shown.length > 0 && shown.every((i) => chosen.has(i.id));

    return (
        <>
            <Head title="Print labels" />
            {/* The printer's page = the label (label printers) or the sheet. */}
            <style>{`@media print { @page { size: ${layout.page}; margin: 0; } }`}</style>

            <PageShell className="print:hidden">
                <PageHeader
                    title="Print labels"
                    description="QR labels for items without a barcode (cables, kits, adapters…). Scanning a label opens the item, or picks it on Sell and Rent."
                />

                {inApp && (
                    <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                        Printing doesn’t work inside the Android app. Open this
                        page on a computer, or in Chrome on the phone, to print.
                    </p>
                )}

                <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_1fr]">
                    <div className="space-y-4">
                        <Panel title="Label size">
                            <div className="space-y-1 p-2">
                                {LAYOUTS.map((l) => (
                                    <label
                                        key={l.key}
                                        className={`flex cursor-pointer items-start gap-3 rounded-md p-2 ${l.key === layout.key ? 'bg-muted' : 'hover:bg-muted/50'}`}
                                    >
                                        <input
                                            type="radio"
                                            name="layout"
                                            className="mt-1"
                                            checked={l.key === layout.key}
                                            onChange={() => pickLayout(l.key)}
                                        />
                                        <span className="text-sm">
                                            <span className="font-medium">
                                                {l.name}
                                            </span>
                                            <span className="block text-xs text-muted-foreground">
                                                {l.hint}
                                            </span>
                                        </span>
                                    </label>
                                ))}
                            </div>
                        </Panel>

                        <Panel title="On each label">
                            <div className="space-y-3 p-4 text-sm">
                                <label className="flex items-center gap-2">
                                    <Checkbox
                                        checked={showCode}
                                        onCheckedChange={(v) =>
                                            setShowCode(v === true)
                                        }
                                    />
                                    SKU or barcode (or the item number)
                                </label>
                                <label className="flex items-center gap-2">
                                    <Checkbox
                                        checked={showLocation}
                                        onCheckedChange={(v) =>
                                            setShowLocation(v === true)
                                        }
                                    />
                                    Location
                                </label>
                                <div className="flex items-center justify-between">
                                    <span>Copies of each</span>
                                    <div className="flex items-center gap-2">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="icon"
                                            aria-label="Fewer"
                                            onClick={() =>
                                                setCopies((c) =>
                                                    Math.max(1, c - 1),
                                                )
                                            }
                                        >
                                            <Minus />
                                        </Button>
                                        <span className="w-6 text-center tabular-nums">
                                            {copies}
                                        </span>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="icon"
                                            aria-label="More"
                                            onClick={() =>
                                                setCopies((c) =>
                                                    Math.min(50, c + 1),
                                                )
                                            }
                                        >
                                            <Plus />
                                        </Button>
                                    </div>
                                </div>
                                {layout.kind === 'sheet' && (
                                    <div className="flex items-center justify-between gap-3">
                                        <span>
                                            Skip labels already used on the
                                            sheet
                                        </span>
                                        <Input
                                            type="number"
                                            min={0}
                                            max={(layout.perPage ?? 1) - 1}
                                            value={skip}
                                            onChange={(e) =>
                                                setSkip(
                                                    Math.max(
                                                        0,
                                                        Math.min(
                                                            (layout.perPage ??
                                                                1) - 1,
                                                            Number(
                                                                e.target.value,
                                                            ) || 0,
                                                        ),
                                                    ),
                                                )
                                            }
                                            className="w-20"
                                        />
                                    </div>
                                )}
                            </div>
                        </Panel>

                        <Button
                            className="w-full"
                            disabled={toPrint.length === 0}
                            onClick={() => window.print()}
                        >
                            <Printer /> Print {toPrint.length}{' '}
                            {toPrint.length === 1 ? 'label' : 'labels'}
                        </Button>
                        <p className="text-xs text-muted-foreground">
                            In the print window, set the margins to None and the
                            scale to 100% (“Actual size”).
                        </p>
                    </div>

                    <div className="space-y-4">
                        <Panel
                            title={`Items (${chosen.size} chosen)`}
                            action={
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                        setChosen((prev) => {
                                            const next = new Set(prev);
                                            shown.forEach((i) =>
                                                allShownChosen
                                                    ? next.delete(i.id)
                                                    : next.add(i.id),
                                            );

                                            return next;
                                        })
                                    }
                                >
                                    {allShownChosen
                                        ? 'Untick shown'
                                        : 'Tick all shown'}
                                </Button>
                            }
                        >
                            <div className="border-b p-2">
                                <div className="relative">
                                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                                    <Input
                                        value={q}
                                        onChange={(e) => setQ(e.target.value)}
                                        placeholder="Search name, code, category, location"
                                        className="pl-8"
                                    />
                                </div>
                            </div>
                            <ul className="max-h-80 divide-y overflow-y-auto">
                                {shown.map((i) => (
                                    <li key={i.id}>
                                        <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/50">
                                            <Checkbox
                                                checked={chosen.has(i.id)}
                                                onCheckedChange={(v) =>
                                                    toggle(i.id, v === true)
                                                }
                                            />
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate">
                                                    {i.name}
                                                </span>
                                                <span className="block truncate text-xs text-muted-foreground">
                                                    {[
                                                        i.code ?? 'no barcode',
                                                        i.category,
                                                        i.location,
                                                    ]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                </span>
                                            </span>
                                            {chosen.has(i.id) && (
                                                <Input
                                                    type="number"
                                                    min={1}
                                                    max={500}
                                                    inputMode="numeric"
                                                    value={counts[i.id] ?? 1}
                                                    onClick={(e) =>
                                                        e.stopPropagation()
                                                    }
                                                    onChange={(e) =>
                                                        setCounts((c) => ({
                                                            ...c,
                                                            [i.id]: Math.max(
                                                                1,
                                                                Math.min(
                                                                    500,
                                                                    Number(
                                                                        e.target
                                                                            .value,
                                                                    ) || 1,
                                                                ),
                                                            ),
                                                        }))
                                                    }
                                                    className="h-8 w-16 text-right"
                                                    aria-label={`Labels for ${i.name}`}
                                                    title="Labels for this item"
                                                />
                                            )}
                                        </label>
                                    </li>
                                ))}
                                {shown.length === 0 && (
                                    <li className="p-4 text-sm text-muted-foreground">
                                        No items match.
                                    </li>
                                )}
                            </ul>
                        </Panel>

                        <Panel title="Preview">
                            <div className="flex flex-wrap gap-3 bg-muted/40 p-4">
                                {toPrint.slice(0, 12).map((i, n) => (
                                    <div
                                        key={`${i.id}-${n}`}
                                        className="shadow-sm ring-1 ring-black/10"
                                    >
                                        <Label
                                            item={i}
                                            layout={layout}
                                            origin={origin}
                                            showCode={showCode}
                                            showLocation={showLocation}
                                        />
                                    </div>
                                ))}
                                {toPrint.length === 0 && (
                                    <p className="text-sm text-muted-foreground">
                                        Tick some items to see their labels.
                                    </p>
                                )}
                                {toPrint.length > 12 && (
                                    <p className="self-center text-sm text-muted-foreground">
                                        +{toPrint.length - 12} more
                                    </p>
                                )}
                            </div>
                        </Panel>
                    </div>
                </div>
            </PageShell>

            {/* What actually prints: straight under <body>, hidden on screen. */}
            {typeof document !== 'undefined' &&
                createPortal(
                    <div id="label-sheet" aria-hidden>
                        {layout.kind === 'roll'
                            ? toPrint.map((i, n) => (
                                  <div
                                      key={`${i.id}-${n}`}
                                      className="label-page"
                                  >
                                      <Label
                                          item={i}
                                          layout={layout}
                                          origin={origin}
                                          showCode={showCode}
                                          showLocation={showLocation}
                                      />
                                  </div>
                              ))
                            : sheets.map((page, p) => (
                                  <div
                                      key={p}
                                      className="label-page grid content-start"
                                      style={{
                                          gridTemplateColumns: `repeat(${layout.cols}, ${layout.w})`,
                                          columnGap: layout.gapX,
                                          paddingTop: layout.padTop,
                                          paddingLeft: layout.padLeft,
                                      }}
                                  >
                                      {page.map((i, n) =>
                                          i ? (
                                              <Label
                                                  key={n}
                                                  item={i}
                                                  layout={layout}
                                                  origin={origin}
                                                  showCode={showCode}
                                                  showLocation={showLocation}
                                              />
                                          ) : (
                                              <div
                                                  key={n}
                                                  style={{
                                                      width: layout.w,
                                                      height: layout.h,
                                                  }}
                                              />
                                          ),
                                      )}
                                  </div>
                              ))}
                    </div>,
                    document.body,
                )}
        </>
    );
}

ItemLabels.layout = {
    breadcrumbs: [
        { title: 'Items', href: '/items' },
        { title: 'Print labels', href: '/items/labels' },
    ],
};
