import { router } from '@inertiajs/react';
import {
    Camera,
    CheckCircle2,
    Loader2,
    PenLine,
    Trash2,
    X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Textarea } from '@/components/inventory/fields';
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
import { SignaturePad } from '@/components/inventory/signature-pad';
import type { SignaturePadHandle } from '@/components/inventory/signature-pad';
import { Input } from '@/components/ui/input';
import { shrinkImage } from '@/lib/shrink-image';
import { cn } from '@/lib/utils';

export type RentalPhoto = { id: number; stage: 'out' | 'in'; url: string };

/** Most photos for each of going out / coming back (same as the server). */
export const MAX_PHOTOS = 6;

/** Pick photos (camera or gallery), shrunk for upload, with previews and remove. */
function PhotoPicker({
    files,
    onChange,
    room,
}: {
    files: File[];
    onChange: (files: File[]) => void;
    room: number;
}) {
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);

    return (
        <div className="space-y-2">
            {files.length > 0 && (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {files.map((f, i) => (
                        <div key={i} className="relative">
                            <img
                                src={URL.createObjectURL(f)}
                                alt=""
                                className="aspect-square w-full rounded-md object-cover"
                            />
                            <button
                                type="button"
                                aria-label="Remove photo"
                                onClick={() =>
                                    onChange(files.filter((_, j) => j !== i))
                                }
                                className="absolute top-1 right-1 rounded-full bg-black/60 p-0.5 text-white"
                            >
                                <X className="size-3.5" />
                            </button>
                        </div>
                    ))}
                </div>
            )}
            {files.length < room && (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => input.current?.click()}
                >
                    {busy ? <Loader2 className="animate-spin" /> : <Camera />}
                    Add photos
                </Button>
            )}
            <input
                ref={input}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={async (e) => {
                    const picked = Array.from(e.target.files ?? []);
                    e.target.value = '';
                    setBusy(true);
                    const small = await Promise.all(
                        picked.map((f) => shrinkImage(f)),
                    );
                    setBusy(false);
                    onChange([...files, ...small].slice(0, room));
                }}
            />
        </div>
    );
}

function Stage({
    rentalId,
    stage,
    title,
    note,
    photos,
}: {
    rentalId: number;
    stage: 'out' | 'in';
    title: string;
    note: string | null;
    photos: RentalPhoto[];
}) {
    const [text, setText] = useState(note ?? '');
    const [files, setFiles] = useState<File[]>([]);
    const [busy, setBusy] = useState(false);
    const [big, setBig] = useState<string | null>(null);
    const changed = text !== (note ?? '') || files.length > 0;

    const save = () =>
        router.post(
            `/rentals/${rentalId}/condition`,
            { stage, note: text, photos: files },
            {
                forceFormData: true,
                preserveScroll: true,
                onStart: () => setBusy(true),
                onFinish: () => setBusy(false),
                onSuccess: () => setFiles([]),
            },
        );

    return (
        <div className="space-y-2">
            <p className="text-sm font-medium">{title}</p>
            {photos.length > 0 && (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {photos.map((p) => (
                        <div key={p.id} className="group relative">
                            <button
                                type="button"
                                onClick={() => setBig(p.url)}
                                className="block w-full"
                            >
                                <img
                                    src={p.url}
                                    alt={title}
                                    loading="lazy"
                                    className="aspect-square w-full rounded-md object-cover"
                                />
                            </button>
                            <button
                                type="button"
                                aria-label="Delete photo"
                                onClick={() =>
                                    confirm('Delete this photo?') &&
                                    router.delete(
                                        `/rentals/${rentalId}/photos/${p.id}`,
                                        { preserveScroll: true },
                                    )
                                }
                                className="absolute top-1 right-1 rounded-full bg-black/60 p-1 text-white"
                            >
                                <Trash2 className="size-3.5" />
                            </button>
                        </div>
                    ))}
                </div>
            )}
            <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Scratches, missing parts, anything to remember…"
                className="min-h-16"
                maxLength={2000}
            />
            <div className="flex flex-wrap items-start gap-2">
                <PhotoPicker
                    files={files}
                    onChange={setFiles}
                    room={MAX_PHOTOS - photos.length}
                />
                {changed && (
                    <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={save}
                        className="ml-auto"
                    >
                        {busy && <Loader2 className="animate-spin" />}
                        Save
                    </Button>
                )}
            </div>
            {big && (
                <Dialog open onOpenChange={() => setBig(null)}>
                    <DialogContent className="max-w-3xl p-2">
                        <DialogTitle className="sr-only">{title}</DialogTitle>
                        <img
                            src={big}
                            alt={title}
                            className="max-h-[80dvh] w-full rounded object-contain"
                        />
                    </DialogContent>
                </Dialog>
            )}
        </div>
    );
}

