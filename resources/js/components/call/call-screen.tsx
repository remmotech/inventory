import {
    ChevronDown,
    Gauge,
    Lock,
    Maximize2,
    MessageSquare,
    Minimize2,
    PictureInPicture2,
    Mic,
    MicOff,
    Phone,
    PhoneOff,
    SwitchCamera,
    Video,
    VideoOff,
    Volume2,
    VolumeX,
    WifiOff,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import {
    acceptVideo,
    answer,
    cancelVideoRequest,
    decline,
    declineVideo,
    flipCamera,
    hangUp,
    requestVideo,
    setCamera,
    setMinimized,
    setSpeaker,
    toggleMute,
    useCall,
} from '@/lib/calls';
import type { CallState } from '@/lib/calls';
import { encryptFor, xsrf } from '@/lib/e2e';
import { CallQuality } from '@/components/call/call-quality';
import { setShowCallQuality, useShowCallQuality } from '@/lib/call-quality';
import {
    canPopOut,
    closePopOut,
    popOut,
    usePopOutWindow,
} from '@/lib/call-popout';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

const QUICK_REPLIES = [
    'Can’t talk now. Call you later?',
    'I’ll call you back.',
    'In a meeting, text me.',
];

function initials(name: string) {
    return name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase())
        .join('');
}

function clock(ms: number) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;

    return h
        ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
        : `${m}:${String(sec).padStart(2, '0')}`;
}

function useTimer(from: number | null) {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (!from) {
            return;
        }

        const t = window.setInterval(() => setNow(Date.now()), 1000);

        return () => window.clearInterval(t);
    }, [from]);

    return from ? clock(now - from) : null;
}

/** A <video> showing a stream (muted: the sound plays from one hidden <audio> instead). */
function StreamVideo({
    stream,
    className,
    mirror,
    remote,
}: {
    stream: MediaStream | null;
    className?: string;
    mirror?: boolean;
    /** The other side's main video (the one that can go picture-in-picture). */
    remote?: boolean;
}) {
    const ref = useRef<HTMLVideoElement>(null);

    useEffect(() => {
        if (ref.current && ref.current.srcObject !== stream) {
            ref.current.srcObject = stream;
        }
    }, [stream]);

    return (
        <video
            ref={ref}
            autoPlay
            playsInline
            muted
            data-remote-video={remote ? '' : undefined}
            className={cn(
                'bg-black object-cover',
                mirror && '-scale-x-100',
                className,
            )}
        />
    );
}

function RemoteAudio({ stream }: { stream: MediaStream | null }) {
    const ref = useRef<HTMLAudioElement>(null);

    useEffect(() => {
        if (ref.current && ref.current.srcObject !== stream) {
            ref.current.srcObject = stream;
            void ref.current.play().catch(() => undefined);
        }
    }, [stream]);

    return <audio ref={ref} autoPlay className="hidden" />;
}

function Avatar({ name, size = 'lg' }: { name: string; size?: 'lg' | 'sm' }) {
    return (
        <span
            className={cn(
                'flex items-center justify-center rounded-full bg-[#F07569] font-semibold text-white shadow-lg',
                size === 'lg' ? 'size-28 text-4xl' : 'size-10 text-sm',
            )}
        >
            {initials(name)}
        </span>
    );
}

function RoundButton({
    label,
    onClick,
    active,
    danger,
    good,
    children,
    big,
}: {
    label: string;
    onClick: () => void;
    active?: boolean;
    danger?: boolean;
    good?: boolean;
    big?: boolean;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            className="flex flex-col items-center gap-1.5 text-xs text-white/85"
        >
            <span
                className={cn(
                    'flex items-center justify-center rounded-full transition active:scale-95 [&_svg]:size-6',
                    big ? 'size-16' : 'size-14',
                    danger
                        ? 'bg-red-600 text-white'
                        : good
                          ? 'bg-emerald-500 text-white'
                          : active
                            ? 'bg-white text-neutral-900'
                            : 'bg-white/15 text-white backdrop-blur',
                )}
            >
                {children}
            </span>
            {label}
        </button>
    );
}

