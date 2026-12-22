import { router } from '@inertiajs/react';
import { Camera, CheckCircle2, Loader2, Trash2, X } from 'lucide-react';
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
    };
}) {
    const photos = rental.photos ?? [];

    return (
        <div className="space-y-5">
            <Stage
                rentalId={rental.id}
                stage="out"
                title="Going out"
                note={rental.out_condition ?? null}
                photos={photos.filter((p) => p.stage === 'out')}
            />
            {rental.returned_at ? (
                <Stage
                    rentalId={rental.id}
                    stage="in"
                    title="Coming back"
                    note={rental.in_condition ?? null}
                    photos={photos.filter((p) => p.stage === 'in')}
                />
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
    };
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const [note, setNote] = useState('');
    const [files, setFiles] = useState<File[]>([]);
    const [busy, setBusy] = useState(false);
    const [wholeKit, setWholeKit] = useState(true);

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
