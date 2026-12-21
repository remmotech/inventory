import { Link, usePage } from '@inertiajs/react';
import {
    CloudOff,
    GitMerge,
    Inbox,
    Loader2,
    PackagePlus,
    Send,
    Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DRAFTS_CHANGED,
    deleteDraft,
    draftText,
    draftsSupported,
    itemWithBarcode,
    listDrafts,
    resolveDraft,
    sendDrafts,
} from '@/lib/drafts';
import type { Draft } from '@/lib/drafts';
import { lastSeen } from '@/lib/when';

const EDIT_URL: Record<Draft['kind'], string> = {
    sale: '/sales/create',
    rental: '/rentals/create',
    item: '/items/create',
};

const STATUS: Record<Draft['status'], string> = {
    waiting: 'Waiting for a connection',
    sending: 'Sending…',
    needs_fix: 'Needs a fix',
    signed_out: 'Waiting for you to sign in',
};

/**
 * "You're offline" note, and the drafts saved while offline: they send by themselves when
 * the connection is back (on reconnect, on return to the app, and every minute).
 */
export function DraftsTray() {
    const userId = (usePage().props as { auth?: { user?: { id: number } } })
        .auth?.user?.id;
    const [drafts, setDrafts] = useState<Draft[]>([]);
    const [online, setOnline] = useState(
        typeof navigator === 'undefined' ? true : navigator.onLine,
    );
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);

    const reload = useCallback(async () => {
        if (userId && draftsSupported()) {
            setDrafts(await listDrafts(userId).catch(() => []));
        }
    }, [userId]);

    const send = useCallback(async () => {
        if (!userId) {
            return;
        }

        setBusy(true);

        try {
            const { sent, refused } = await sendDrafts(userId);

            // Refused, e.g. sold out while this waited: say so loudly, it needs a decision.
            refused.forEach((r) =>
                toast.error(`Draft not saved: ${r.title}`, {
                    description: r.reason,
                    duration: 15_000,
                    action: { label: 'View', onClick: () => setOpen(true) },
                }),
            );

            if (sent.length === 1) {
                toast.success(`Draft sent: ${sent[0]}`);
            } else if (sent.length > 1) {
                toast.success(`${sent.length} drafts sent.`);
            }
        } finally {
            setBusy(false);
            void reload();
        }
    }, [userId, reload]);

    useEffect(() => {
        if (!userId || !draftsSupported()) {
            return;
        }

        void reload().then(() => void send());

        const onOnline = () => {
            setOnline(true);
            void send();
        };
        const onOffline = () => setOnline(false);
        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                void send();
            }
        };
        const onChanged = () => void reload();

        window.addEventListener('online', onOnline);
        window.addEventListener('offline', onOffline);
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener(DRAFTS_CHANGED, onChanged);
        const timer = window.setInterval(() => void send(), 60_000);

        return () => {
            window.removeEventListener('online', onOnline);
            window.removeEventListener('offline', onOffline);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener(DRAFTS_CHANGED, onChanged);
            window.clearInterval(timer);
        };
    }, [userId, reload, send]);

    const needsFix = drafts.filter((d) => d.status === 'needs_fix').length;

    return (
        <>
            {!online && <OfflineNote />}

            {drafts.length > 0 && (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className={`fixed bottom-36 left-3 z-30 flex items-center gap-2 rounded-full border px-3 py-2 text-sm shadow-lg lg:right-4 lg:bottom-4 lg:left-auto print:hidden ${needsFix ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200' : 'bg-background'}`}
                >
                    {busy ? (
                        <Loader2 className="size-4 animate-spin" />
                    ) : (
                        <Inbox className="size-4" />
                    )}
                    {drafts.length} {drafts.length === 1 ? 'draft' : 'drafts'}
                    {needsFix > 0 ? ' · needs a fix' : ' waiting'}
                </button>
            )}

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Drafts</DialogTitle>
                        <DialogDescription>
                            Saved on this device while there was no connection.
                            They send by themselves once you’re back online.
                        </DialogDescription>
                    </DialogHeader>

                    <ul className="max-h-[60vh] divide-y overflow-y-auto rounded-md border">
                        {drafts.map((d) => (
                            <li key={d.id} className="space-y-1.5 p-3 text-sm">
                                <div className="flex items-start gap-2">
                                    <div className="min-w-0 flex-1">
                                        <p className="font-medium break-words">
                                            {d.title}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            Saved {lastSeen(d.createdAt)} ·{' '}
                                            {STATUS[d.status]}
                                        </p>
                                    </div>
                                    <Button
                                        size="icon"
                                        variant="ghost"
                                        aria-label="Delete draft"
                                        onClick={() => {
                                            if (
                                                confirm(
                                                    `Delete the draft “${d.title}”? It won’t be sent.`,
                                                )
                                            ) {
                                                void deleteDraft(d.id);
                                            }
                                        }}
                                    >
                                        <Trash2 />
                                    </Button>
                                </div>
                                {d.message && (
                                    <p className="text-xs text-muted-foreground">
                                        {d.message}
                                    </p>
                                )}
                                {d.errors &&
                                    Object.keys(d.errors).length > 0 && (
                                        <ul className="list-disc pl-5 text-xs text-red-600 dark:text-red-400">
                                            {Object.entries(d.errors).map(
                                                ([k, v]) => (
                                                    <li key={k}>{v}</li>
                                                ),
                                            )}
                                        </ul>
                                    )}
                                {d.status === 'needs_fix' &&
                                    d.kind === 'item' &&
                                    d.errors?.barcode && (
                                        <BarcodeConflict
                                            draft={d}
                                            online={online}
                                        />
                                    )}
                                {d.status === 'needs_fix' && (
                                    <Link
                                        href={`${EDIT_URL[d.kind]}?draft=${d.id}`}
                                        onClick={() => setOpen(false)}
                                    >
                                        <Button size="sm" variant="outline">
                                            Open and fix
                                        </Button>
                                    </Link>
                                )}
                            </li>
                        ))}
                    </ul>

                    <Button
                        disabled={busy || !online}
                        onClick={() => void send()}
                    >
                        {busy ? <Loader2 className="animate-spin" /> : <Send />}
                        {online ? 'Send now' : 'Offline: sends when back'}
                    </Button>
                </DialogContent>
            </Dialog>
        </>
    );
}