/** Your own camera in a corner: drag it anywhere, tap to swap with theirs. */
function SelfView({
    state,
    onSwap,
    big,
}: {
    state: CallState;
    onSwap: () => void;
    big: boolean;
}) {
    const [pos, setPos] = useState({ x: 16, y: 80 });
    const drag = useRef<{ dx: number; dy: number; moved: boolean } | null>(
        null,
    );

    if (big) {
        return null;
    }

    return (
        <div
            className="absolute z-10 h-44 w-28 touch-none overflow-hidden rounded-2xl border border-white/20 shadow-xl sm:h-52 sm:w-36"
            style={{ right: pos.x, top: pos.y }}
            onPointerDown={(e) => {
                (e.target as HTMLElement).setPointerCapture(e.pointerId);
                drag.current = { dx: e.clientX, dy: e.clientY, moved: false };
            }}
            onPointerMove={(e) => {
                const d = drag.current;

                if (!d) {
                    return;
                }

                const mx = e.clientX - d.dx;
                const my = e.clientY - d.dy;

                if (Math.abs(mx) + Math.abs(my) > 6) {
                    d.moved = true;
                }

                if (d.moved) {
                    setPos((p) => ({
                        x: Math.min(
                            Math.max(8, p.x - mx),
                            window.innerWidth - 130,
                        ),
                        y: Math.min(
                            Math.max(8, p.y + my),
                            window.innerHeight - 200,
                        ),
                    }));
                    d.dx = e.clientX;
                    d.dy = e.clientY;
                }
            }}
            onPointerUp={() => {
                if (drag.current && !drag.current.moved) {
                    onSwap();
                }

                drag.current = null;
            }}
        >
            <StreamVideo
                stream={state.localStream}
                mirror={state.facing === 'user'}
                className="size-full"
            />
        </div>
    );
}

function Status({ state, timer }: { state: CallState; timer: string | null }) {
    switch (state.phase) {
        case 'outgoing':
            return <>Calling…</>;
        case 'incoming':
            return (
                <>
                    {state.call?.media === 'video'
                        ? 'Incoming video call'
                        : 'Incoming voice call'}
                </>
            );
        case 'connecting':
            return <>Connecting…</>;
        case 'reconnecting':
            return (
                <span className="inline-flex items-center gap-1.5">
                    <WifiOff className="size-3.5" /> Reconnecting…
                </span>
            );
        case 'ended':
            return <>{state.endedText}</>;
        default:
            return <>{timer}</>;
    }
}