type Signed = {
    out_signed_by?: string | null;
    out_signed_at?: string | null;
    in_signed_by?: string | null;
    in_signed_at?: string | null;
};

/** The customer's signature for a stage: shown once signed, or "Customer signs" to get it. */
function SignatureBlock({
    rentalId,
    stage,
    signedBy,
    signedAt,
    customerName,
}: {
    rentalId: number;
    stage: 'out' | 'in';
    signedBy: string | null;
    signedAt: string | null;
    customerName: string;
}) {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState(customerName);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const pad = useRef<SignaturePadHandle>(null);

    return (
        <div className="rounded-lg border bg-muted/30 p-3">
            {signedBy && signedAt ? (
                <div className="flex flex-wrap items-center gap-3">
                    <img
                        src={`/rentals/${rentalId}/signature/${stage}?v=${encodeURIComponent(signedAt)}`}
                        alt={`Signature of ${signedBy}`}
                        className="h-16 w-full max-w-xs rounded border bg-white object-contain p-1"
                    />
                    <div className="min-w-[10rem] flex-1 text-xs text-muted-foreground">
                        <p className="font-medium text-foreground">
                            Signed by {signedBy}
                        </p>
                        {new Date(signedAt).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                        })}
                    </div>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setOpen(true)}
                    >
                        Sign again
                    </Button>
                </div>
            ) : (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setOpen(true)}
                >
                    <PenLine />{' '}
                    {stage === 'out'
                        ? 'Customer signs for it'
                        : 'Customer signs it’s back'}
                </Button>
            )}

            <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>
                            {stage === 'out'
                                ? 'Signing for the rental'
                                : 'Signing it’s back'}
                        </DialogTitle>
                        <DialogDescription>
                            {stage === 'out'
                                ? 'I received the equipment in the condition noted, and will return it by the due date.'
                                : 'I returned the equipment in the condition noted.'}
                        </DialogDescription>
                    </DialogHeader>
                    <Input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Name"
                        aria-label="Name of the person signing"
                        maxLength={120}
                    />
                    <SignaturePad ref={pad} />
                    {error && <p className="text-sm text-red-600">{error}</p>}
                    <DialogFooter>
                        <Button
                            variant="outline"
                            onClick={() => setOpen(false)}
                            disabled={busy}
                        >
                            Cancel
                        </Button>
                        <Button
                            disabled={busy}
                            onClick={() => {
                                const image = pad.current?.toDataUrl();

                                if (!name.trim()) {
                                    setError(
                                        'Type the name of the person signing.',
                                    );

                                    return;
                                }

                                if (!image) {
                                    setError('Sign in the box first.');

                                    return;
                                }

                                setError(null);
                                router.post(
                                    `/rentals/${rentalId}/sign`,
                                    { stage, name: name.trim(), image },
                                    {
                                        preserveScroll: true,
                                        onStart: () => setBusy(true),
                                        onFinish: () => setBusy(false),
                                        onSuccess: () => setOpen(false),
                                        onError: (e) =>
                                            setError(
                                                Object.values(e)[0] ??
                                                    'It didn’t save. Try again.',
                                            ),
                                    },
                                );
                            }}
                        >
                            {busy ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <PenLine />
                            )}
                            Save signature
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