/**
 * A new item refused because another item already has its barcode. Decide here: it's the
 * same thing (add the stock to that item), or a different thing (save it without the
 * barcode). Either way the draft is done.
 */
function BarcodeConflict({ draft, online }: { draft: Draft; online: boolean }) {
    const code = draftText(draft.payload.barcode);
    const qty = Math.max(1, Number(draft.payload.quantity) || 1);
    const [existing, setExisting] = useState<{
        id: number;
        name: string;
        quantity: number;
    } | null>(null);
    const [busy, setBusy] = useState<'merge' | 'separate' | null>(null);
    const [problem, setProblem] = useState<string | null>(null);

    useEffect(() => {
        if (online && code) {
            void itemWithBarcode(code).then(setExisting);
        }
    }, [online, code]);

    const run = async (
        kind: 'merge' | 'separate',
        url: string,
        payload: Record<string, unknown>,
        done: string,
    ) => {
        setBusy(kind);
        setProblem(null);
        const why = await resolveDraft(draft, url, payload);
        setBusy(null);

        if (why) {
            setProblem(why);
        } else {
            toast.success(done);
        }
    };

    return (
        <div className="space-y-2 rounded-md bg-muted/60 p-2 text-xs">
            <p>
                {existing ? (
                    <>
                        <Link
                            href={`/items/${existing.id}`}
                            className="font-medium underline-offset-2 hover:underline"
                        >
                            {existing.name}
                        </Link>{' '}
                        already has barcode {code} ({existing.quantity} in
                        stock). Is it the same thing?
                    </>
                ) : (
                    `Another item already has barcode ${code}.`
                )}
            </p>
            <div className="flex flex-wrap gap-2">
                {existing && (
                    <Button
                        size="sm"
                        disabled={!online || busy !== null}
                        onClick={() =>
                            void run(
                                'merge',
                                `/items/${existing.id}/add-stock`,
                                { quantity: qty, barcode: code },
                                `Added ${qty} to ${existing.name}. Draft done.`,
                            )
                        }
                    >
                        {busy === 'merge' ? (
                            <Loader2 className="animate-spin" />
                        ) : (
                            <GitMerge />
                        )}
                        Same thing: add {qty} to it
                    </Button>
                )}
                <Button
                    size="sm"
                    variant="outline"
                    disabled={!online || busy !== null}
                    onClick={() =>
                        void run(
                            'separate',
                            draft.url,
                            { ...draft.payload, barcode: '' },
                            `Saved “${draftText(draft.payload.name)}” as its own item, without the barcode. Draft done.`,
                        )
                    }
                >
                    {busy === 'separate' ? (
                        <Loader2 className="animate-spin" />
                    ) : (
                        <PackagePlus />
                    )}
                    Different item: save without barcode
                </Button>
            </div>
            {problem && (
                <p className="text-red-600 dark:text-red-400">{problem}</p>
            )}
        </div>
    );
}