/** Full-screen call: incoming, calling, and in the call. Minimized to a bar while you use the app. */
export function CallScreen() {
    const showQuality = useShowCallQuality();
    const popWin = usePopOutWindow();
    // Their video: whole picture (fit) on wide screens, fill the screen on phones.
    const [fit, setFit] = useState<'contain' | 'cover'>(() =>
        typeof window !== 'undefined' && window.innerWidth >= 768
            ? 'contain'
            : 'cover',
    );
    const [wide, setWide] = useState(
        () => typeof window !== 'undefined' && window.innerWidth >= 768,
    );
    const [ringFull, setRingFull] = useState(false);
    // The pop-out was closed (its own ×) during a call: the call comes back here.
    const hadPop = useRef(false);

    useEffect(() => {
        if (popWin) {
            hadPop.current = true;
        } else if (hadPop.current) {
            hadPop.current = false;
            setMinimized(false);
        }
    }, [popWin]);

    useEffect(() => {
        const on = () => setWide(window.innerWidth >= 768);
        window.addEventListener('resize', on);

        return () => window.removeEventListener('resize', on);
    }, []);
    const state = useCall();
    const timer = useTimer(state.connectedAt);
    const [swapped, setSwapped] = useState(false);
    const [controls, setControls] = useState(true);
    const [replies, setReplies] = useState(false);
    const [native, setNative] = useState(false);
    const hideTimer = useRef(0);

    useEffect(() => {
        void import('@/lib/call-native')
            .then(({ callNative }) => callNative())
            .then((api) => setNative(!!api));
    }, []);

    const showVideo =
        state.remoteCamera &&
        (state.remoteStream?.getVideoTracks().length ?? 0) > 0;
    const inVideo = state.camera || showVideo;

    // Video calls: controls fade away after a few seconds; tap to bring them back.
    useEffect(() => {
        window.clearTimeout(hideTimer.current);

        if (inVideo && state.phase === 'active' && controls) {
            hideTimer.current = window.setTimeout(
                () => setControls(false),
                5000,
            );
        }

        return () => window.clearTimeout(hideTimer.current);
    }, [inVideo, state.phase, controls]);

    useEffect(() => {
        if (state.phase === 'idle') {
            setSwapped(false);
            setControls(true);
            setReplies(false);
            setRingFull(false);
            closePopOut();
        }
    }, [state.phase]);

    if (state.phase === 'idle') {
        return null;
    }

    const name = state.peer?.name ?? 'Call';

    // Picture-in-picture (Android): just their video (or their initials).
    if (state.pip) {
        return (
            <div className="fixed inset-0 z-[300] flex items-center justify-center bg-neutral-900">
                <RemoteAudio stream={state.remoteStream} />
                {showVideo ? (
                    <StreamVideo
                        stream={state.remoteStream}
                        className="size-full"
                    />
                ) : (
                    <Avatar name={name} size="sm" />
                )}
            </div>
        );
    }

    // Ringing on a computer: a banner at the top (the page stays usable). Phones: full screen.
    if (state.phase === 'incoming' && wide && !native && !ringFull) {
        return (
            <>
                <IncomingBanner
                    state={state}
                    onExpand={() => setRingFull(true)}
                />
            </>
        );
    }

    // Minimized (or popped out): the green bar under the header (CallReturnBar) brings it back.
    if ((state.minimized || popWin) && state.phase !== 'incoming') {
        return <RemoteAudio stream={state.remoteStream} />;
    }

    const sendReply = async (text: string) => {
        const call = state.call;
        setReplies(false);
        await decline();

        if (!call) {
            return;
        }

        try {
            const cipher = await encryptFor(call.conversation_id, text, {
                myUserId: call.callee.id,
                notifications: true,
            });
            await fetch(`/chat/${call.conversation_id}/messages`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-XSRF-TOKEN': xsrf(),
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({
                    cipher,
                    client_id: crypto.randomUUID(),
                }),
            });
            toast.success(`Sent to ${call.caller.name}`);
        } catch {
            toast.error('The message wasn’t sent.');
        }
    };

    const big =
        swapped && state.camera
            ? 'local'
            : showVideo
              ? 'remote'
              : state.camera && state.phase === 'outgoing'
                ? 'local'
                : null;

    return (
        <div
            data-call-screen
            className="fixed inset-0 z-[300] flex flex-col overflow-hidden bg-gradient-to-b from-neutral-800 to-neutral-950 text-white select-none"
            onClick={() => inVideo && setControls((c) => !c)}
        >
            <RemoteAudio stream={state.remoteStream} />

            {/* Big picture: their video, or mine while calling / swapped. */}
            {big === 'remote' && (
                <>
                    {fit === 'contain' && (
                        <StreamVideo
                            stream={state.remoteStream}
                            className="absolute inset-0 size-full scale-110 opacity-50 blur-2xl"
                        />
                    )}
                    <StreamVideo
                        stream={state.remoteStream}
                        remote
                        className={cn(
                            'absolute inset-0 size-full',
                            fit === 'contain' &&
                                'bg-transparent object-contain',
                        )}
                    />
                </>
            )}
            {big === 'local' && (
                <StreamVideo
                    stream={state.localStream}
                    mirror={state.facing === 'user'}
                    className="absolute inset-0 size-full"
                />
            )}
            {big && (
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/60" />
            )}

            {/* Small picture: mine (or theirs when swapped). */}
            {state.camera && big === 'remote' && (
                <div onClick={(e) => e.stopPropagation()}>
                    <SelfView
                        state={state}
                        big={false}
                        onSwap={() => setSwapped(true)}
                    />
                </div>
            )}
            {swapped && big === 'local' && showVideo && (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        setSwapped(false);
                    }}
                    className="absolute top-20 right-4 z-10 h-44 w-28 overflow-hidden rounded-2xl border border-white/20 shadow-xl"
                >
                    <StreamVideo
                        stream={state.remoteStream}
                        className="size-full"
                    />
                </button>
            )}

            {/* Top: minimize, who, status. */}
            <div
                className={cn(
                    'relative z-10 flex items-start gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] transition-opacity',
                    !controls &&
                        inVideo &&
                        state.phase === 'active' &&
                        'pointer-events-none opacity-0',
                )}
            >
                {state.phase !== 'incoming' && state.phase !== 'ended' ? (
                    <button
                        type="button"
                        aria-label="Minimize"
                        onClick={(e) => {
                            e.stopPropagation();
                            setMinimized(true);
                        }}
                        className="flex size-10 items-center justify-center rounded-full bg-white/15"
                    >
                        <ChevronDown className="size-5" />
                    </button>
                ) : (
                    <span className="size-10" />
                )}
                <p className="flex flex-1 items-center justify-center gap-1.5 pt-2.5 text-xs text-white/70">
                    <Lock className="size-3" /> End-to-end encrypted
                </p>
                <div className="flex items-start gap-2">
                    {big === 'remote' && (
                        <button
                            type="button"
                            aria-label={
                                fit === 'contain'
                                    ? 'Fill the screen'
                                    : 'Show the whole picture'
                            }
                            title={
                                fit === 'contain'
                                    ? 'Fill the screen'
                                    : 'Show the whole picture'
                            }
                            onClick={(e) => {
                                e.stopPropagation();
                                setFit((f) =>
                                    f === 'contain' ? 'cover' : 'contain',
                                );
                            }}
                            className="flex size-10 items-center justify-center rounded-full bg-white/15"
                        >
                            {fit === 'contain' ? (
                                <Maximize2 className="size-5" />
                            ) : (
                                <Minimize2 className="size-5" />
                            )}
                        </button>
                    )}
                    {!native &&
                        canPopOut() &&
                        (state.phase === 'active' ||
                            state.phase === 'outgoing') && (
                            <button
                                type="button"
                                aria-label="Pop out"
                                title="Pop out: a small window on top of everything"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    void popOut().then((how) => {
                                        if (how === 'window') {
                                            setMinimized(true);
                                        }

                                        if (how === 'none') {
                                            toast(
                                                'This browser can’t pop calls out. Chrome or Edge can.',
                                            );
                                        }
                                    });
                                }}
                                className="flex size-10 items-center justify-center rounded-full bg-white/15"
                            >
                                <PictureInPicture2 className="size-5" />
                            </button>
                        )}
                    {state.phase === 'active' ? (
                        <button
                            type="button"
                            aria-label={
                                showQuality
                                    ? 'Hide call quality'
                                    : 'Show call quality'
                            }
                            aria-pressed={showQuality}
                            title="Call quality (resolution, speed)"
                            onClick={(e) => {
                                e.stopPropagation();
                                setShowCallQuality(!showQuality);
                            }}
                            className={cn(
                                'flex size-10 items-center justify-center rounded-full',
                                showQuality
                                    ? 'bg-white text-neutral-900'
                                    : 'bg-white/15',
                            )}
                        >
                            <Gauge className="size-5" />
                        </button>
                    ) : (
                        <span className="size-10" />
                    )}
                </div>
            </div>

            {/* Call quality: stays on screen (even when the buttons hide) until turned off. */}
            {showQuality && state.phase === 'active' && (
                <CallQuality className="absolute top-[calc(max(1rem,env(safe-area-inset-top))+3.25rem)] left-4 z-20 max-w-[calc(100vw-9rem)]" />
            )}

            {/* Middle: who you're talking to (when there's no video to show). */}
            <div
                className={cn(
                    'relative z-10 flex flex-col items-center gap-3 px-6 text-center',
                    big ? 'mt-4' : 'mt-16 flex-1 sm:mt-24',
                )}
            >
                {!big && <Avatar name={name} />}
                <h2
                    className={cn(
                        'font-semibold drop-shadow',
                        big ? 'text-xl' : 'text-3xl',
                    )}
                >
                    {name}
                </h2>
                <p className="text-sm text-white/80 tabular-nums drop-shadow">
                    <Status state={state} timer={timer} />
                </p>
                <div className="flex flex-wrap justify-center gap-2 text-xs">
                    {state.remoteMuted && state.phase === 'active' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-black/40 px-2.5 py-1">
                            <MicOff className="size-3" /> {name.split(' ')[0]}{' '}
                            is muted
                        </span>
                    )}
                    {state.quality === 'poor' && state.phase === 'active' && (
                        <span className="rounded-full bg-amber-500/90 px-2.5 py-1 text-neutral-950">
                            Poor connection
                        </span>
                    )}
                    {state.phase === 'active' &&
                        !state.remoteCamera &&
                        state.camera && (
                            <span className="rounded-full bg-black/40 px-2.5 py-1">
                                {name.split(' ')[0]}’s camera is off
                            </span>
                        )}
                </div>
            </div>

            {big && <div className="flex-1" />}

            {/* "Switch to video?" */}
            {state.videoRequest === 'incoming' && (
                <div
                    className="relative z-20 mx-4 mb-4 rounded-2xl bg-white p-4 text-neutral-900 shadow-xl"
                    onClick={(e) => e.stopPropagation()}
                >
                    <p className="font-medium">
                        {name} wants to switch to a video call
                    </p>
                    <div className="mt-3 flex justify-end gap-2">
                        <button
                            type="button"
                            className="rounded-full px-4 py-2 text-sm font-medium"
                            onClick={declineVideo}
                        >
                            Not now
                        </button>
                        <button
                            type="button"
                            className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-medium text-white"
                            onClick={() => void acceptVideo()}
                        >
                            Switch
                        </button>
                    </div>
                </div>
            )}
            {state.videoRequest === 'outgoing' && (
                <div
                    className="relative z-20 mx-4 mb-4 flex items-center gap-3 rounded-2xl bg-black/50 p-3 text-sm backdrop-blur"
                    onClick={(e) => e.stopPropagation()}
                >
                    <span className="flex-1">
                        Asking {name.split(' ')[0]} to switch to video…
                    </span>
                    <button
                        type="button"
                        className="rounded-full bg-white/15 px-3 py-1.5"
                        onClick={cancelVideoRequest}
                    >
                        Cancel
                    </button>
                </div>
            )}

            {/* Quick replies instead of answering. */}
            {replies && state.phase === 'incoming' && (
                <div
                    className="relative z-20 mx-4 mb-4 overflow-hidden rounded-2xl bg-white text-neutral-900 shadow-xl"
                    onClick={(e) => e.stopPropagation()}
                >
                    {QUICK_REPLIES.map((r) => (
                        <button
                            key={r}
                            type="button"
                            className="block w-full border-b px-4 py-3 text-left text-sm last:border-b-0 active:bg-neutral-100"
                            onClick={() => void sendReply(r)}
                        >
                            {r}
                        </button>
                    ))}
                </div>
            )}

            {/* Bottom: the buttons. */}
            <div
                className={cn(
                    'relative z-10 px-6 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] transition-opacity',
                    !controls &&
                        inVideo &&
                        state.phase === 'active' &&
                        'pointer-events-none opacity-0',
                )}
                onClick={(e) => e.stopPropagation()}
            >
                {state.phase === 'incoming' ? (
                    <div className="flex items-end justify-around">
                        <RoundButton
                            label="Decline"
                            danger
                            big
                            onClick={() => void decline()}
                        >
                            <PhoneOff />
                        </RoundButton>
                        <RoundButton
                            label="Message"
                            onClick={() => setReplies((r) => !r)}
                        >
                            <MessageSquare />
                        </RoundButton>
                        <RoundButton
                            label="Answer"
                            good
                            big
                            onClick={() => void answer()}
                        >
                            {state.call?.media === 'video' ? (
                                <Video />
                            ) : (
                                <Phone />
                            )}
                        </RoundButton>
                    </div>
                ) : state.phase === 'ended' ? (
                    <div className="h-20" />
                ) : (
                    <div className="mx-auto flex max-w-md items-end justify-around gap-2">
                        {native && (
                            <RoundButton
                                label="Speaker"
                                active={state.speaker}
                                onClick={() => void setSpeaker(!state.speaker)}
                            >
                                {state.speaker ? <Volume2 /> : <VolumeX />}
                            </RoundButton>
                        )}
                        <RoundButton
                            label={state.camera ? 'Camera off' : 'Video'}
                            active={state.camera}
                            onClick={() =>
                                void (state.camera
                                    ? setCamera(false)
                                    : state.remoteCamera ||
                                        state.phase === 'outgoing'
                                      ? setCamera(true)
                                      : requestVideo())
                            }
                        >
                            {state.camera ? <Video /> : <VideoOff />}
                        </RoundButton>
                        {state.camera && (
                            <RoundButton
                                label="Flip"
                                onClick={() => void flipCamera()}
                            >
                                <SwitchCamera />
                            </RoundButton>
                        )}
                        <RoundButton
                            label={state.muted ? 'Unmute' : 'Mute'}
                            active={state.muted}
                            onClick={toggleMute}
                        >
                            {state.muted ? <MicOff /> : <Mic />}
                        </RoundButton>
                        <RoundButton
                            label="End"
                            danger
                            onClick={() => void hangUp()}
                        >
                            <PhoneOff />
                        </RoundButton>
                    </div>
                )}
                {state.relayed && state.phase === 'active' && controls && (
                    <p className="mt-3 text-center text-[11px] text-white/50">
                        Connected through the relay
                    </p>
                )}
            </div>
        </div>
    );
}

