import { Link, usePage } from '@inertiajs/react';
import { CloudOff, Inbox, Loader2, Send, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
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
    draftsSupported,
    listDrafts,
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
            const sent = await sendDrafts(userId);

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
            {!online && (
                <div className="fixed inset-x-0 top-2 z-50 mx-auto flex w-fit max-w-[92vw] items-center gap-2 rounded-full bg-zinc-900 px-3 py-1.5 text-xs text-white shadow-lg print:hidden">
                    <CloudOff className="size-3.5 shrink-0" />
                    Offline. Sales, rentals and new items are saved as drafts.
                </div>
            )}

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
