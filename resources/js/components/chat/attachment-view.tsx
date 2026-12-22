import {
    AlertTriangle,
    Download,
    FileText,
    Loader2,
    Pause,
    Play,
    X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
    isRisky,
    openAttachment,
    safeName,
    saveBlob,
    sizeLabel,
    SAFE_IMAGES,
    SAFE_VIDEOS,
} from '@/lib/attachments';
import type { AttachmentPayload } from '@/lib/attachments';
import { cn } from '@/lib/utils';

type Props = {
    payload: AttachmentPayload;
    conversationId: number;
    messageId: number;
    /** Sent from this device (still on its way): play/show it from here. */
    localKey?: string | null;
    mine: boolean;
};

function clock(s: number) {
    const t = Math.max(0, Math.round(s));

    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

const SPEEDS = [1, 1.5, 2];

/** A voice note: play/pause, bars that fill as it plays (tap to jump), speed. */
function VoicePlayer({
    payload,
    conversationId,
    messageId,
    localKey,
    mine,
}: Props) {
    const audio = useRef<HTMLAudioElement | null>(null);
    const [state, setState] = useState<
        'idle' | 'loading' | 'playing' | 'paused'
    >('idle');
    const [at, setAt] = useState(0);
    const [speed, setSpeed] = useState(1);
    const total = payload.seconds ?? 0;
    const peaks = payload.peaks?.length
        ? payload.peaks
        : Array.from({ length: 48 }, () => 0.3);

    useEffect(
        () => () => {
            audio.current?.pause();

            if (audio.current?.src) {
                URL.revokeObjectURL(audio.current.src);
            }
        },
        [],
    );

    const ensure = async (): Promise<HTMLAudioElement | null> => {
        if (audio.current) {
            return audio.current;
        }

        setState('loading');

        try {
            const blob = await openAttachment(
                conversationId,
                messageId,
                payload,
                localKey,
            );
            const a = new Audio(URL.createObjectURL(blob));
            a.playbackRate = speed;
            a.ontimeupdate = () => setAt(a.currentTime);
            a.onended = () => {
                setState('paused');
                setAt(0);
            };
            audio.current = a;

            return a;
        } catch (e) {
            setState('idle');
            toast.error(e instanceof Error ? e.message : 'Couldn’t play it.');

            return null;
        }
    };

    const toggle = async () => {
        const a = await ensure();

        if (!a) {
            return;
        }

        if (a.paused) {
            // One voice note at a time.
            document
                .querySelectorAll('audio')
                .forEach((x) => x !== a && x.pause());
            await a.play().catch(() => undefined);
            setState('playing');
        } else {
            a.pause();
            setState('paused');
        }
    };

    const seek = async (fraction: number) => {
        const a = await ensure();

        if (a && total) {
            a.currentTime = fraction * total;
            setAt(a.currentTime);
        }
    };

    const progress = total ? Math.min(1, at / total) : 0;

    return (
        <div className="flex w-64 max-w-full items-center gap-2 py-1">
            <button
                type="button"
                onClick={() => void toggle()}
                aria-label={state === 'playing' ? 'Pause' : 'Play'}
                className={cn(
                    'flex size-9 shrink-0 items-center justify-center rounded-full',
                    mine ? 'bg-white/25' : 'bg-[#F07569] text-white',
                )}
            >
                {state === 'loading' ? (
                    <Loader2 className="size-4 animate-spin" />
                ) : state === 'playing' ? (
                    <Pause className="size-4" />
                ) : (
                    <Play className="size-4 translate-x-px" />
                )}
            </button>
            <div className="min-w-0 flex-1">
                <div
                    className="flex h-7 cursor-pointer items-center gap-[2px]"
                    onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        void seek((e.clientX - r.left) / r.width);
                    }}
                >
                    {peaks.map((p, i) => (
                        <span
                            key={i}
                            className={cn(
                                'w-[3px] flex-1 rounded-full transition-colors',
                                i / peaks.length < progress
                                    ? mine
                                        ? 'bg-white'
                                        : 'bg-[#F07569]'
                                    : mine
                                      ? 'bg-white/45'
                                      : 'bg-foreground/25',
                            )}
                            style={{ height: `${Math.max(12, p * 100)}%` }}
                        />
                    ))}
                </div>
                <div className="flex items-center justify-between text-[11px] tabular-nums opacity-80">
                    <span>{clock(state === 'idle' ? total : at)}</span>
                    <button
                        type="button"
                        className="rounded-full px-1.5 font-semibold"
                        onClick={() => {
                            const next =
                                SPEEDS[
                                    (SPEEDS.indexOf(speed) + 1) % SPEEDS.length
                                ];
                            setSpeed(next);

                            if (audio.current) {
                                audio.current.playbackRate = next;
                            }
                        }}
                    >
                        {speed}×
                    </button>
                </div>
            </div>
        </div>
    );
}