/**
 * While a call is minimized: a green strip under the app's header, on every page (like
 * WhatsApp's "Tap to return to call"). It takes its own space, so it never covers anything.
 */
export function CallReturnBar() {
    const state = useCall();
    const timer = useTimer(state.connectedAt);
    const shown =
        state.minimized &&
        state.phase !== 'idle' &&
        state.phase !== 'incoming' &&
        !state.pip;

    // Full-height pages (Chat) leave room for it.
    useEffect(() => {
        document.documentElement.style.setProperty(
            '--call-bar',
            shown ? '2.75rem' : '0px',
        );

        return () =>
            document.documentElement.style.setProperty('--call-bar', '0px');
    }, [shown]);

    if (!shown) {
        return null;
    }

    const video =
        state.camera ||
        (state.remoteCamera &&
            (state.remoteStream?.getVideoTracks().length ?? 0) > 0);

    return (
        <div className="sticky top-0 z-40 flex h-11 shrink-0 items-center gap-2 bg-emerald-600 pr-1.5 pl-3 text-sm text-white">
            <button
                type="button"
                onClick={() => setMinimized(false)}
                className="flex h-full min-w-0 flex-1 items-center gap-2 text-left"
            >
                {video ? (
                    <Video className="size-4 shrink-0" />
                ) : (
                    <Phone className="size-4 shrink-0" />
                )}
                <span className="truncate font-medium">
                    {state.peer?.name ?? 'Call'}
                </span>
                <span className="shrink-0 tabular-nums opacity-90">
                    <Status state={state} timer={timer} />
                </span>
                <span className="ml-auto shrink-0 text-xs opacity-90">
                    Tap to return
                </span>
            </button>
            <button
                type="button"
                onClick={() => void hangUp()}
                aria-label="End call"
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-red-600"
            >
                <PhoneOff className="size-4" />
            </button>
        </div>
    );
}

