import { useEffect, useRef, useState } from 'react';
import { callStats } from '@/lib/calls';
import { cn } from '@/lib/utils';

type Side = {
    width: number;
    height: number;
    fps: number | null;
    kbps: number | null;
    limited: string | null;
};
type Numbers = {
    receiving: Side | null;
    sending: Side | null;
    audioKbps: number | null;
    codec: string | null;
    rttMs: number | null;
    relay: boolean;
    lossPct: number | null;
};

/** "1280×720" → "720p HD" style label. */
function grade(height: number) {
    if (height >= 1080) return 'Full HD';
    if (height >= 720) return 'HD';
    if (height >= 480) return 'SD';
    if (height > 0) return 'Low';

    return '–';
}

const speed = (kbps: number | null) =>
    kbps === null
        ? ''
        : kbps >= 1000
          ? `${(kbps / 1000).toFixed(1)} Mbps`
          : `${Math.round(kbps)} kbps`;

const LIMIT: Record<string, string> = {
    bandwidth: 'limited by the connection',
    cpu: 'limited by the phone',
    other: 'limited',
};

/**
 * Live call numbers, refreshed every second: what you receive and send (resolution, frame
 * rate, speed), the codec, the delay and whether it goes direct or through our relay.
 */
export function CallQuality({ className }: { className?: string }) {
    const [n, setN] = useState<Numbers | null>(null);
    const prev = useRef<Map<string, { bytes: number; at: number }>>(new Map());

    useEffect(() => {
        let stop = false;

        const rate = (id: string, bytes: number, at: number) => {
            const p = prev.current.get(id);
            prev.current.set(id, { bytes, at });

            return p && at > p.at
                ? ((bytes - p.bytes) * 8) / (at - p.at)
                : null; // kbps (ms → bits/ms = kbps)
        };

        const read = async () => {
            const report = await callStats();

            if (stop || !report) {
                return;
            }

            let receiving: Side | null = null;
            let sending: Side | null = null;
            let audioKbps: number | null = null;
            let codecId: string | null = null;
            let rttMs: number | null = null;
            let relay = false;
            let lossPct: number | null = null;
            const byId = new Map<string, Record<string, unknown>>();
            report.forEach((r: Record<string, unknown>) =>
                byId.set(r.id as string, r),
            );

            report.forEach((r: Record<string, unknown>) => {
                const at = r.timestamp as number;

                if (r.type === 'inbound-rtp' && r.kind === 'video') {
                    receiving = {
                        width: (r.frameWidth as number) ?? 0,
                        height: (r.frameHeight as number) ?? 0,
                        fps: (r.framesPerSecond as number) ?? null,
                        kbps: rate(
                            r.id as string,
                            (r.bytesReceived as number) ?? 0,
                            at,
                        ),
                        limited: null,
                    };
                    codecId = (r.codecId as string) ?? codecId;
                    const lost = (r.packetsLost as number) ?? 0;
                    const got = (r.packetsReceived as number) ?? 0;
                    lossPct =
                        got + lost > 0 ? (lost / (got + lost)) * 100 : null;
                }

                if (r.type === 'outbound-rtp' && r.kind === 'video') {
                    // Several layers (simulcast): show the biggest.
                    const w = (r.frameWidth as number) ?? 0;

                    if (!sending || w > sending.width) {
                        const reason = r.qualityLimitationReason as
                            | string
                            | undefined;
                        sending = {
                            width: w,
                            height: (r.frameHeight as number) ?? 0,
                            fps: (r.framesPerSecond as number) ?? null,
                            kbps: rate(
                                r.id as string,
                                (r.bytesSent as number) ?? 0,
                                at,
                            ),
                            limited:
                                reason && reason !== 'none'
                                    ? (LIMIT[reason] ?? 'limited')
                                    : null,
                        };
                    }
                }

                if (r.type === 'inbound-rtp' && r.kind === 'audio') {
                    audioKbps = rate(
                        r.id as string,
                        (r.bytesReceived as number) ?? 0,
                        at,
                    );
                    codecId ??= (r.codecId as string) ?? null;
                }

                if (
                    r.type === 'candidate-pair' &&
                    (r.nominated || r.selected) &&
                    r.state === 'succeeded'
                ) {
                    if (typeof r.currentRoundTripTime === 'number') {
                        rttMs = r.currentRoundTripTime * 1000;
                    }

                    const local = byId.get(r.localCandidateId as string);
                    const remote = byId.get(r.remoteCandidateId as string);
                    relay =
                        local?.candidateType === 'relay' ||
                        remote?.candidateType === 'relay';
                }
            });

            const codec = codecId
                ? ((byId.get(codecId)?.mimeType as string | undefined)?.split(
                      '/',
                  )[1] ?? null)
                : null;
            setN({
                receiving,
                sending,
                audioKbps,
                codec,
                rttMs,
                relay,
                lossPct,
            });
        };

        void read();
        const t = window.setInterval(() => void read(), 1000);

        return () => {
            stop = true;
            window.clearInterval(t);
        };
    }, []);

    const r = n?.receiving as Side | null | undefined;
    const s = n?.sending as Side | null | undefined;

    return (
        <div
            onClick={(e) => e.stopPropagation()}
            className={cn(
                'pointer-events-auto rounded-xl bg-black/55 px-3 py-2 font-mono text-[11px] leading-relaxed text-white/90 shadow-lg backdrop-blur',
                className,
            )}
            aria-label="Call quality"
        >
            {!n ? (
                <p>Reading call quality…</p>
            ) : (
                <>
                    {r && r.width > 0 ? (
                        <p>
                            <span className="mr-1.5 rounded bg-white/20 px-1 font-sans text-[10px] font-semibold">
                                {grade(r.height)}
                            </span>
                            In {r.width}×{r.height}
                            {r.fps !== null && ` · ${Math.round(r.fps)} fps`}
                            {r.kbps !== null && ` · ${speed(r.kbps)}`}
                        </p>
                    ) : (
                        <p>
                            In: no video
                            {n.audioKbps !== null &&
                                ` · audio ${speed(n.audioKbps)}`}
                        </p>
                    )}
                    {s && s.width > 0 && (
                        <p>
                            <span className="mr-1.5 rounded bg-white/20 px-1 font-sans text-[10px] font-semibold">
                                {grade(s.height)}
                            </span>
                            Out {s.width}×{s.height}
                            {s.fps !== null && ` · ${Math.round(s.fps)} fps`}
                            {s.kbps !== null && ` · ${speed(s.kbps)}`}
                        </p>
                    )}
                    {s?.limited && (
                        <p className="text-amber-300">Sending {s.limited}</p>
                    )}
                    <p className="text-white/70">
                        {[
                            n.codec,
                            n.rttMs !== null &&
                                `${Math.round(n.rttMs)} ms delay`,
                            n.lossPct !== null &&
                                n.lossPct >= 0.5 &&
                                `${n.lossPct.toFixed(1)}% lost`,
                            n.relay ? 'via relay' : 'direct',
                        ]
                            .filter(Boolean)
                            .join(' · ')}
                    </p>
                </>
            )}
        </div>
    );
}
