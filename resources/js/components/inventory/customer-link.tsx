import { router } from '@inertiajs/react';
import { Copy, Link2, Link2Off, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';

/** Customer page: their private link (what they have out, due dates, what's owed). */
export function CustomerLink({
    customerId,
    link,
    seenAt,
}: {
    customerId: number;
    link: string | null;
    seenAt: string | null;
}) {
    const [confirm, setConfirm] = useState<'new' | 'off' | null>(null);

    return (
        <Panel title="Customer link">
            <div className="space-y-3 p-4 text-sm">
                <p className="text-muted-foreground">
                    A private page for this customer: what they have out, when
                    it’s due, and what’s owed. No sign-in, read-only. Turn it
                    off any time.
                </p>
                {link ? (
                    <>
                        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2">
                            <Link2 className="size-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate font-mono text-xs">
                                {link}
                            </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button
                                size="sm"
                                onClick={() =>
                                    void navigator.clipboard
                                        ?.writeText(link)
                                        .then(() =>
                                            toast.success(
                                                'Link copied. Send it to the customer.',
                                            ),
                                        )
                                }
                            >
                                <Copy /> Copy link
                            </Button>
                            <Button size="sm" variant="outline" asChild>
                                <a
                                    href={link}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    See what they see
                                </a>
                            </Button>
                            <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setConfirm('new')}
                            >
                                <RefreshCw /> New link
                            </Button>
                            <Button
                                size="sm"
                                variant="ghost"
                                className="text-red-600"
                                onClick={() => setConfirm('off')}
                            >
                                <Link2Off /> Turn off
                            </Button>
                        </div>
                        <p className="text-xs text-muted-foreground">
                            {seenAt
                                ? `They last opened it ${new Date(seenAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`
                                : 'Not opened yet.'}
                        </p>
                    </>
                ) : (
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                            router.post(
                                `/customers/${customerId}/portal`,
                                {},
                                { preserveScroll: true },
                            )
                        }
                    >
                        <Link2 /> Make a customer link
                    </Button>
                )}
            </div>
            <Dialog
                open={confirm !== null}
                onOpenChange={(o) => !o && setConfirm(null)}
            >
                <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                        <DialogTitle>
                            {confirm === 'new'
                                ? 'Make a new link?'
                                : 'Turn the link off?'}
                        </DialogTitle>
                        <DialogDescription>
                            {confirm === 'new'
                                ? 'The current link stops working. Send them the new one.'
                                : 'The link stops working right away. You can make a new one later.'}
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button
                            variant="outline"
                            onClick={() => setConfirm(null)}
                        >
                            Cancel
                        </Button>
                        <Button
                            variant={
                                confirm === 'off' ? 'destructive' : 'default'
                            }
                            onClick={() => {
                                const opts = {
                                    preserveScroll: true,
                                    onSuccess: () => setConfirm(null),
                                };

                                if (confirm === 'off') {
                                    router.delete(
                                        `/customers/${customerId}/portal`,
                                        opts,
                                    );
                                } else {
                                    router.post(
                                        `/customers/${customerId}/portal`,
                                        {},
                                        opts,
                                    );
                                }
                            }}
                        >
                            {confirm === 'new' ? 'Make new link' : 'Turn off'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Panel>
    );
}
