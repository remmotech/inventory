import {
    Camera,
    CameraOff,
    Flashlight,
    ImageUp,
    Keyboard,
    Loader2,
} from 'lucide-react';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
    adviceFromBox,
    adviceFromImage,
    plausible,
    ReadConsensus,
} from '@/lib/barcode-checks';
import type { ScanAdvice } from '@/lib/barcode-checks';
import type { LookupResult } from '@/types';

/*
 * How scanning works
 * ------------------
 * There is no "right moment": the camera streams video, and every frame the
 * decoder is free, we copy the part of the picture inside the aiming box to a
 * canvas at full camera resolution and try to read a code from it. Every few
 * frames we also try the whole picture, in case the code is outside the box.
 * A read only counts if it's believable for its type (right length, right check digit,
 * see lib/barcode-checks.ts), and a number is only accepted after the same one is read
 * several times in a row: QR once, EAN-13/UPC-A twice, short or check-digit-free codes
 * three times. When several codes are in view, the one nearest the middle wins.
 *
 * Decoders:
 *  - Android Chrome has a built-in, very fast barcode reader (BarcodeDetector) — used when present.
 *  - Everywhere else (iPhone, desktop) we use ZXing compiled to WebAssembly, tuned for hard images.
 */

type Hit = { text: string; format: string };
type Seen = { x: number; y: number; w: number; h: number };
/** A trusted read (if any) and where a barcode was seen (even one not read correctly yet). */
type Decoded = { hit: Hit | null; seen: Seen | null };
type Decoder = (
    canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
) => Promise<Decoded>;

const ZXING_FORMATS = [
    'QRCode',
    'EAN13',
    'EAN8',
    'UPCA',
    'UPCE',
    'Code128',
    'Code39',
    'Code93',
    'ITF',
    'DataMatrix',
] as const;
const NATIVE_FORMATS = [
    'qr_code',
    'ean_13',
    'ean_8',
    'upc_a',
    'upc_e',
    'code_128',
    'code_39',
    'code_93',
    'itf',
    'data_matrix',
];

/**
 * Pick the believable code nearest the middle of the picture (where you're aiming), and
 * remember where the nearest barcode of any kind was, for "move closer"-type advice.
 */
function bestHit(
    found: { text: string; format: string; box: Seen }[],
    width: number,
    height: number,
): Decoded {
    const byDistance = found
        .map((f) => ({
            ...f,
            dist: Math.hypot(
                f.box.x + f.box.w / 2 - width / 2,
                f.box.y + f.box.h / 2 - height / 2,
            ),
        }))
        .sort((a, b) => a.dist - b.dist);
    const good = byDistance.find((f) => f.text && plausible(f.text, f.format));

    return {
        hit: good ? { text: good.text, format: good.format } : null,
        seen: byDistance[0]?.box ?? null,
    };
}

type NativeDetector = {
    detect: (src: CanvasImageSource) => Promise<
        {
            rawValue: string;
            format: string;
            boundingBox?: DOMRectReadOnly;
        }[]
    >;
};
type NativeDetectorCtor = {
    new (opts: { formats: string[] }): NativeDetector;
    getSupportedFormats?: () => Promise<string[]>;
};

let decoderPromise: Promise<Decoder> | null = null;