/** Ringing on a computer: a banner at the top with Answer / Video / Decline. */
function IncomingBanner({
    state,
    onExpand,
}: {
    state: CallState;
    onExpand: () => void;
}) {
    const name = state.peer?.name ?? 'Someone';
    const video = state.call?.media === 'video';

    return (
        <div
            role="alertdialog"
            aria-label={`${name} is calling`}
            className="fixed top-3 left-1/2 z-[300] w-[min(30rem,calc(100vw-1.5rem))] -translate-x-1/2 animate-in rounded-2xl border border-white/10 bg-neutral-900/95 p-3 text-white shadow-2xl backdrop-blur slide-in-from-top-4"
        >
            <div className="flex items-center gap-3">
                <span className="relative flex size-11 shrink-0 items-center justify-center rounded-full bg-[#F07569] font-semibold">
                    <span className="absolute inset-0 animate-ping rounded-full bg-[#F07569]/50" />
                    <span className="relative">
                        {name
                            .split(/\s+/)
                            .map((w) => w[0])
                            .slice(0, 2)
                            .join('')
                            .toUpperCase()}
                    </span>
                </span>
                <button
                    type="button"
                    onClick={onExpand}
                    className="min-w-0 flex-1 text-left"
                    title="Show the full call screen"
                >
                    <p className="truncate font-semibold">{name}</p>
                    <p className="text-xs text-white/70">
                        {video ? 'Video call' : 'Voice call'} · ringing…
                    </p>
                </button>
                <button
                    type="button"
                    aria-label="Decline"
                    title="Decline"
                    onClick={() => void decline()}
                    className="flex size-11 items-center justify-center rounded-full bg-red-600 hover:bg-red-500"
                >
                    <PhoneOff className="size-5" />
                </button>
                {video && (
                    <button
                        type="button"
                        aria-label="Answer with voice only"
                        title="Answer with voice only"
                        onClick={() => void answer(false)}
                        className="flex size-11 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
                    >
                        <Phone className="size-5" />
                    </button>
                )}
                <button
                    type="button"
                    aria-label={video ? 'Answer with video' : 'Answer'}
                    title={video ? 'Answer with video' : 'Answer'}
                    onClick={() => void answer()}
                    className="flex size-11 items-center justify-center rounded-full bg-emerald-600 hover:bg-emerald-500"
                >
                    {video ? (
                        <Video className="size-5" />
                    ) : (
                        <Phone className="size-5" />
                    )}
                </button>
            </div>
        </div>
    );
}