/**
 * "You're offline" note. Swipe it to the right (or tap ×) and it tucks into a small cloud
 * tab on the right edge, below the top bar, so the menu button and header stay usable.
 * Tap the tab and it slides back in.
 */
function OfflineNote() {
    const [tucked, setTucked] = useState(false);
    const [dragX, setDragX] = useState(0);
    const [leaving, setLeaving] = useState(false);
    const start = useRef<number | null>(null);

    const tuck = () => {
        setLeaving(true);
        // Let it slide off, then show the tab.
        window.setTimeout(() => {
            setTucked(true);
            setLeaving(false);
            setDragX(0);
        }, 220);
    };

    if (tucked) {
        return (
            <button
                type="button"
                aria-label="You’re offline: show details"
                onClick={() => setTucked(false)}
                className="offline-tab-in fixed top-20 right-0 z-50 flex items-center rounded-l-full bg-zinc-900 py-2 pr-2 pl-3 text-white shadow-lg print:hidden"
            >
                <CloudOff className="size-4" />
            </button>
        );
    }

    return (
        <div
            role="status"
            onTouchStart={(e) => {
                start.current = e.touches[0].clientX;
            }}
            onTouchMove={(e) => {
                if (start.current !== null) {
                    setDragX(Math.max(0, e.touches[0].clientX - start.current));
                }
            }}
            onTouchEnd={() => {
                start.current = null;

                if (dragX > 60) {
                    tuck();
                } else {
                    setDragX(0);
                }
            }}
            style={{
                transform: `translateX(${leaving ? '110vw' : `${dragX}px`})`,
                opacity: leaving ? 0 : Math.max(0.3, 1 - dragX / 250),
                transition:
                    start.current === null
                        ? 'transform 220ms ease-out, opacity 220ms ease-out'
                        : 'none',
            }}
            className="offline-note-in fixed top-20 right-2 z-50 flex max-w-[calc(100vw-1rem)] touch-pan-y items-center gap-2 rounded-full bg-zinc-900 py-1.5 pr-1.5 pl-3 text-xs text-white shadow-lg select-none print:hidden"
        >
            <CloudOff className="size-3.5 shrink-0" />
            <span>
                Offline. Sales, rentals and new items are saved as drafts.
            </span>
            <button
                type="button"
                aria-label="Hide"
                onClick={tuck}
                className="flex size-6 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
            >
                ×
            </button>
        </div>
    );
}
