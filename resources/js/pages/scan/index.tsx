import { Head, Link, router } from '@inertiajs/react';
import {
    CheckCircle2,
    ExternalLink,
    ImageIcon,
    Loader2,
    Minus,
    PackagePlus,
    Plus,
    Printer,
    RotateCcw,
    SearchX,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Pill } from '@/components/inventory/badges';
import { ExistingItemActions } from '@/components/inventory/existing-item-actions';
import { PageShell, Panel } from '@/components/inventory/page';
import { lookupCode, Scanner } from '@/components/inventory/scanner';
import { Button } from '@/components/ui/button';
import { LookupLimitNotice } from '@/components/inventory/lookup-limit';
import ItemForm from '@/pages/items/form';
import { cn } from '@/lib/utils';
import type { Category, LookupResult, Option } from '@/types';

type Phase =
    | { step: 'scanning' }
    | { step: 'looking'; code: string }
    | { step: 'result'; result: LookupResult }
    | { step: 'error'; code: string; message: string };

type ItemFormOptions = {
    categories: Category[];
    locations: Option[];
    statuses: string[];
};

export default function ScanPage({ itemForm }: { itemForm?: ItemFormOptions }) {
    // Offline: the Add item form opens right here (saved as a draft), no server needed.
    const [offlineAdd, setOfflineAdd] = useState<string | null>(null);

    const [phase, setPhase] = useState<Phase>({ step: 'scanning' });
    const [added, setAdded] = useState<string | null>(null);
    const resultRef = useRef<HTMLDivElement>(null);

    // After a scan, bring the result into view (the camera shrinks to a strip).
    useEffect(() => {
        if (phase.step === 'scanning') {
            // Back to the camera: bring it into view again.
            window.scrollTo({ top: 0, behavior: 'smooth' });

            return;
        }

        const t = window.setTimeout(() => {
            resultRef.current?.scrollIntoView({
                behavior: 'smooth',
                block: 'start',
            });
        }, 50);

        return () => window.clearTimeout(t);
    }, [phase.step]);

    // "Scan many for labels": each scan adds one label for that item; print them all at the end.
    const [labelMode, setLabelMode] = useState(false);
    const [tray, setTray] = useState<
        { id: number; name: string; count: number }[]
    >([]);
    const [trayMsg, setTrayMsg] = useState<string | null>(null);
    const lastScan = useRef<{ code: string; at: number } | null>(null);

    const collect = useCallback(async (code: string) => {
        // The camera sees the same barcode many times a second: one per 1.5 s.
        const now = Date.now();

        if (
            lastScan.current?.code === code &&
            now - lastScan.current.at < 1500
        ) {
            return;
        }

        lastScan.current = { code, at: now };

        try {
            const r = await lookupCode(code, { local: true });

            if (!r.existing) {
                setTrayMsg(`Not in the inventory: ${code}`);

                return;
            }

            const item = r.existing;
            setTray((t) => {
                const has = t.find((x) => x.id === item.id);

                return has
                    ? t.map((x) =>
                          x.id === item.id ? { ...x, count: x.count + 1 } : x,
                      )
                    : [...t, { id: item.id, name: item.name, count: 1 }];
            });
            setTrayMsg(`+1 ${item.name}`);
            navigator.vibrate?.(30);
        } catch {
            setTrayMsg('Couldn’t look that up. Scan it again.');
        }
    }, []);

    const handleCode = useCallback(
        async (code: string) => {
            if (labelMode) {
                void collect(code);

                return;
            }

            setAdded(null);
            setPhase({ step: 'looking', code });

            try {
                const result = await lookupCode(code);
                setPhase({ step: 'result', result });
            } catch (e) {
                const offline =
                    !navigator.onLine ||
                    (e instanceof TypeError &&
                        /fetch|network/i.test(e.message));
                setPhase({
                    step: 'error',
                    code,
                    message: offline
                        ? 'No connection, so this can’t be looked up right now. You can still add it: it’s saved as a draft and sent when you’re back online.'
                        : e instanceof Error
                          ? e.message
                          : 'Lookup failed.',
                });
            }
        },
        [labelMode, collect],
    );

    const again = () => {
        setAdded(null);
        setPhase({ step: 'scanning' });
    };

    const addOne = (id: number, name: string) =>
        router.post(
            `/items/${id}/adjust`,
            { delta: 1 },
            {
                preserveScroll: true,
                preserveState: true,
                onSuccess: () => {
                    setAdded(name);
                    setPhase({ step: 'scanning' });
                },
            },
        );

    if (offlineAdd !== null && itemForm) {
        return (
            <>
                <div className="mx-auto w-full max-w-5xl px-4 pt-4">
                    <Button
                        variant="outline"
                        onClick={() => {
                            setOfflineAdd(null);
                            setPhase({ step: 'scanning' });
                        }}
                    >
                        <ArrowLeft /> Back to scanning
                    </Button>
                </div>
                <ItemForm
                    item={null}
                    categories={itemForm.categories}
                    locations={itemForm.locations}
                    statuses={itemForm.statuses}
                    prefill={{
                        barcode: offlineAdd,
                        source: null,
                        product: null,
                    }}
                    onDrafted={() => {
                        setOfflineAdd(null);
                        setPhase({ step: 'scanning' });
                    }}
                />
            </>
        );
    }

    return (
        <>
            <Head title="Scan" />
            <PageShell className="max-w-xl gap-4">
                <div>
                    <h1 className="text-2xl font-semibold tracking-tight">
                        Scan
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Scan a new product to add it, or an existing one to find
                        it.
                    </p>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                    <div className="min-w-0 text-sm">
                        <p className="font-medium">Scan many for labels</p>
                        <p className="text-xs text-muted-foreground">
                            Each scan adds a label. Print them all at the end.
                        </p>
                    </div>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={labelMode}
                        aria-label="Scan many for labels"
                        onClick={() => {
                            setLabelMode((m) => !m);
                            setPhase({ step: 'scanning' });
                            setTrayMsg(null);
                        }}
                        className={cn(
                            'relative h-6 w-11 shrink-0 rounded-full transition',
                            labelMode
                                ? 'bg-[#F07569]'
                                : 'bg-muted-foreground/30',
                        )}
                    >
                        <span
                            className={cn(
                                'absolute top-0.5 size-5 rounded-full bg-white shadow transition-all',
                                labelMode ? 'left-[1.375rem]' : 'left-0.5',
                            )}
                        />
                    </button>
                </div>

                {labelMode && (
                    <Panel>
                        <div className="space-y-2 p-3">
                            {trayMsg && (
                                <p
                                    className="text-sm font-medium"
                                    aria-live="polite"
                                >
                                    {trayMsg}
                                </p>
                            )}
                            {tray.length ? (
                                <ul className="divide-y rounded-md border text-sm">
                                    {tray.map((t) => (
                                        <li
                                            key={t.id}
                                            className="flex items-center gap-2 px-3 py-1.5"
                                        >
                                            <span className="min-w-0 flex-1 truncate">
                                                {t.name}
                                            </span>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="size-8"
                                                aria-label={`One less ${t.name}`}
                                                onClick={() =>
                                                    setTray((all) =>
                                                        all
                                                            .map((x) =>
                                                                x.id === t.id
                                                                    ? {
                                                                          ...x,
                                                                          count:
                                                                              x.count -
                                                                              1,
                                                                      }
                                                                    : x,
                                                            )
                                                            .filter(
                                                                (x) =>
                                                                    x.count > 0,
                                                            ),
                                                    )
                                                }
                                            >
                                                <Minus />
                                            </Button>
                                            <span className="w-8 text-center font-semibold tabular-nums">
                                                {t.count}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="text-sm text-muted-foreground">
                                    Scan the first one…
                                </p>
                            )}
                            <Button
                                className="h-11 w-full"
                                disabled={!tray.length}
                                onClick={() =>
                                    router.visit(
                                        `/items/labels?ids=${tray.map((t) => t.id).join(',')}&n=${tray.map((t) => t.count).join(',')}`,
                                    )
                                }
                            >
                                <Printer /> Print{' '}
                                {tray.reduce((s, t) => s + t.count, 0)} label
                                {tray.reduce((s, t) => s + t.count, 0) === 1
                                    ? ''
                                    : 's'}
                            </Button>
                        </div>
                    </Panel>
                )}

                {added && (
                    <div className="flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800 dark:bg-green-950 dark:text-green-200">
                        <CheckCircle2 className="size-4 shrink-0" />
                        Added 1 to “{added}”. Ready for the next scan.
                    </div>
                )}

                <Scanner
                    onCode={handleCode}
                    paused={!labelMode && phase.step !== 'scanning'}
                    continuous={labelMode}
                />

                <div ref={resultRef} className="scroll-mt-20 space-y-4">
                    {phase.step === 'looking' && (
                        <Panel>
                            <div className="flex items-center gap-3 p-4 text-sm">
                                <Loader2 className="size-5 animate-spin text-muted-foreground" />
                                <div className="min-w-0">
                                    <p className="font-medium">
                                        Looking it up…
                                    </p>
                                    <p className="truncate font-mono text-xs text-muted-foreground">
                                        {phase.code}
                                    </p>
                                </div>
                            </div>
                        </Panel>
                    )}

                    {phase.step === 'error' && (
                        <Panel>
                            <div className="space-y-3 p-4">
                                <p className="text-sm">{phase.message}</p>
                                <div className="grid grid-cols-2 gap-2">
                                    <Button
                                        variant="outline"
                                        className="h-11"
                                        onClick={again}
                                    >
                                        <RotateCcw /> Scan again
                                    </Button>
                                    {!navigator.onLine && itemForm ? (
                                        <Button
                                            className="h-11"
                                            onClick={() =>
                                                setOfflineAdd(phase.code)
                                            }
                                        >
                                            <Plus /> Add item
                                        </Button>
                                    ) : (
                                        <Button className="h-11" asChild>
                                            <Link
                                                href={`/items/create?barcode=${encodeURIComponent(phase.code)}`}
                                            >
                                                <Plus /> Add manually
                                            </Link>
                                        </Button>
                                    )}
                                </div>
                            </div>
                        </Panel>
                    )}

                    {phase.step === 'result' && (
                        <ResultCard
                            result={phase.result}
                            onAgain={again}
                            onAddOne={addOne}
                        />
                    )}
                </div>
            </PageShell>
        </>
    );
}

function ResultCard({
    result,
    onAgain,
    onAddOne,
}: {
    result: LookupResult;
    onAgain: () => void;
    onAddOne: (id: number, name: string) => void;
}) {
    const createHref = `/items/create?barcode=${encodeURIComponent(result.code)}`;

    // A kit label.
    if (result.kit) {
        const k = result.kit;

        return (
            <Panel>
                <div className="space-y-4 p-4">
                    <div>
                        <Pill color="blue">Kit</Pill>
                        <p className="mt-2 text-lg font-semibold">{k.name}</p>
                        <p className="text-sm text-muted-foreground">
                            {k.items} item{k.items === 1 ? '' : 's'}
                        </p>
                    </div>
                    <Button className="h-11 w-full" asChild>
                        <Link href={k.url}>Open kit to rent it out</Link>
                    </Button>
                    <Button
                        variant="ghost"
                        className="h-11 w-full"
                        onClick={onAgain}
                    >
                        <RotateCcw /> Scan something else
                    </Button>
                </div>
            </Panel>
        );
    }

    // Already in inventory.
    if (result.existing) {
        const e = result.existing;

        return (
            <Panel>
                <div className="space-y-4 p-4">
                    <div>
                        <Pill color="green">Already in your inventory</Pill>
                        <p className="mt-2 text-lg font-semibold">{e.name}</p>
                        <p className="text-sm text-muted-foreground">
                            {e.quantity} in stock ·{' '}
                            {e.type === 'sellable'
                                ? 'Sellable'
                                : e.type === 'rentable'
                                  ? 'Rentable'
                                  : 'Internal (your own gear)'}
                        </p>
                    </div>
                    {/* Sell / Rent out (by its type), or open it. */}
                    <ExistingItemActions item={e} />
                    <Button
                        variant="outline"
                        className="h-11 w-full"
                        onClick={() => onAddOne(e.id, e.name)}
                    >
                        <Plus /> Add 1 to stock
                    </Button>
                    <Button
                        variant="ghost"
                        className="h-11 w-full"
                        onClick={onAgain}
                    >
                        <RotateCcw /> Scan something else
                    </Button>
                </div>
            </Panel>
        );
    }

    const p = result.product;

    // Found online.
    if (result.found) {
        return (
            <Panel>
                <div className="space-y-4 p-4">
                    <div className="flex gap-4">
                        <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white">
                            {p.image_url ? (
                                <img
                                    src={p.image_url}
                                    alt=""
                                    className="size-full object-contain"
                                />
                            ) : (
                                <ImageIcon className="size-6 text-muted-foreground" />
                            )}
                        </div>
                        <div className="min-w-0 space-y-1">
                            <Pill color="blue">
                                Found online · {result.source}
                            </Pill>
                            <p className="text-lg leading-snug font-semibold">
                                {p.name}
                            </p>
                            {p.full_name && p.full_name !== p.name && (
                                <p className="line-clamp-2 text-xs text-muted-foreground">
                                    Full name: {p.full_name}
                                </p>
                            )}
                            <p className="text-sm text-muted-foreground">
                                {[p.brand, p.model_number]
                                    .filter(Boolean)
                                    .join(' · ') || '—'}
                            </p>
                            {p.category && (
                                <p className="text-xs text-muted-foreground">
                                    Category: {p.category}
                                </p>
                            )}
                        </div>
                    </div>
                    {p.image_urls.length > 1 && (
                        <div className="space-y-1">
                            <p className="text-xs text-muted-foreground">
                                {p.image_urls.length} photos found — pick which
                                to keep on the next screen
                            </p>
                            <div className="flex gap-2 overflow-x-auto">
                                {p.image_urls.map((src) => (
                                    <img
                                        key={src}
                                        src={src}
                                        alt=""
                                        className="size-14 shrink-0 rounded-md border bg-white object-contain"
                                    />
                                ))}
                            </div>
                        </div>
                    )}
                    {p.description && (
                        <p className="line-clamp-3 text-sm text-muted-foreground">
                            {p.description}
                        </p>
                    )}
                    <p className="font-mono text-xs text-muted-foreground">
                        {result.code}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                        <Button
                            variant="outline"
                            className="h-11"
                            onClick={onAgain}
                        >
                            <RotateCcw /> Scan again
                        </Button>
                        <Button className="h-11" asChild>
                            <Link href={createHref}>
                                <PackagePlus /> Review & add
                            </Link>
                        </Button>
                    </div>
                    {p.link && (
                        <a
                            href={p.link}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-muted-foreground underline"
                        >
                            View source page <ExternalLink className="size-3" />
                        </a>
                    )}
                </div>
            </Panel>
        );
    }

    // Nothing found.
    return (
        <Panel>
            <div className="space-y-4 p-4">
                <div className="flex items-start gap-3">
                    <SearchX className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                        <p className="font-medium">
                            {result.type === 'text'
                                ? 'Code read'
                                : 'No details found online'}
                        </p>
                        {!result.limits?.length && (
                            <p className="text-sm text-muted-foreground">
                                {result.message ??
                                    'You can still add it — the code will be saved so the next scan finds it.'}
                            </p>
                        )}
                        <p className="mt-1 font-mono text-xs break-all text-muted-foreground">
                            {result.code}
                        </p>
                    </div>
                </div>
                {!!result.limits?.length && (
                    <LookupLimitNotice limits={result.limits} />
                )}
                <div className="grid grid-cols-2 gap-2">
                    <Button
                        variant="outline"
                        className="h-11"
                        onClick={onAgain}
                    >
                        <RotateCcw /> Scan again
                    </Button>
                    <Button className="h-11" asChild>
                        <Link href={createHref}>
                            <Plus /> Add item
                        </Link>
                    </Button>
                </div>
            </div>
        </Panel>
    );
}

ScanPage.layout = {
    breadcrumbs: [{ title: 'Scan', href: '/scan' }],
};