function getDecoder(): Promise<Decoder> {
    if (!decoderPromise) {
        decoderPromise = (async () => {
            // 1) Native detector (Android Chrome). Only if it supports the retail codes.
            const Native = (
                window as unknown as { BarcodeDetector?: NativeDetectorCtor }
            ).BarcodeDetector;

            if (Native) {
                try {
                    const supported =
                        (await Native.getSupportedFormats?.()) ?? [];
                    const formats = NATIVE_FORMATS.filter((f) =>
                        supported.includes(f),
                    );

                    if (
                        formats.includes('ean_13') &&
                        formats.includes('qr_code')
                    ) {
                        const detector = new Native({ formats });

                        return async (canvas) => {
                            const found = await detector.detect(canvas);

                            return bestHit(
                                found.map((f) => {
                                    const b = f.boundingBox;

                                    return {
                                        text: f.rawValue,
                                        format: f.format,
                                        box: b
                                            ? {
                                                  x: b.x,
                                                  y: b.y,
                                                  w: b.width,
                                                  h: b.height,
                                              }
                                            : {
                                                  x: canvas.width / 2,
                                                  y: canvas.height / 2,
                                                  w: 0,
                                                  h: 0,
                                              },
                                    };
                                }),
                                canvas.width,
                                canvas.height,
                            );
                        };
                    }
                } catch {
                    // fall through to ZXing
                }
            }

            // 2) ZXing (WebAssembly), served by this app — no CDN.
            const { readBarcodes, prepareZXingModule } =
                await import('zxing-wasm/reader');
            prepareZXingModule({
                overrides: {
                    locateFile: (path: string, prefix: string) =>
                        path.endsWith('.wasm') ? wasmUrl : prefix + path,
                },
            });

            return async (canvas, ctx) => {
                const image = ctx.getImageData(
                    0,
                    0,
                    canvas.width,
                    canvas.height,
                );
                const results = await readBarcodes(image, {
                    formats: [...ZXING_FORMATS],
                    tryHarder: true,
                    tryRotate: true,
                    tryInvert: false,
                    tryDownscale: true,
                    maxNumberOfSymbols: 3,
                });

                return bestHit(
                    results.map((r) => {
                        const p = r.position;
                        const xs = [
                            p.topLeft.x,
                            p.topRight.x,
                            p.bottomLeft.x,
                            p.bottomRight.x,
                        ];
                        const ys = [
                            p.topLeft.y,
                            p.topRight.y,
                            p.bottomLeft.y,
                            p.bottomRight.y,
                        ];
                        const x = Math.min(...xs);
                        const y = Math.min(...ys);

                        return {
                            text: r.isValid ? r.text : '',
                            format: String(r.format),
                            box: {
                                x,
                                y,
                                w: Math.max(...xs) - x,
                                h: Math.max(...ys) - y,
                            },
                        };
                    }),
                    canvas.width,
                    canvas.height,
                );
            };
        })();
    }

    return decoderPromise;
}

export async function lookupCode(
    code: string,
    options: { fresh?: boolean; itemId?: number; local?: boolean } = {},
): Promise<LookupResult> {
    const params = new URLSearchParams({ code });

    // Only check our own inventory (no online lookup).
    if (options.local) {
        params.set('local', '1');
    }

    if (options.fresh) {
        params.set('fresh', '1');
    }

    if (options.itemId) {
        params.set('item', String(options.itemId));
    }

    const res = await fetch(`/scan/lookup?${params.toString()}`, {
        headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'same-origin',
    });

    if (!res.ok) {
        throw new Error(
            res.status === 429
                ? 'Too many scans in a minute. Wait a moment and try again.'
                : 'Lookup failed. Check your connection and try again.',
        );
    }

    return res.json();
}

type CameraState =
    | 'starting'
    | 'running'
    | 'insecure'
    | 'denied'
    | 'unavailable'
    | 'off';

type TrackCaps = MediaTrackCapabilities & {
    torch?: boolean;
    zoom?: { min: number; max: number; step?: number };
    focusMode?: string[];
};

/** Longest side of the full-frame fallback image (keeps decoding fast). */
const FULL_FRAME_MAX = 1280;