/** The popped-out call: their video (or name), my small picture, and the main buttons. */
export function CallPopOut() {
    const win = usePopOutWindow();
    const state = useCall();
    const timer = useTimer(state.connectedAt);

    if (!win || state.phase === 'idle') {
        return null;
    }

    const name = state.peer?.name ?? 'Call';
    const showVideo =
        state.remoteCamera &&
        (state.remoteStream?.getVideoTracks().length ?? 0) > 0;

    return createPortal(
        <div className="relative flex h-screen flex-col overflow-hidden bg-neutral-950 text-white select-none">
            {showVideo ? (
                <StreamVideo
                    stream={state.remoteStream}
                    className="absolute inset-0 size-full bg-transparent object-contain"
                />
            ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2">
                    <Avatar name={name} size="sm" />
                </div>
            )}
            {state.camera && (
                <StreamVideo
                    stream={state.localStream}
                    mirror={state.facing === 'user'}
                    className="absolute top-2 right-2 h-28 w-20 rounded-xl border border-white/20"
                />
            )}
            <div className="relative z-10 mt-auto bg-gradient-to-t from-black/80 to-transparent px-3 pt-8 pb-3">
                <p className="truncate text-center text-sm font-semibold">
                    {name}
                </p>
                <p className="mb-2 text-center text-xs text-white/70 tabular-nums">
                    <Status state={state} timer={timer} />
                </p>
                <div className="flex items-center justify-center gap-3">
                    <button
                        type="button"
                        aria-label={state.muted ? 'Unmute' : 'Mute'}
                        onClick={() => toggleMute()}
                        className={cn(
                            'flex size-11 items-center justify-center rounded-full',
                            state.muted
                                ? 'bg-white text-neutral-900'
                                : 'bg-white/15',
                        )}
                    >
                        {state.muted ? (
                            <MicOff className="size-5" />
                        ) : (
                            <Mic className="size-5" />
                        )}
                    </button>
                    <button
                        type="button"
                        aria-label={state.camera ? 'Camera off' : 'Camera on'}
                        onClick={() =>
                            void (state.camera
                                ? setCamera(false)
                                : setCamera(true))
                        }
                        className={cn(
                            'flex size-11 items-center justify-center rounded-full',
                            state.camera
                                ? 'bg-white/15'
                                : 'bg-white text-neutral-900',
                        )}
                    >
                        {state.camera ? (
                            <Video className="size-5" />
                        ) : (
                            <VideoOff className="size-5" />
                        )}
                    </button>
                    <button
                        type="button"
                        aria-label="Back to the app"
                        title="Back to the app"
                        onClick={() => {
                            closePopOut();
                            setMinimized(false);
                            window.focus();
                        }}
                        className="flex size-11 items-center justify-center rounded-full bg-white/15"
                    >
                        <Maximize2 className="size-5" />
                    </button>
                    <button
                        type="button"
                        aria-label="Hang up"
                        onClick={() => void hangUp()}
                        className="flex size-11 items-center justify-center rounded-full bg-red-600"
                    >
                        <PhoneOff className="size-5" />
                    </button>
                </div>
            </div>
        </div>,
        win.document.body,
    );
}