/** A photo: the small preview right away; tap for the full photo (decrypted here). */
function PhotoCard({ payload, conversationId, messageId, localKey }: Props) {
    const [open, setOpen] = useState(false);
    const [full, setFull] = useState<string | null>(null);

    useEffect(() => {
        if (!open || full) {
            return;
        }

        let url: string | null = null;
        void openAttachment(conversationId, messageId, payload, localKey)
            .then((blob) => {
                url = URL.createObjectURL(blob);
                setFull(url);
            })
            .catch((e: unknown) =>
                toast.error(
                    e instanceof Error ? e.message : 'Couldn’t open it.',
                ),
            );

        return () => {
            if (url && !open) {
                URL.revokeObjectURL(url);
            }
        };
    }, [open, full, conversationId, messageId, payload, localKey]);

    const download = () =>
        void openAttachment(conversationId, messageId, payload, localKey)
            .then((blob) =>
                saveBlob(blob, payload.name ?? 'photo', payload.mime),
            )
            .catch((e: unknown) =>
                toast.error(
                    e instanceof Error ? e.message : 'Couldn’t download it.',
                ),
            );

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className="block overflow-hidden rounded-lg"
            >
                <img
                    src={payload.thumb}
                    alt={safeName(payload.name)}
                    className="max-h-64 w-auto max-w-[16rem] object-cover"
                    style={
                        payload.w && payload.h
                            ? { aspectRatio: `${payload.w} / ${payload.h}` }
                            : undefined
                    }
                />
            </button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="max-w-[min(96vw,64rem)] border-0 bg-black p-0 [&>button]:hidden">
                    <DialogTitle className="sr-only">
                        {safeName(payload.name)}
                    </DialogTitle>
                    <div className="relative flex max-h-[90dvh] items-center justify-center">
                        {full ? (
                            <img
                                src={full}
                                alt={safeName(payload.name)}
                                className="max-h-[90dvh] w-auto object-contain"
                            />
                        ) : (
                            <img
                                src={payload.thumb}
                                alt=""
                                className="max-h-[90dvh] w-auto object-contain opacity-60 blur-sm"
                            />
                        )}
                        <div className="absolute top-2 right-2 flex gap-2">
                            <button
                                type="button"
                                onClick={download}
                                aria-label="Download"
                                className="flex size-9 items-center justify-center rounded-full bg-black/60 text-white"
                            >
                                <Download className="size-4" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setOpen(false)}
                                aria-label="Close"
                                className="flex size-9 items-center justify-center rounded-full bg-black/60 text-white"
                            >
                                <X className="size-4" />
                            </button>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}

/**
 * A video: its preview and length right away; tap to play it here (fetched and decrypted on
 * this device, played in the app, no download needed).
 */
