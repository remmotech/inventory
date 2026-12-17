import {
    Camera,
    Check,
    ImagePlus,
    Images,
    Loader2,
    Plus,
    Star,
    X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export const MAX_PHOTOS = 5;

/**
 * One photo in the form:
 *  - e: already saved (id)
 *  - n: new file picked on this device
 *  - o: one of the online photos the lookup found (index into its list)
 */
export type PhotoEntry =
    | { key: string; kind: 'e'; id: number; url: string }
    | { key: string; kind: 'n'; file: File; url: string }
    | { key: string; kind: 'o'; index: number; url: string };

let seq = 0;
const nextKey = () => `p${++seq}`;

export const existingPhoto = (p: { id: number; url: string }): PhotoEntry => ({
    key: nextKey(),
    kind: 'e',
    id: p.id,
    url: p.url,
});
export const onlinePhoto = (url: string, index: number): PhotoEntry => ({
    key: nextKey(),
    kind: 'o',
    index,
    url,
});

/** What the server needs: the new files, and the order of everything (first = cover). */
export function photoPayload(entries: PhotoEntry[]): {
    photos_submitted: 1;
    photos: File[];
    photo_order: string[];
} {
    const photos: File[] = [];
    const photo_order = entries.slice(0, MAX_PHOTOS).map((p) => {
        if (p.kind === 'e') {
            return `e:${p.id}`;
        }

        if (p.kind === 'o') {
            return `o:${p.index}`;
        }

        photos.push(p.file);

        return `n:${photos.length - 1}`;
    });

    return { photos_submitted: 1, photos, photo_order };
}

/**
 * Phone photos are often 3–8 MB. Shrink to max 1600 px JPEG (~300 KB) before
 * uploading: faster on mobile data and well under the server's upload limit.
 */
async function shrink(file: File): Promise<File> {
    try {
        const bitmap = await createImageBitmap(file, {
            imageOrientation: 'from-image',
        });
        const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        canvas
            .getContext('2d')
            ?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close?.();

        const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, 'image/jpeg', 0.85),
        );

        if (!blob) {
            return file;
        }

        const name = file.name.replace(/\.[^.]+$/, '') || 'photo';

        return new File([blob], `${name}.jpg`, { type: 'image/jpeg' });
    } catch {
        return file;
    }
}

export function PhotoManager({
    value,
    onChange,
    suggestions = [],
    error,
}: {
    value: PhotoEntry[];
    onChange: (next: PhotoEntry[]) => void;
    /** Online photo links from the lookup, in the lookup's order. */
    suggestions?: string[];
    error?: string;
}) {
    const cameraRef = useRef<HTMLInputElement>(null);
    const galleryRef = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const room = MAX_PHOTOS - value.length;

    const addFiles = async (files: FileList | null) => {
        if (!files?.length || room <= 0) {
            return;
        }

        setBusy(true);
        const picked = Array.from(files).slice(0, room);
        const shrunk = await Promise.all(picked.map(shrink));
        onChange([
            ...value,
            ...shrunk.map((file): PhotoEntry => ({
                key: nextKey(),
                kind: 'n',
                file,
                url: URL.createObjectURL(file),
            })),
        ]);
        setBusy(false);

        [cameraRef, galleryRef].forEach(
            (r) => r.current && (r.current.value = ''),
        );
    };

    const remove = (key: string) =>
        onChange(value.filter((p) => p.key !== key));

    const makeCover = (key: string) => {
        const p = value.find((x) => x.key === key);

        if (p) {
            onChange([p, ...value.filter((x) => x.key !== key)]);
        }
    };

    const isAdded = (index: number) =>
        value.some((p) => p.kind === 'o' && p.index === index);

    const toggleOnline = (url: string, index: number) => {
        if (isAdded(index)) {
            onChange(
                value.filter((p) => !(p.kind === 'o' && p.index === index)),
            );
        } else if (room > 0) {
            onChange([...value, onlinePhoto(url, index)]);
        }
    };

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {value.map((p, i) => (
                    <div
                        key={p.key}
                        className="group relative aspect-square overflow-hidden rounded-lg border bg-white"
                    >
                        <img
                            src={p.url}
                            alt=""
                            className="size-full object-contain"
                        />
                        {i === 0 ? (
                            <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                Cover
                            </span>
                        ) : (
                            <button
                                type="button"
                                onClick={() => makeCover(p.key)}
                                className="absolute bottom-1 left-1 flex items-center gap-0.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white"
                                aria-label="Make this the cover photo"
                            >
                                <Star className="size-3" /> Cover
                            </button>
                        )}
                        {p.kind === 'o' && (
                            <span className="absolute top-1 left-1 rounded bg-blue-600/90 px-1.5 py-0.5 text-[10px] font-medium text-white">
                                Online
                            </span>
                        )}
                        <button
                            type="button"
                            onClick={() => remove(p.key)}
                            className="absolute top-1 right-1 flex size-7 items-center justify-center rounded-full bg-black/60 text-white"
                            aria-label="Remove photo"
                        >
                            <X className="size-4" />
                        </button>
                    </div>
                ))}

                {room > 0 && (
                    <div className="flex aspect-square flex-col items-stretch justify-center gap-1.5 rounded-lg border-2 border-dashed p-1.5">
                        {busy ? (
                            <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />
                        ) : (
                            <>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    className="h-8 px-2 text-xs"
                                    onClick={() => cameraRef.current?.click()}
                                >
                                    <Camera /> Camera
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    className="h-8 px-2 text-xs"
                                    onClick={() => galleryRef.current?.click()}
                                >
                                    <ImagePlus /> Gallery
                                </Button>
                            </>
                        )}
                    </div>
                )}
            </div>

            <p className="text-xs text-muted-foreground">
                {value.length} of {MAX_PHOTOS} photos. The first one is the
                cover shown in lists.
            </p>

            <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => void addFiles(e.target.files)}
            />
            <input
                ref={galleryRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => void addFiles(e.target.files)}
            />

            {suggestions.length > 0 && (
                <div className="space-y-2">
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                        <Images className="size-4" /> Photos found online
                        <span className="font-normal text-muted-foreground">
                            — tap to add or remove
                        </span>
                    </p>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                        {suggestions.map((url, index) => {
                            const added = isAdded(index);

                            return (
                                <button
                                    key={url}
                                    type="button"
                                    onClick={() => toggleOnline(url, index)}
                                    disabled={!added && room <= 0}
                                    aria-pressed={added}
                                    className={cn(
                                        'relative size-20 shrink-0 overflow-hidden rounded-lg border-2 bg-white transition disabled:opacity-40',
                                        added
                                            ? 'border-primary'
                                            : 'border-transparent ring-1 ring-border',
                                    )}
                                >
                                    <img
                                        src={url}
                                        alt=""
                                        className="size-full object-contain"
                                    />
                                    <span
                                        className={cn(
                                            'absolute top-1 right-1 flex size-5 items-center justify-center rounded-full text-white',
                                            added
                                                ? 'bg-primary'
                                                : 'bg-black/50',
                                        )}
                                    >
                                        {added ? (
                                            <Check className="size-3" />
                                        ) : (
                                            <Plus className="size-3" />
                                        )}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
    );
}
