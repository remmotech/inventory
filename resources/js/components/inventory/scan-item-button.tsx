import { Link, router } from '@inertiajs/react';
import { Loader2, PackagePlus, ScanLine } from 'lucide-react';
import { useState } from 'react';
import { lookupCode, Scanner } from '@/components/inventory/scanner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';

type Purpose = 'sale' | 'rental';

type Choice = {
    id: number;
    name: string;
    /** How many can go out right now (stock for a sale, free units for a rental). */
    available: number;
};

const WORDS = {
    sale: { type: 'Sellable', verb: 'sell', doing: 'selling' },
    rental: { type: 'Rentable', verb: 'rent out', doing: 'renting out' },
} as const;

/**
 * "Scan" on the Sell and Rent pages: scanning picks the item that's going out.
 * Only our own inventory is checked. If the code isn't there, ask whether to bring the item
 * into inventory; only then look it up online and open "Add item", which comes back here.
 */
export function ScanItemButton({
    purpose,
    choices,
    onPick,
    onMessage,
}: {
    purpose: Purpose;
    choices: Choice[];
    onPick: (id: number) => void;
    onMessage: (message: React.ReactNode | null) => void;
}) {
    const [scanning, setScanning] = useState(false);
    const [busy, setBusy] = useState(false);
    const [missing, setMissing] = useState<string | null>(null);
    const [adding, setAdding] = useState(false);
    const words = WORDS[purpose];

    const onCode = async (code: string) => {
        setScanning(false);
        setBusy(true);
        onMessage(null);

        try {
            const r = await lookupCode(code, { local: true });
            const found = r.existing;

            // A kit label: rent the whole kit from its page.
            if (r.kit) {
                router.visit(r.kit.url);

                return;
            }

            if (!found) {
                setMissing(r.code || code);

                return;
            }

            if (found.archived) {
                onMessage(
                    <>
                        “{found.name}” is archived.{' '}
                        <Link
                            href={`/items/${found.id}`}
                            className="font-medium text-primary underline underline-offset-4"
                        >
                            Open it
                        </Link>{' '}
                        and tap Restore to {words.verb} it.
                    </>,
                );

                return;
            }

            const choice = choices.find((c) => c.id === found.id);

            if (!choice) {
                onMessage(
                    <>
                        “{found.name}” is in inventory but isn’t marked{' '}
                        {words.type}.{' '}
                        <Link
                            href={`/items/${found.id}/edit`}
                            className="font-medium text-primary underline underline-offset-4"
                        >
                            Change its type
                        </Link>{' '}
                        to {words.verb} it.
                    </>,
                );

                return;
            }

            if (choice.available <= 0) {
                onMessage(
                    purpose === 'sale'
                        ? `“${found.name}” is out of stock.`
                        : `All of “${found.name}” are already rented out.`,
                );

                return;
            }

            onPick(found.id);
            onMessage(`Scanned: ${found.name}`);
        } catch (e) {
            onMessage(e instanceof Error ? e.message : 'Lookup failed.');
        } finally {
            setBusy(false);
        }
    };

    const bringIn = async () => {
        if (!missing) {
            return;
        }

        setAdding(true);

        try {
            // Look it up online now, so "Add item" opens with the product details filled in.
            await lookupCode(missing);
        } catch {
            // No details found or offline: "Add item" still opens with the barcode.
        }

        router.visit(
            `/items/create?barcode=${encodeURIComponent(missing)}&for=${purpose}`,
        );
    };

    return (
        <>
            <Button
                type="button"
                className="h-11 shrink-0"
                onClick={() => setScanning(true)}
                disabled={busy}
            >
                {busy ? <Loader2 className="animate-spin" /> : <ScanLine />}
                Scan
            </Button>

            <Dialog open={scanning} onOpenChange={setScanning}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>
                            Scan what you’re {words.doing}
                        </DialogTitle>
                        <DialogDescription>
                            Its barcode or the QR label you printed.
                        </DialogDescription>
                    </DialogHeader>
                    {scanning && <Scanner onCode={onCode} />}
                </DialogContent>
            </Dialog>

            <Dialog
                open={missing !== null}
                onOpenChange={(open) => !open && !adding && setMissing(null)}
            >
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>Not in inventory</DialogTitle>
                        <DialogDescription>
                            This item hasn’t been found in your inventory
                            {missing && missing.length <= 40 ? (
                                <>
                                    {' '}
                                    (
                                    <span className="font-mono">{missing}</span>
                                    )
                                </>
                            ) : null}
                            . Do you want to bring it into inventory? It’s
                            looked up online and the details are filled in for
                            you; after saving you come straight back to{' '}
                            {words.doing} it.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="gap-2 sm:gap-0">
                        <Button
                            type="button"
                            variant="outline"
                            disabled={adding}
                            onClick={() => {
                                setMissing(null);
                                onMessage('Not in inventory — nothing picked.');
                            }}
                        >
                            No
                        </Button>
                        <Button
                            type="button"
                            onClick={bringIn}
                            disabled={adding}
                        >
                            {adding ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <PackagePlus />
                            )}
                            {adding ? 'Looking it up…' : 'Yes, add it'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