function VideoCard({ payload, conversationId, messageId, localKey }: Props) {
    const [open, setOpen] = useState(false);
    const [src, setSrc] = useState<string | null>(null);

    useEffect(() => {
        if (!open || src) {
            return;
        }

        void openAttachment(conversationId, messageId, payload, localKey)
            .then((blob) => setSrc(URL.createObjectURL(blob)))
            .catch((e: unknown) => {
                toast.error(
                    e instanceof Error ? e.message : 'Couldn’t play it.',
                );
                setOpen(false);
            });
    }, [open, src, conversationId, messageId, payload, localKey]);

    useEffect(
        () => () => {
            if (src) {
                URL.revokeObjectURL(src);
            }
        },
        [src],
    );

    const download = () =>
        void openAttachment(conversationId, messageId, payload, localKey)
            .then((blob) =>
                saveBlob(blob, payload.name ?? 'video', payload.mime),
            )
            .catch((e: unknown) =>
                toast.error(
                    e instanceof Error ? e.message : 'Couldn’t download it.',
                ),
            );

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className="relative block overflow-hidden rounded-lg"
            >
                <img
                    src={payload.thumb}
                    alt={safeName(payload.name)}
                    className="max-h-64 w-auto max-w-[16rem] object-cover"
                    style={
                        payload.w && payload.h
                            ? { aspectRatio: `${payload.w} / ${payload.h}` }
                            : undefined
                    }
                />
                <span className="absolute inset-0 flex items-center justify-center">
                    <span className="flex size-12 items-center justify-center rounded-full bg-black/55 text-white">
                        <Play className="size-6 translate-x-0.5" />
                    </span>
                </span>
                {payload.seconds ? (
                    <span className="absolute right-1.5 bottom-1.5 rounded bg-black/60 px-1.5 text-[11px] text-white tabular-nums">
                        {clock(payload.seconds)}
                    </span>
                ) : null}
            </button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="max-w-[min(96vw,64rem)] border-0 bg-black p-0 [&>button]:hidden">
                    <DialogTitle className="sr-only">
                        {safeName(payload.name)}
                    </DialogTitle>
                    <div className="relative flex max-h-[90dvh] min-h-48 items-center justify-center">
                        {src ? (
                            <video
                                src={src}
                                controls
                                autoPlay
                                playsInline
                                className="max-h-[90dvh] w-full"
                            />
                        ) : (
                            <>
                                <img
                                    src={payload.thumb}
                                    alt=""
                                    className="max-h-[90dvh] w-auto object-contain opacity-60"
                                />
                                <Loader2 className="absolute size-8 animate-spin text-white" />
                            </>
                        )}
                        <div className="absolute top-2 right-2 flex gap-2">
                            <button
                                type="button"
                                onClick={download}
                                aria-label="Download"
                                className="flex size-9 items-center justify-center rounded-full bg-black/60 text-white"
                            >
                                <Download className="size-4" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setOpen(false)}
                                aria-label="Close"
                                className="flex size-9 items-center justify-center rounded-full bg-black/60 text-white"
                            >
                                <X className="size-4" />
                            </button>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}

/** Any other file: name, size, download. Programs and scripts come with a warning. */
function FileCard({
    payload,
    conversationId,
    messageId,
    localKey,
    mine,
}: Props) {
    const [busy, setBusy] = useState(false);
    const name = safeName(payload.name);
    const risky = isRisky(name);

    const download = async () => {
        if (
            risky &&
            !window.confirm(
                `“${name}” is a type of file that can run programs or scripts. Only open it if you trust it. Download anyway?`,
            )
        ) {
            return;
        }

        setBusy(true);

        try {
            await saveBlob(
                await openAttachment(
                    conversationId,
                    messageId,
                    payload,
                    localKey,
                ),
                name,
                payload.mime,
            );
        } catch (e) {
            toast.error(
                e instanceof Error ? e.message : 'Couldn’t download it.',
            );
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="w-64 max-w-full py-0.5">
            <button
                type="button"
                onClick={() => void download()}
                className={cn(
                    'flex w-full items-center gap-3 rounded-lg p-2 text-left',
                    mine ? 'bg-white/15' : 'bg-background/70',
                )}
            >
                <span
                    className={cn(
                        'flex size-10 shrink-0 items-center justify-center rounded-lg',
                        risky
                            ? 'bg-amber-500 text-white'
                            : mine
                              ? 'bg-white/25'
                              : 'bg-[#F07569] text-white',
                    )}
                >
                    {risky ? (
                        <AlertTriangle className="size-5" />
                    ) : (
                        <FileText className="size-5" />
                    )}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                        {name}
                    </span>
                    <span className="block text-xs opacity-75">
                        {sizeLabel(payload.size)}
                    </span>
                </span>
                {busy ? (
                    <Loader2 className="size-4 animate-spin" />
                ) : (
                    <Download className="size-4 opacity-80" />
                )}
            </button>
            {risky && (
                <p className="mt-1 text-[11px] opacity-80">
                    Can run programs: open only if you trust it.
                </p>
            )}
        </div>
    );
}

export function AttachmentView(props: Props) {
    if (props.payload.att === 'voice') {
        return <VoicePlayer {...props} />;
    }

    const preview = props.payload.thumb?.startsWith('data:image/jpeg;base64,');

    if (preview && SAFE_IMAGES.includes(props.payload.mime)) {
        return <PhotoCard {...props} />;
    }

    if (preview && SAFE_VIDEOS.includes(props.payload.mime)) {
        return <VideoCard {...props} />;
    }

    return <FileCard {...props} />;
}
