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
import type { LookupResult } from '@/types';

/** Product barcodes, QR codes and the common warehouse 1D/2D codes. */
const FORMATS = [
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
] as const;

type Detector = {
    detect: (source: ImageBitmapSource) => Promise<{ rawValue: string }[]>;
};

let detectorPromise: Promise<Detector> | null = null;

/**
 * Loads the decoder once. It runs in the browser (WebAssembly), so scanning
 * works the same on iPhone, Android and desktop, and the .wasm file is served
 * by this app rather than a CDN.
 */
function getDetector(): Promise<Detector> {
    if (!detectorPromise) {
        detectorPromise = import('barcode-detector/ponyfill').then(
            ({ BarcodeDetector, prepareZXingModule }) => {
                prepareZXingModule({
                    overrides: {
                        locateFile: (path: string, prefix: string) =>
                            path.endsWith('.wasm') ? wasmUrl : prefix + path,
                    },
                });

                return new BarcodeDetector({ formats: [...FORMATS] });
            },
        );
    }

    return detectorPromise;
}

export async function lookupCode(code: string): Promise<LookupResult> {
    const res = await fetch(`/scan/lookup?code=${encodeURIComponent(code)}`, {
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

/**
 * Camera view that reports the first code it reads.
 * Also offers: take a photo (works without HTTPS), and type / USB scanner input.
 */
export function Scanner({
    onCode,
    paused = false,
    className,
}: {
    onCode: (code: string) => void;
    paused?: boolean;
    className?: string;
}) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const onCodeRef = useRef(onCode);
    const [state, setState] = useState<CameraState>('starting');
    const [torch, setTorch] = useState<boolean | null>(null);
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

        navigator.vibrate?.(60);
        onCodeRef.current(value);
    }, []);

    const stop = useCallback(() => {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setTorch(null);
    }, []);

    // Start/stop the camera.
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

        navigator.mediaDevices
            .getUserMedia({
                audio: false,
                video: {
                    facingMode: { ideal: 'environment' },
                    width: { ideal: 1280 },
                    height: { ideal: 720 },
                },
            })
            .then(async (stream) => {
                if (cancelled) {
                    stream.getTracks().forEach((t) => t.stop());

                    return;
                }

                streamRef.current = stream;
                const video = videoRef.current;

                if (video) {
                    video.srcObject = stream;
                    await video.play().catch(() => {});
                }

                const track = stream.getVideoTracks()[0];
                const caps = track?.getCapabilities?.() as
                    | (MediaTrackCapabilities & { torch?: boolean })
                    | undefined;
                setTorch(caps?.torch ? false : null);
                setState('running');
            })
            .catch((err: DOMException) => {
                if (cancelled) {
                    return;
                }

                setState(
                    err?.name === 'NotAllowedError' ||
                        err?.name === 'SecurityError'
                        ? 'denied'
                        : 'unavailable',
                );
            });

        return () => {
            cancelled = true;
            stop();
        };
    }, [paused, stop]);

    // Read frames while the camera runs.
    useEffect(() => {
        if (state !== 'running' || paused) {
            return;
        }

        let stopped = false;
        let timer: number | undefined;

        const tick = async () => {
            const video = videoRef.current;

            if (stopped || !video) {
                return;
            }

            if (video.readyState >= 2 && video.videoWidth > 0) {
                try {
                    const detector = await getDetector();
                    const found = await detector.detect(video);

                    if (!stopped && found[0]?.rawValue) {
                        emit(found[0].rawValue);

                        return; // parent pauses us; don't keep firing
                    }
                } catch {
                    // a bad frame — keep going
                }
            }

            timer = window.setTimeout(tick, 180);
        };

        void tick();

        return () => {
            stopped = true;
            window.clearTimeout(timer);
        };
    }, [state, paused, emit]);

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

    const readPhoto = async (file: File) => {
        setPhotoBusy(true);
        setPhotoError(null);

        try {
            const detector = await getDetector();
            const bitmap = await createImageBitmap(file);
            const found = await detector.detect(bitmap);
            bitmap.close?.();

            if (found[0]?.rawValue) {
                emit(found[0].rawValue);
            } else {
                setPhotoError(
                    'No code found in that photo. Get closer and keep it sharp.',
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

    return (
        <div className={cn('flex flex-col gap-3', className)}>
            <div className="relative aspect-[3/4] w-full overflow-hidden rounded-2xl bg-black sm:aspect-video">
                <video
                    ref={videoRef}
                    className={cn(
                        'size-full object-cover',
                        state !== 'running' && 'invisible',
                    )}
                    playsInline
                    muted
                />

                {state === 'running' && (
                    <>
                        {/* aiming frame */}
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                            <div className="relative h-2/5 w-4/5 max-w-sm rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]">
                                <div className="absolute inset-x-3 top-1/2 h-0.5 animate-pulse bg-red-500/80" />
                            </div>
                        </div>
                        <p className="absolute inset-x-0 bottom-3 text-center text-sm font-medium text-white drop-shadow">
                            Point at a barcode or QR code
                        </p>
                        {torch !== null && (
                            <Button
                                type="button"
                                size="icon"
                                variant="secondary"
                                className="absolute top-3 right-3 rounded-full"
                                onClick={toggleTorch}
                                aria-label={
                                    torch ? 'Turn light off' : 'Turn light on'
                                }
                                aria-pressed={torch}
                            >
                                <Flashlight />
                            </Button>
                        )}
                    </>
                )}

                {state === 'starting' && (
                    <div className="absolute inset-0 flex items-center justify-center text-white/80">
                        <Loader2 className="size-6 animate-spin" />
                    </div>
                )}

                {(state === 'off' || cameraMessage[state]) && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-white/90">
                        {state === 'off' ? (
                            <Camera className="size-8 opacity-70" />
                        ) : (
                            <CameraOff className="size-8 opacity-70" />
                        )}
                        <p className="max-w-xs">
                            {cameraMessage[state] ?? 'Camera paused'}
                        </p>
                    </div>
                )}
            </div>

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
        </div>
    );
}