export function Scanner({
    onCode,
    paused = false,
    continuous = false,
    className,
}: {
    onCode: (code: string) => void;
    paused?: boolean;
    /** Keep scanning after a read (a short pause, then the next code). */
    continuous?: boolean;
    className?: string;
}) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const aimRef = useRef<HTMLDivElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const onCodeRef = useRef(onCode);

    const [state, setState] = useState<CameraState>('starting');
    const [torch, setTorch] = useState<boolean | null>(null);
    const [zoom, setZoom] = useState<{
        value: number;
        min: number;
        max: number;
    } | null>(null);
    const [hint, setHint] = useState(false);
    // Live advice ("Move closer", "Too dark"…). Changes only after it has been the same for a
    // moment, so the text doesn't flicker; clears after a while with nothing to say.
    const [advice, setAdvice] = useState<ScanAdvice>('aim');
    const pendingAdvice = useRef<{ value: ScanAdvice; since: number }>({
        value: 'aim',
        since: 0,
    });
    const showAdvice = useCallback((next: ScanAdvice | null) => {
        const value = next ?? 'aim';
        const now = Date.now();
        const pending = pendingAdvice.current;

        if (pending.value !== value) {
            pendingAdvice.current = { value, since: now };

            return;
        }

        // "Hold still" shows at once; others after 450 ms; going back to the default after 1.2 s.
        const wait = value === 'hold' ? 0 : value === 'aim' ? 1200 : 450;

        if (now - pending.since >= wait) {
            setAdvice((current) => (current === value ? current : value));
        }
    }, []);
    const [flash, setFlash] = useState(false);
    const [manual, setManual] = useState('');
    const [showManual, setShowManual] = useState(false);
    const [photoBusy, setPhotoBusy] = useState(false);
    const [photoError, setPhotoError] = useState<string | null>(null);

    useEffect(() => {
        onCodeRef.current = onCode;
    }, [onCode]);

    const emit = useCallback((code: string) => {
        const value = code.trim();

        if (!value) {
            return;
        }

        navigator.vibrate?.(80);
        setFlash(true);
        window.setTimeout(() => setFlash(false), 400);
        onCodeRef.current(value);
    }, []);

    const stop = useCallback(() => {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setTorch(null);
        setZoom(null);
    }, []);

    // Start / stop the camera.
    useEffect(() => {
        if (paused) {
            stop();
            setState('off');

            return;
        }

        if (!window.isSecureContext) {
            setState('insecure');

            return;
        }

        if (!navigator.mediaDevices?.getUserMedia) {
            setState('unavailable');

            return;
        }

        let cancelled = false;
        setState('starting');
        setHint(false);
        void getDecoder(); // start loading the decoder while the camera warms up

        navigator.mediaDevices
            .getUserMedia({
                audio: false,
                video: {
                    facingMode: { ideal: 'environment' },
                    // High resolution = more pixels per barcode line = far better reads.
                    width: { ideal: 1920 },
                    height: { ideal: 1080 },
                    frameRate: { ideal: 30 },
                },
            })
            .then(async (stream) => {
                if (cancelled) {
                    stream.getTracks().forEach((t) => t.stop());

                    return;
                }

                streamRef.current = stream;
                const track = stream.getVideoTracks()[0];
                const caps = (track?.getCapabilities?.() ?? {}) as TrackCaps;

                // Keep refocusing as you move (Android; iPhone does this by itself).
                if (caps.focusMode?.includes('continuous')) {
                    await track
                        .applyConstraints({
                            advanced: [
                                {
                                    focusMode: 'continuous',
                                } as MediaTrackConstraintSet,
                            ],
                        })
                        .catch(() => {});
                }

                setTorch(caps.torch ? false : null);

                if (caps.zoom && caps.zoom.max > caps.zoom.min) {
                    const current =
                        (
                            track.getSettings() as MediaTrackSettings & {
                                zoom?: number;
                            }
                        ).zoom ?? caps.zoom.min;
                    setZoom({
                        value: current,
                        min: caps.zoom.min,
                        max: caps.zoom.max,
                    });
                }

                const video = videoRef.current;

                if (video) {
                    video.srcObject = stream;
                    await video.play().catch(() => {});
                }

                setState('running');
            })
            .catch((err: DOMException) => {
                if (!cancelled) {
                    setState(
                        err?.name === 'NotAllowedError' ||
                            err?.name === 'SecurityError'
                            ? 'denied'
                            : 'unavailable',
                    );
                }
            });

        return () => {
            cancelled = true;
            stop();
        };
    }, [paused, stop]);

    // Read frames as fast as the decoder allows.
    useEffect(() => {
        if (state !== 'running' || paused) {
            return;
        }

        let stopped = false;
        let frame = 0;
        let consensus = new ReadConsensus();
        const startedAt = Date.now();
        // Aiming box only for the first moment, so it doesn't grab another code on the box.
        let lastHitAt = startedAt;
        const video = videoRef.current as
            | (HTMLVideoElement & {
                  requestVideoFrameCallback?: (cb: () => void) => number;
              })
            | null;

        if (!canvasRef.current) {
            canvasRef.current = document.createElement('canvas');
        }

        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        const next = () => {
            if (stopped || !video) {
                return;
            }

            if (video.requestVideoFrameCallback) {
                video.requestVideoFrameCallback(() => void tick());
            } else {
                window.setTimeout(() => void tick(), 60);
            }
        };

        const tick = async () => {
            if (stopped || !video || !ctx) {
                return;
            }

            if (Date.now() - startedAt > 7000) {
                setHint(true);
            }

            const vw = video.videoWidth;
            const vh = video.videoHeight;

            if (video.readyState < 2 || !vw || !vh) {
                next();

                return;
            }

            frame++;
            // Read the aiming box. Only if it has found nothing for a moment, also try the
            // whole picture now and then (it can catch another barcode on the box, so it
            // needs the same repeated reads before it counts).
            const quiet = Date.now() - lastHitAt > 1500;
            const useAim = !quiet || frame % 5 !== 0;
            const region = useAim ? aimRegion(video, aimRef.current) : null;

            if (region) {
                canvas.width = region.w;
                canvas.height = region.h;
                ctx.drawImage(
                    video,
                    region.x,
                    region.y,
                    region.w,
                    region.h,
                    0,
                    0,
                    region.w,
                    region.h,
                );
            } else {
                const scale = Math.min(1, FULL_FRAME_MAX / Math.max(vw, vh));
                canvas.width = Math.round(vw * scale);
                canvas.height = Math.round(vh * scale);
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            }

            try {
                const decode = await getDecoder();
                const { hit, seen } = await decode(canvas, ctx);
                let advice: ScanAdvice | null = seen
                    ? adviceFromBox(
                          seen,
                          canvas.width,
                          canvas.height,
                          region !== null,
                      )
                    : null;

                if (!stopped && hit) {
                    lastHitAt = Date.now();

                    // Only accept a number after reading the same one a few times in a row.
                    if (consensus.add(hit.text, hit.format)) {
                        emit(hit.text);

                        if (!continuous) {
                            return; // parent pauses us
                        }

                        // Keep going: a breath to move to the next box, then a fresh read.
                        consensus = new ReadConsensus();
                        window.setTimeout(() => !stopped && next(), 1100);

                        return;
                    }

                    advice ??= 'hold';
                }

                // Nothing seen in the box: look at the picture itself now and then.
                if (
                    !seen &&
                    region &&
                    frame % 6 === 0 &&
                    Date.now() - startedAt > 1200
                ) {
                    advice = adviceFromImage(
                        ctx.getImageData(0, 0, canvas.width, canvas.height)
                            .data,
                        canvas.width,
                        canvas.height,
                    );
                }

                if (!stopped && (seen || hit || region)) {
                    showAdvice(advice);
                }
            } catch {
                // unreadable frame — keep going
            }

            next();
        };

        next();

        return () => {
            stopped = true;
        };
    }, [state, paused, continuous, emit, showAdvice]);

    const toggleTorch = async () => {
        const track = streamRef.current?.getVideoTracks()[0];

        if (!track || torch === null) {
            return;
        }

        try {
            await track.applyConstraints({
                advanced: [{ torch: !torch } as MediaTrackConstraintSet],
            });
            setTorch(!torch);
        } catch {
            setTorch(null);
        }
    };

    const setZoomLevel = async (value: number) => {
        const track = streamRef.current?.getVideoTracks()[0];

        if (!track || !zoom) {
            return;
        }

        const v = Math.min(zoom.max, Math.max(zoom.min, value));

        try {
            await track.applyConstraints({
                advanced: [{ zoom: v } as MediaTrackConstraintSet],
            });
            setZoom({ ...zoom, value: v });
        } catch {
            setZoom(null);
        }
    };

    const readPhoto = async (file: File) => {
        setPhotoBusy(true);
        setPhotoError(null);

        try {
            const bitmap = await createImageBitmap(file);
            const scale = Math.min(
                1,
                2000 / Math.max(bitmap.width, bitmap.height),
            );
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(bitmap.width * scale);
            canvas.height = Math.round(bitmap.height * scale);
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close?.();

            const decode = await getDecoder();
            const hit = ctx ? (await decode(canvas, ctx)).hit : null;

            if (hit) {
                emit(hit.text);
            } else {
                setPhotoError(
                    'No code found in that photo. Fill the picture with the code and keep it sharp.',
                );
            }
        } catch {
            setPhotoError('Could not read that photo.');
        } finally {
            setPhotoBusy(false);

            if (fileRef.current) {
                fileRef.current.value = '';
            }
        }
    };

    const cameraMessage: Partial<Record<CameraState, string>> = {
        insecure:
            'Live camera needs a secure (https) address. Use “Take photo” below, or open the app through its https link.',
        denied: 'Camera access was blocked. Allow the camera for this site in your browser settings, or use “Take photo”.',
        unavailable: 'No camera found. Use “Take photo” or type the code.',
    };

    const zoomSteps = zoom
        ? [1, 2, 3].filter((z) => z >= zoom.min && z <= zoom.max)
        : [];

    return (
        <div className={cn('flex flex-col gap-3', className)}>
            <div
                className={cn(
                    'relative w-full overflow-hidden rounded-2xl bg-black transition-[height]',
                    paused ? 'h-14' : 'aspect-square sm:aspect-video',
                )}
            >
                <video
                    ref={videoRef}
                    className={cn(
                        'size-full object-cover',
                        state !== 'running' && 'invisible',
                    )}
                    playsInline
                    muted
                    autoPlay
                />

                {state === 'running' && (
                    <>
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                            <div
                                ref={aimRef}
                                className={cn(
                                    'relative h-[42%] w-[86%] max-w-md rounded-xl border-2 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)] transition-colors',
                                    flash
                                        ? 'border-green-400'
                                        : 'border-white/90',
                                )}
                            >
                                <div className="absolute inset-x-3 top-1/2 h-0.5 animate-pulse bg-red-500/80" />
                            </div>
                        </div>

                        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-4">
                            <p
                                aria-live="polite"
                                className={cn(
                                    'rounded-full px-3 py-1.5 text-center text-sm font-medium shadow transition-colors',
                                    advice === 'hold'
                                        ? 'bg-green-500 text-white'
                                        : advice === 'aim'
                                          ? 'bg-black/55 text-white'
                                          : 'bg-amber-400 text-black',
                                )}
                            >
                                {adviceText(advice, {
                                    torch: torch !== null && !torch,
                                    zoom: zoomSteps.length > 1,
                                    slow: hint,
                                })}
                            </p>
                        </div>

                        <div className="absolute top-3 right-3 flex flex-col gap-2">
                            {torch !== null && (
                                <Button
                                    type="button"
                                    size="icon"
                                    variant={torch ? 'default' : 'secondary'}
                                    className="rounded-full"
                                    onClick={toggleTorch}
                                    aria-label={
                                        torch
                                            ? 'Turn light off'
                                            : 'Turn light on'
                                    }
                                    aria-pressed={torch}
                                >
                                    <Flashlight />
                                </Button>
                            )}
                        </div>

                        {zoomSteps.length > 1 && (
                            <div className="absolute top-3 left-3 flex gap-1 rounded-full bg-black/50 p-1">
                                {zoomSteps.map((z) => (
                                    <button
                                        key={z}
                                        type="button"
                                        onClick={() => void setZoomLevel(z)}
                                        className={cn(
                                            'rounded-full px-2.5 py-1 text-xs font-semibold text-white',
                                            Math.abs((zoom?.value ?? 1) - z) <
                                                0.25 && 'bg-white text-black',
                                        )}
                                        aria-label={`Zoom ${z}x`}
                                    >
                                        {z}×
                                    </button>
                                ))}
                            </div>
                        )}
                    </>
                )}

                {state === 'starting' && (
                    <div className="absolute inset-0 flex items-center justify-center text-white/80">
                        <Loader2 className="size-6 animate-spin" />
                    </div>
                )}

                {state === 'off' && (
                    <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-white/80">
                        <Camera className="size-4" /> Camera paused
                    </div>
                )}

                {cameraMessage[state] && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-white/90">
                        <CameraOff className="size-8 opacity-70" />
                        <p className="max-w-xs">{cameraMessage[state]}</p>
                    </div>
                )}
            </div>

            {!paused && (
                <>
                    <div className="grid grid-cols-2 gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11"
                            onClick={() => fileRef.current?.click()}
                            disabled={photoBusy}
                        >
                            {photoBusy ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <ImageUp />
                            )}
                            Take photo
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11"
                            onClick={() => setShowManual((v) => !v)}
                            aria-expanded={showManual}
                        >
                            <Keyboard /> Type code
                        </Button>
                    </div>
                    <input
                        ref={fileRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={(e) => {
                            const f = e.target.files?.[0];

                            if (f) {
                                void readPhoto(f);
                            }
                        }}
                    />
                    {photoError && (
                        <p className="text-sm text-red-600 dark:text-red-400">
                            {photoError}
                        </p>
                    )}

                    {showManual && (
                        <form
                            className="flex gap-2"
                            onSubmit={(e) => {
                                e.preventDefault();
                                emit(manual);
                                setManual('');
                            }}
                        >
                            <Input
                                autoFocus
                                value={manual}
                                onChange={(e) => setManual(e.target.value)}
                                placeholder="Type it, or scan with a USB scanner"
                                inputMode="text"
                                enterKeyHint="search"
                                className="h-11"
                            />
                            <Button
                                type="submit"
                                className="h-11"
                                disabled={!manual.trim()}
                            >
                                Look up
                            </Button>
                        </form>
                    )}
                </>
            )}
        </div>
    );
}

