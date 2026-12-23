import { Eraser } from 'lucide-react';
import {
    forwardRef,
    useCallback,
    useEffect,
    useImperativeHandle,
    useRef,
    useState,
} from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type SignaturePadHandle = {
    /** A PNG data URL of the signature, or null if nothing was drawn. */
    toDataUrl: () => string | null;
    clear: () => void;
};

/**
 * Sign with a finger (or mouse/pen): smooth ink on a white pad, cropped to the drawing
 * when saved. Always black on white, so it reads the same in dark mode.
 */
export const SignaturePad = forwardRef<
    SignaturePadHandle,
    { className?: string; onChange?: (empty: boolean) => void }
>(function SignaturePad({ className, onChange }, ref) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const drawing = useRef(false);
    const last = useRef<{ x: number; y: number; t: number } | null>(null);
    const bounds = useRef<{
        x0: number;
        y0: number;
        x1: number;
        y1: number;
    } | null>(null);
    const [empty, setEmpty] = useState(true);

    const setup = useCallback(() => {
        const c = canvas.current;

        if (!c) {
            return;
        }

        const dpr = Math.min(3, window.devicePixelRatio || 1);
        const r = c.getBoundingClientRect();
        c.width = Math.round(r.width * dpr);
        c.height = Math.round(r.height * dpr);
        const ctx = c.getContext('2d')!;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, r.width, r.height);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#111827';
        bounds.current = null;
        setEmpty(true);
        onChange?.(true);
    }, [onChange]);

    useEffect(() => {
        setup();
    }, [setup]);

    const point = (e: React.PointerEvent) => {
        const r = canvas.current!.getBoundingClientRect();

        return {
            x: e.clientX - r.left,
            y: e.clientY - r.top,
            t: performance.now(),
        };
    };

    const grow = (x: number, y: number) => {
        const b = bounds.current;
        bounds.current = b
            ? {
                  x0: Math.min(b.x0, x),
                  y0: Math.min(b.y0, y),
                  x1: Math.max(b.x1, x),
                  y1: Math.max(b.y1, y),
              }
            : { x0: x, y0: y, x1: x, y1: y };
    };

    useImperativeHandle(ref, () => ({
        clear: setup,
        toDataUrl: () => {
            const c = canvas.current;
            const b = bounds.current;

            if (!c || !b || empty) {
                return null;
            }

            // Crop to the ink (with a margin), at most 900px wide.
            const dpr = c.width / c.getBoundingClientRect().width;
            const pad = 12;
            const x0 = Math.max(0, (b.x0 - pad) * dpr);
            const y0 = Math.max(0, (b.y0 - pad) * dpr);
            const w = Math.min(c.width - x0, (b.x1 - b.x0 + pad * 2) * dpr);
            const h = Math.min(c.height - y0, (b.y1 - b.y0 + pad * 2) * dpr);
            const scale = Math.min(1, 900 / w);
            const out = document.createElement('canvas');
            out.width = Math.max(1, Math.round(w * scale));
            out.height = Math.max(1, Math.round(h * scale));
            const o = out.getContext('2d')!;
            o.fillStyle = '#ffffff';
            o.fillRect(0, 0, out.width, out.height);
            o.drawImage(c, x0, y0, w, h, 0, 0, out.width, out.height);

            return out.toDataURL('image/png');
        },
    }));

    return (
        <div className={cn('space-y-1.5', className)}>
            <div className="relative overflow-hidden rounded-lg border-2 border-dashed bg-white">
                <canvas
                    ref={canvas}
                    className="block h-44 w-full touch-none"
                    aria-label="Signature pad: sign with your finger"
                    onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        drawing.current = true;
                        const p = point(e);
                        last.current = p;
                        const ctx = canvas.current!.getContext('2d')!;
                        ctx.beginPath();
                        ctx.fillStyle = '#111827';
                        ctx.arc(p.x, p.y, 1.2, 0, Math.PI * 2);
                        ctx.fill();
                        grow(p.x, p.y);
                    }}
                    onPointerMove={(e) => {
                        if (!drawing.current || !last.current) {
                            return;
                        }

                        const p = point(e);
                        const l = last.current;
                        const ctx = canvas.current!.getContext('2d')!;
                        // Faster strokes draw a little thinner, like ink.
                        const speed =
                            Math.hypot(p.x - l.x, p.y - l.y) /
                            Math.max(1, p.t - l.t);
                        ctx.lineWidth = Math.max(
                            1.4,
                            Math.min(3.2, 3.4 - speed * 1.2),
                        );
                        ctx.beginPath();
                        ctx.moveTo(l.x, l.y);
                        ctx.quadraticCurveTo(
                            l.x,
                            l.y,
                            (l.x + p.x) / 2,
                            (l.y + p.y) / 2,
                        );
                        ctx.lineTo(p.x, p.y);
                        ctx.stroke();
                        last.current = p;
                        grow(p.x, p.y);

                        if (empty) {
                            setEmpty(false);
                            onChange?.(false);
                        }
                    }}
                    onPointerUp={() => {
                        drawing.current = false;
                        last.current = null;
                    }}
                    onPointerCancel={() => {
                        drawing.current = false;
                        last.current = null;
                    }}
                />
                {empty && (
                    <span className="pointer-events-none absolute inset-x-0 bottom-8 mx-auto block w-3/4 border-b border-neutral-300 pb-1 text-center text-xs text-neutral-400">
                        Sign here
                    </span>
                )}
            </div>
            <div className="flex justify-end">
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={setup}
                    disabled={empty}
                >
                    <Eraser /> Clear
                </Button>
            </div>
        </div>
    );
});