/** On a rental's page: how it looked going out, and coming back once it's returned. */
export function RentalCondition({
    rental,
}: {
    rental: {
        id: number;
        returned_at: string | null;
        out_condition?: string | null;
        in_condition?: string | null;
        photos?: RentalPhoto[];
        customer_name?: string | null;
        customer?: { name: string } | null;
    } & Signed;
}) {
    const photos = rental.photos ?? [];
    const customerName = rental.customer?.name ?? rental.customer_name ?? '';

    return (
        <div className="space-y-5">
            <Stage
                rentalId={rental.id}
                stage="out"
                title="Going out"
                note={rental.out_condition ?? null}
                photos={photos.filter((p) => p.stage === 'out')}
            />
            <SignatureBlock
                rentalId={rental.id}
                stage="out"
                signedBy={rental.out_signed_by ?? null}
                signedAt={rental.out_signed_at ?? null}
                customerName={customerName}
            />
            {rental.returned_at ? (
                <>
                    <Stage
                        rentalId={rental.id}
                        stage="in"
                        title="Coming back"
                        note={rental.in_condition ?? null}
                        photos={photos.filter((p) => p.stage === 'in')}
                    />
                    <SignatureBlock
                        rentalId={rental.id}
                        stage="in"
                        signedBy={rental.in_signed_by ?? null}
                        signedAt={rental.in_signed_at ?? null}
                        customerName={customerName}
                    />
                </>
            ) : (
                <p className="text-sm text-muted-foreground">
                    When it comes back, Mark returned asks how it looks.
                </p>
            )}
        </div>
    );
}

/** "Mark returned" with an optional note and photos of how it came back. */
export function ReturnDialog({
    rental,
    open,
    onOpenChange,
}: {
    rental: {
        id: number;
        item?: { name: string } | null;
        kit?: { name: string } | null;
        batch?: string | null;
        customer_name?: string | null;
        customer?: { name: string } | null;
    };
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const [note, setNote] = useState('');
    const [files, setFiles] = useState<File[]>([]);
    const [busy, setBusy] = useState(false);
    const [wholeKit, setWholeKit] = useState(true);
    const [signing, setSigning] = useState(false);
    const [signer, setSigner] = useState(
        rental.customer?.name ?? rental.customer_name ?? '',
    );
    const pad = useRef<SignaturePadHandle>(null);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>
                        {rental.item?.name ?? 'Rental'} is back
                    </DialogTitle>
                    <DialogDescription>
                        How did it come back? Both are optional.
                    </DialogDescription>
                </DialogHeader>
                <Textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="All good / scratched lid / charger missing…"
                    className="min-h-20"
                    maxLength={2000}
                />
                <PhotoPicker
                    files={files}
                    onChange={setFiles}
                    room={MAX_PHOTOS}
                />
                {signing ? (
                    <div className="space-y-2">
                        <Input
                            value={signer}
                            onChange={(e) => setSigner(e.target.value)}
                            placeholder="Name of the person returning it"
                            aria-label="Name of the person signing"
                            maxLength={120}
                        />
                        <SignaturePad ref={pad} />
                    </div>
                ) : (
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="self-start"
                        onClick={() => setSigning(true)}
                    >
                        <PenLine /> Customer signs it’s back
                    </Button>
                )}
                {rental.batch && (
                    <label className="flex cursor-pointer items-center gap-2 text-sm">
                        <Checkbox
                            checked={wholeKit}
                            onCheckedChange={(v) => setWholeKit(v === true)}
                        />
                        Return the whole kit
                        {rental.kit ? ` “${rental.kit.name}”` : ''}
                    </label>
                )}
                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => onOpenChange(false)}
                    >
                        Cancel
                    </Button>
                    <Button
                        disabled={busy}
                        className={cn(busy && 'opacity-80')}
                        onClick={() =>
                            router.post(
                                `/rentals/${rental.id}/return`,
                                {
                                    in_condition: note || null,
                                    photos: files,
                                    whole_kit: !!rental.batch && wholeKit,
                                    ...(() => {
                                        const image = signing
                                            ? pad.current?.toDataUrl()
                                            : null;

                                        return image && signer.trim()
                                            ? {
                                                  signature: image,
                                                  signed_by: signer.trim(),
                                              }
                                            : {};
                                    })(),
                                },
                                {
                                    forceFormData: files.length > 0,
                                    preserveScroll: true,
                                    onStart: () => setBusy(true),
                                    onFinish: () => setBusy(false),
                                    onSuccess: () => {
                                        onOpenChange(false);
                                        setNote('');
                                        setFiles([]);
                                    },
                                },
                            )
                        }
                    >
                        {busy ? (
                            <Loader2 className="animate-spin" />
                        ) : (
                            <CheckCircle2 />
                        )}
                        Mark returned
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