/**
 * Where the on-screen aiming box falls in the camera's full-resolution frame.
 * The video is shown with object-fit: cover, so we undo that scaling/cropping.
 * Adds a margin so codes slightly outside the box still read.
 */
/** The words shown at the bottom of the camera picture. */
function adviceText(
    advice: ScanAdvice,
    can: { torch: boolean; zoom: boolean; slow: boolean },
): string {
    switch (advice) {
        case 'hold':
            return 'Got it — hold still…';
        case 'closer':
            return can.zoom ? 'Move closer (or tap 2×)' : 'Move closer';
        case 'further':
            return 'Move back a little — the whole barcode must fit';
        case 'center':
            return 'Center the barcode on the red line';
        case 'into-box':
            return 'Move the barcode into the box';
        case 'dark':
            return can.torch
                ? 'Too dark — tap the light'
                : 'Too dark — find more light';
        case 'glare':
            return 'Glare — tilt the phone slightly';
        case 'blur':
            return 'Blurry — hold steady, about a hand’s length away';
        default:
            return can.slow
                ? 'Barcode across the red line, filling most of the box, 10–20 cm away'
                : 'Line the barcode up on the red line';
    }
}

function aimRegion(
    video: HTMLVideoElement,
    aim: HTMLElement | null,
): { x: number; y: number; w: number; h: number } | null {
    if (!aim) {
        return null;
    }

    const vr = video.getBoundingClientRect();
    const ar = aim.getBoundingClientRect();
    const vw = video.videoWidth;
    const vh = video.videoHeight;

    if (!vr.width || !vr.height) {
        return null;
    }

    const scale = Math.max(vr.width / vw, vr.height / vh); // css px per video px
    const offsetX = (vw * scale - vr.width) / 2;
    const offsetY = (vh * scale - vr.height) / 2;
    const margin = 0.15;

    let x = (ar.left - vr.left + offsetX) / scale;
    let y = (ar.top - vr.top + offsetY) / scale;
    let w = ar.width / scale;
    let h = ar.height / scale;

    x -= w * margin;
    y -= h * margin;
    w *= 1 + margin * 2;
    h *= 1 + margin * 2;

    x = Math.max(0, x);
    y = Math.max(0, y);
    w = Math.min(vw - x, w);
    h = Math.min(vh - y, h);

    return w > 20 && h > 20
        ? {
              x: Math.round(x),
              y: Math.round(y),
              w: Math.round(w),
              h: Math.round(h),
          }
        : null;
}
