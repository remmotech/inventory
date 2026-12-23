import { Link, router } from '@inertiajs/react';
import {
    AlertCircle,
    ArrowLeft,
    Bookmark,
    BookmarkX,
    Check,
    CheckCheck,
    Contact as Contact2,
    Copy,
    CornerUpLeft,
    Gamepad2,
    History,
    Image as ImageIcon,
    ListTodo,
    Loader2,
    Lock,
    LogOut,
    MapPin,
    Mic,
    MoreHorizontal,
    MoreVertical,
    NotebookPen,
    Paperclip,
    Pencil,
    Phone,
    PhoneIncoming,
    PhoneMissed,
    PhoneOutgoing,
    Pin,
    PinOff,
    Search,
    SendHorizontal,
    ShieldCheck,
    Timer,
    Trash2,
    UserPlus,
    Users,
    Video,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    openChat,
    setChatUnread,
    useChatEvents,
    useOnline,
} from '@/lib/chat-live';
import type { ChatEvent, ChatMessage } from '@/lib/chat-live';
import {
    chatKeys,
    decrypt,
    e2eSupported,
    encryptFor,
    registerDevice,
    securityCode,
    shareMissingKeys,
} from '@/lib/e2e';
import { ProfileSheet } from '@/components/chat/profile-sheet';
import { parseTask, TaskCard, TaskComposer } from '@/components/chat/task-card';
import type { TaskState } from '@/components/chat/task-card';
import {
    ContactCard,
    ContactPicker,
    contactPayload,
    parseContact,
} from '@/components/chat/contact-card';
import { AttachmentView } from '@/components/chat/attachment-view';
import {
    currentLocation,
    GameCard,
    LikelyCard,
    LocationCard,
    parseLocation,
    startGame,
} from '@/components/chat/extras';
import type { GameState, LikelyState } from '@/components/chat/extras';
import {
    attachmentLabel,
    encryptFile,
    isRisky,
    makeThumb,
    MAX_FILE_BYTES,
    parsePayload,
    rememberLocal,
    safeName,
    SAFE_IMAGES,
    SAFE_VIDEOS,
    makeVideoThumb,
    uploadAttachment,
} from '@/lib/attachments';
import type { AttachmentPayload } from '@/lib/attachments';
import { startCall } from '@/lib/calls';
import { MAX_VOICE_SECONDS, startRecording } from '@/lib/voice-recorder';
import type { Recorder } from '@/lib/voice-recorder';
import { echo, echoConnected } from '@/lib/echo';
import { cn } from '@/lib/utils';
import { ClockWeekCard } from '@/components/chat/clock-week-card';
import type { ClockWeek } from '@/components/chat/clock-week-card';
import { Input } from '@/components/ui/input';
import { lastSeen } from '@/lib/when';

export type OpenChat = {
    id: number;
    type: 'team' | 'direct' | 'secure' | 'notes' | 'group';
    title: string;
    other: { id: number; name: string; last_seen_at: string | null } | null;
    members: number;
    ttl_seconds: number | null;
    messages: ChatMessage[];
    has_more: boolean;
    reads: Record<string, number>;
    my_last_read: number;
    /** Badge emojis show next to names (gold points). */
    people: { id: number; name: string; badges?: string[] }[];
    /** Joined later, can't see earlier messages yet (any member can share them). */
    without_history?: number[];
    /** Pinned messages (newest first) and the ones I saved. */
    pinned?: number[];
    saved?: number[];
};

/** A message on screen: sent, or still on its way (or failed: tap to retry). */
type Shown = ChatMessage & { state?: 'sending' | 'failed' };

function xsrfToken(): string {
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);

    return match ? decodeURIComponent(match[1]) : '';
}

async function api<T>(
    url: string,
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET',
    body?: unknown,
): Promise<T> {
    const headers = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-XSRF-TOKEN': xsrfToken(),
    };
    const res =
        method === 'GET'
            ? await fetch(url, { credentials: 'same-origin', headers })
            : await fetch(url, {
                  method: method as 'POST',
                  credentials: 'same-origin',
                  headers,
                  body: JSON.stringify(body ?? {}),
              });

    if (!res.ok) {
        const json = (await res.json().catch(() => null)) as {
            message?: string;
        } | null;
        throw new Error(json?.message ?? String(res.status));
    }

    return (await res.json()) as T;
}

export function duration(seconds: number): string {
    if (seconds >= 3600) {
        return seconds === 3600 ? '1 hour' : `${seconds / 3600} hours`;
    }

    return seconds === 60 ? '1 minute' : `${Math.round(seconds / 60)} minutes`;
}

function timeLeft(iso: string): string {
    const s = Math.max(
        0,
        Math.round((new Date(iso).getTime() - Date.now()) / 1000),
    );

    return s >= 3600
        ? `${Math.ceil(s / 3600)}h`
        : s >= 60
          ? `${Math.ceil(s / 60)}m`
          : `${s}s`;
}

function initials(name: string): string {
    return (
        name
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((w) => w[0]?.toUpperCase())
            .join('') || '?'
    );
}

/** A call in the chat: "Missed voice call", "Video call · 4:12", with Call back. */
function CallNote({
    m,
    mine,
    onCallBack,
}: {
    m: ChatMessage;
    mine: boolean;
    onCallBack?: (media: 'audio' | 'video') => void;
}) {
    const media = m.meta?.media === 'video' ? 'video' : 'audio';
    const outcome = m.meta?.outcome ?? 'ended';
    const kind = media === 'video' ? 'video call' : 'voice call';
    const seconds = m.meta?.seconds ?? 0;
    const length =
        seconds >= 3600
            ? `${Math.floor(seconds / 3600)}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
            : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    const missed = !mine && (outcome === 'missed' || outcome === 'busy');
    const text = mine
        ? outcome === 'ended'
            ? `Outgoing ${kind}`
            : outcome === 'declined'
              ? `${kind[0].toUpperCase()}${kind.slice(1)} declined`
              : `No answer · ${kind}`
        : outcome === 'ended'
          ? `Incoming ${kind}`
          : outcome === 'declined'
            ? `Declined ${kind}`
            : `Missed ${kind}`;
    const Icon =
        media === 'video'
            ? Video
            : missed
              ? PhoneMissed
              : mine
                ? PhoneOutgoing
                : PhoneIncoming;

    return (
        <div
            className={cn(
                'my-1.5 flex',
                mine ? 'justify-end' : 'justify-start',
            )}
        >
            <div
                className={cn(
                    'flex items-center gap-3 rounded-2xl border bg-card px-3 py-2 shadow-sm',
                    missed && 'border-red-200 dark:border-red-900',
                )}
            >
                <span
                    className={cn(
                        'flex size-9 items-center justify-center rounded-full',
                        missed
                            ? 'bg-red-100 text-red-600 dark:bg-red-950'
                            : 'bg-muted',
                    )}
                >
                    <Icon className="size-4" />
                </span>
                <span className="text-sm">
                    <span
                        className={cn(
                            'block font-medium',
                            missed && 'text-red-600',
                        )}
                    >
                        {text}
                    </span>
                    <span className="text-xs text-muted-foreground">
                        {new Date(m.at).toLocaleTimeString([], {
                            hour: 'numeric',
                            minute: '2-digit',
                        })}
                        {outcome === 'ended' && seconds > 0 && ` · ${length}`}
                    </span>
                </span>
                {onCallBack && (
                    <Button
                        size="sm"
                        variant="ghost"
                        className="text-[#F07569]"
                        onClick={() => onCallBack(media)}
                    >
                        Call {mine && outcome !== 'ended' ? 'again' : 'back'}
                    </Button>
                )}
            </div>
        </div>
    );
}

export function ChatAvatar({
    name,
    type = 'direct',
    online = false,
    className,
}: {
    name: string;
    type?: 'team' | 'direct' | 'secure' | 'notes' | 'group';
    online?: boolean;
    className?: string;
}) {
    return (
        <span
            className={cn(
                'relative flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
                type === 'team'
                    ? 'bg-[#F07569] text-white'
                    : type === 'group'
                      ? 'bg-violet-500 text-white'
                      : type === 'notes'
                        ? 'bg-sky-600 text-white'
                        : 'bg-muted text-muted-foreground',
                className,
            )}
        >
            {type === 'team' || type === 'group' ? (
                <Users className="size-5" />
            ) : type === 'notes' ? (
                <NotebookPen className="size-5" />
            ) : (
                initials(name)
            )}
            {type === 'secure' && (
                <span className="absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-emerald-600 text-white ring-2 ring-background">
                    <Lock className="size-2.5" />
                </span>
            )}
            {online && (
                <span
                    className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-background bg-emerald-500"
                    title="Online"
                />
            )}
        </span>
    );
}

function dayLabel(iso: string): string {
    const d = new Date(iso);
    const today = new Date();
    const yesterday = new Date(Date.now() - 86_400_000);

    if (d.toDateString() === today.toDateString()) {
        return 'Today';
    }

    if (d.toDateString() === yesterday.toDateString()) {
        return 'Yesterday';
    }

    return d.toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        ...(d.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
    });
}

/** Text with web links made clickable. */
function Linkified({ text }: { text: string }) {
    const parts = text.split(/(https?:\/\/[^\s]+)/g);

    return (
        <>
            {parts.map((p, i) =>
                /^https?:\/\//.test(p) ? (
                    <a
                        key={i}
                        href={p}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-2"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {p}
                    </a>
                ) : (
                    <span key={i}>{p}</span>
                ),
            )}
        </>
    );
}

export function Conversation({
    me,
    open,
    timers,
    changeMinutes,
    reactions,
    onRead,
    everyone = [],
}: {
    me: { id: number; name: string };
    open: OpenChat;
    timers: number[];
    changeMinutes: number;
    reactions: string[];
    onRead: () => void;
    /** Everyone in the app (to add people to a group). */
    everyone?: { id: number; name: string }[];
}) {
    const secure = open.type === 'secure';
    // My notes: just me, so no ticks, "seen" or typing.
    const notes = open.type === 'notes';
    // The team chat or a group: names on messages, a members list, no calls.
    const multi = open.type === 'team' || open.type === 'group';
    const [pinned, setPinned] = useState<number[]>(open.pinned ?? []);
    const [saved, setSaved] = useState<Set<number>>(
        () => new Set(open.saved ?? []),
    );
    const [searching, setSearching] = useState(false);
    const [query, setQuery] = useState('');
    const [groupDialog, setGroupDialog] = useState<
        'add' | 'rename' | 'leave' | null
    >(null);
    const [messages, setMessages] = useState<Shown[]>(open.messages);
    const [hasMore, setHasMore] = useState(open.has_more);
    const messagesRef = useRef<Shown[]>(open.messages);
    const hasMoreRef = useRef(open.has_more);
    useEffect(() => {
        messagesRef.current = messages;
        hasMoreRef.current = hasMore;
    });
    const [reads, setReads] = useState<Record<string, number>>(open.reads);
    const [ttl, setTtl] = useState(open.ttl_seconds);
    const [typing, setTyping] = useState<
        Record<number, { name: string; until: number }>
    >({});
    const [text, setText] = useState('');
    const [replyTo, setReplyTo] = useState<Shown | null>(null);
    const [editing, setEditing] = useState<Shown | null>(null);
    const [menuFor, setMenuFor] = useState<number | null>(null);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [codeOpen, setCodeOpen] = useState(false);
    const [membersOpen, setMembersOpen] = useState(false);
    const [contactOpen, setContactOpen] = useState(false);
    const [taskOpen, setTaskOpen] = useState(false);
    const [profileId, setProfileId] = useState<number | null>(null);
    const [clearOpen, setClearOpen] = useState(false);
    const [recorder, setRecorderState] = useState<Recorder | null>(null);
    // The live one, for throwing it away when leaving the chat mid-recording.
    const recorderRef = useRef<Recorder | null>(null);
    const setRecorder = (r: Recorder | null) => {
        recorderRef.current = r;
        setRecorderState(r);
    };
    const [, setRecTick] = useState(0);
    const filePicker = useRef<HTMLInputElement>(null);
    const [withoutHistory, setWithoutHistory] = useState<number[]>(
        open.without_history ?? [],
    );
    const [code, setCode] = useState<string | null>(null);
    // Secure chats: the readable text, worked out on this device.
    const [plain, setPlain] = useState<Record<string, string>>({});
    const [unreadable, setUnreadable] = useState<Record<number, true>>({});
    const [, tick] = useState(0);
    const scroller = useRef<HTMLDivElement>(null);
    const input = useRef<HTMLTextAreaElement>(null);
    const nearBottom = useRef(true);
    const lastWhisper = useRef(0);
    const pressTimer = useRef<number | null>(null);
    // Swipe a message to the right to reply (like WhatsApp).
    const [swipe, setSwipe] = useState<{ id: number; dx: number } | null>(null);
    const swipeStart = useRef<{
        x: number;
        y: number;
        horizontal: boolean | null;
        buzzed: boolean;
    } | null>(null);
    const SWIPE_REPLY = 60;
    // "New messages" starts after what I'd read when I opened the chat.
    const firstUnread = useRef<number | null>(
        open.messages.find(
            (m) =>
                m.id > open.my_last_read &&
                m.user_id !== me.id &&
                m.kind === 'text',
        )?.id ?? null,
    );
    const online = useOnline();
    const names = useMemo(
        () => Object.fromEntries(open.people.map((p) => [p.id, p.name])),
        [open.people],
    );
    const badgesOf = (id: number | null) =>
        open.people
            .find((p) => p.id === id)
            ?.badges?.slice(0, 3)
            .join('') || '';

    /** What a message says, as this person sees it. */
    const textOf = useCallback(
        (m: Shown): string | null =>
            m.cipher
                ? (plain[m.client_id ?? `id:${m.id}`] ??
                  plain[`id:${m.id}`] ??
                  null)
                : m.body,
        [plain],
    );

    const scrollToBottom = (smooth = false) =>
        requestAnimationFrame(() =>
            scroller.current?.scrollTo({
                top: scroller.current.scrollHeight,
                behavior: smooth ? 'smooth' : 'auto',
            }),
        );

    // Secure chats: this device's key is known to the server before anything is sent.
    useEffect(() => {
        {
            // Every chat is end-to-end encrypted: this device's key must be known first.
            void registerDevice().catch(() => undefined);
        }
    }, [secure]);

    // Read secure messages on this device.
    useEffect(() => {
        if (!e2eSupported()) {
            return;
        }

        const todo = messages.filter(
            (m) =>
                m.cipher &&
                !m.state &&
                plain[`id:${m.id}`] === undefined &&
                !unreadable[m.id],
        );

        if (!todo.length) {
            return;
        }

        let cancelled = false;

        void (async () => {
            const got: Record<string, string> = {};
            const bad: Record<number, true> = {};

            for (const m of todo) {
                try {
                    got[`id:${m.id}`] = await decrypt(
                        open.id,
                        m.user_id,
                        m.cipher!,
                    );
                } catch {
                    bad[m.id] = true;
                }
            }

            if (!cancelled) {
                setPlain((p) => ({ ...p, ...got }));
                setUnreadable((u) => ({ ...u, ...bad }));
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [messages, secure, open.id, plain, unreadable]);

    // Read on open, and say "I'm looking at this" every 20 s (no push for it meanwhile).
    const markRead = useCallback(
        (viewing = true) => {
            void api<{ unread: number }>(`/chat/${open.id}/read`, 'POST', {
                viewing,
            })
                .then((r) => setChatUnread(r.unread))
                .catch(() => undefined);
            onRead();
        },
        [open.id, onRead],
    );

    useEffect(() => {
        openChat.id = open.id;
        scrollToBottom();
        markRead();
        const t = window.setInterval(() => {
            if (document.visibilityState === 'visible') {
                markRead();
            }
        }, 20_000);
        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                markRead();
            }
        };
        document.addEventListener('visibilitychange', onVisible);

        return () => {
            openChat.id = null;
            window.clearInterval(t);
            document.removeEventListener('visibilitychange', onVisible);
            markRead(false);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open.id]);

    // Disappearing messages leave the screen on time (and the little countdowns move).
    useEffect(() => {
        const t = window.setInterval(() => {
            const now = Date.now();
            setMessages((prev) => {
                const kept = prev.filter(
                    (m) =>
                        !m.expires_at || new Date(m.expires_at).getTime() > now,
                );

                return kept.length === prev.length ? prev : kept;
            });
            tick((n) => n + 1);
        }, 5000);

        return () => window.clearInterval(t);
    }, []);

    const add = useCallback((incoming: ChatMessage[]) => {
        setMessages((prev) => {
            const next = [...prev];

            for (const m of incoming) {
                const at = next.findIndex(
                    (x) =>
                        x.id === m.id ||
                        (m.client_id !== null && x.client_id === m.client_id),
                );

                if (at >= 0) {
                    next[at] = m;
                } else {
                    next.push(m);
                }
            }

            // Sent messages in order; ones still on their way stay at the bottom.
            return next.sort(
                (a, b) =>
                    Number(Boolean(a.state)) - Number(Boolean(b.state)) ||
                    a.id - b.id,
            );
        });

        if (nearBottom.current) {
            scrollToBottom(true);
        }
    }, []);

    const replace = useCallback((m: ChatMessage) => {
        setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...m } : x)));
        // An edited message (or one just unlocked for this device by another) is read again.
        setPlain((p) => {
            const next = { ...p };
            delete next[`id:${m.id}`];

            return next;
        });
        setUnreadable((u) => {
            const next = { ...u };
            delete next[m.id];

            return next;
        });
    }, []);

    // Not unlocked yet: try again every few seconds for a minute (a new device's key may
    // just be arriving), then wait for another device to unlock it (it updates live).
    const retries = useRef(0);

    useEffect(() => {
        if (!Object.keys(unreadable).length) {
            retries.current = 0;

            return;
        }

        if (retries.current >= 12) {
            return;
        }

        const t = window.setTimeout(() => {
            retries.current += 1;
            setUnreadable({});
        }, 5000);

        return () => window.clearTimeout(t);
    }, [unreadable]);

    // Live: new messages, changes and "seen" moves.
    const onEvent = useCallback(
        (e: ChatEvent) => {
            if (e.kind === 'message' && e.message.conversation_id === open.id) {
                add([e.message]);

                if (e.message.kind === 'timer') {
                    setTtl((cur) => {
                        const m = e.message.body.match(
                            /after (\d+) (minute|hour)/,
                        );

                        return m
                            ? Number(m[1]) * (m[2] === 'hour' ? 3600 : 60)
                            : cur;
                    });
                }

                setTyping((t) => {
                    const next = { ...t };
                    delete next[e.message.user_id ?? 0];

                    return next;
                });

                if (
                    e.message.user_id !== me.id &&
                    document.visibilityState === 'visible'
                ) {
                    markRead();
                }
            } else if (
                e.kind === 'updated' &&
                e.message.conversation_id === open.id
            ) {
                replace(e.message);
                // Pinned or unpinned by someone: the bar follows.
                setPinned((p) =>
                    e.message.pinned
                        ? p.includes(e.message.id)
                            ? p
                            : [e.message.id, ...p].slice(0, 3)
                        : p.filter((id) => id !== e.message.id),
                );
            } else if (e.kind === 'read' && e.conversation_id === open.id) {
                setReads((r) => ({
                    ...r,
                    [e.user_id]: Math.max(
                        r[e.user_id] ?? 0,
                        e.last_read_message_id,
                    ),
                }));
            }
        },
        [open.id, me.id, add, replace, markRead],
    );
    useChatEvents(onEvent);

    // Typing: others' dots, through the chat's own channel.
    useEffect(() => {
        const live = echo();

        if (!live) {
            return;
        }

        const channel = live.private(`chat.conversation.${open.id}`);
        channel.listenForWhisper(
            'typing',
            (e: { id: number; name: string; typing: boolean }) => {
                if (e.id === me.id) {
                    return;
                }

                setTyping((t) => {
                    const next = { ...t };

                    if (e.typing) {
                        next[e.id] = { name: e.name, until: Date.now() + 5000 };
                    } else {
                        delete next[e.id];
                    }

                    return next;
                });
            },
        );

        return () => live.leave(`chat.conversation.${open.id}`);
    }, [open.id, me.id]);

    useEffect(() => {
        const t = window.setInterval(
            () =>
                setTyping((cur) => {
                    const now = Date.now();
                    const kept = Object.fromEntries(
                        Object.entries(cur).filter(([, v]) => v.until > now),
                    );

                    return Object.keys(kept).length === Object.keys(cur).length
                        ? cur
                        : kept;
                }),
            1000,
        );

        return () => window.clearInterval(t);
    }, []);

    const whisper = (isTyping: boolean) => {
        const live = echo();

        if (!live) {
            return;
        }

        const now = Date.now();

        if (isTyping && now - lastWhisper.current < 2500) {
            return;
        }

        lastWhisper.current = isTyping ? now : 0;
        live.private(`chat.conversation.${open.id}`).whisper('typing', {
            id: me.id,
            name: me.name,
            typing: isTyping,
        });
    };

    // New messages also come in by checking every few seconds while the chat is open, so
    // one never waits for a refresh even if live delivery misses it (faster without live).
    useEffect(() => {
        const t = window.setInterval(
            () => {
                if (document.visibilityState !== 'visible') {
                    return;
                }

                const lastId = Math.max(
                    0,
                    ...messages.filter((m) => !m.state).map((m) => m.id),
                );
                void api<{
                    messages: ChatMessage[];
                    reads: Record<string, number>;
                }>(`/chat/${open.id}/messages?after=${lastId}`)
                    .then((r) => {
                        if (r.messages.length) {
                            add(r.messages);
                            markRead();
                        }

                        setReads(r.reads);
                    })
                    .catch(() => undefined);
            },
            echoConnected() ? 4000 : 3000,
        );

        return () => window.clearInterval(t);
    }, [open.id, messages, add, markRead]);

    const loadOlder = async () => {
        const first = messages.find((m) => !m.state);

        if (!first || loadingOlder) {
            return;
        }

        setLoadingOlder(true);
        const el = scroller.current;
        const before = el ? el.scrollHeight - el.scrollTop : 0;

        try {
            const r = await api<{ messages: ChatMessage[]; has_more: boolean }>(
                `/chat/${open.id}/messages?before=${first.id}`,
            );
            setMessages((prev) => [...r.messages, ...prev]);
            setHasMore(r.has_more);
            requestAnimationFrame(() => {
                if (el) {
                    el.scrollTop = el.scrollHeight - before;
                }
            });
        } finally {
            setLoadingOlder(false);
        }
    };

    /**
     * The payload for a message's text: encrypted on this device (every chat). Chats that can
     * show in notifications are also locked for the members' notification keys.
     */
    const contentFor = async (body: string) => ({
        cipher: await encryptFor(open.id, body, {
            myUserId: me.id,
            notifications: !secure && open.type !== 'notes',
        }),
    });

    const explain = (e: unknown) => {
        toast.error(e instanceof Error ? e.message : 'Not sent.');
    };

    const deliver = async (
        body: string,
        clientId: string,
        replyId: number | null,
    ) => {
        try {
            // Never spin forever: after 20 s it shows "Not sent. Tap to try again".
            const r = await Promise.race([
                (async () => {
                    const content = await contentFor(body);

                    return api<{ message: ChatMessage }>(
                        `/chat/${open.id}/messages`,
                        'POST',
                        {
                            ...content,
                            client_id: clientId,
                            reply_to_id: replyId,
                        },
                    );
                })(),
                new Promise<never>((_, reject) =>
                    window.setTimeout(
                        () => reject(new Error('timeout')),
                        20_000,
                    ),
                ),
            ]);

            // Already known here: no need to decrypt our own message.
            setPlain((p) => ({ ...p, [`id:${r.message.id}`]: body }));

            add([r.message]);
        } catch {
            setMessages((prev) =>
                prev.map((m) =>
                    m.client_id === clientId ? { ...m, state: 'failed' } : m,
                ),
            );
        }
    };

    /**
     * Send a voice note or a file: encrypted here first (the server only keeps scrambled
     * bytes); its key goes inside the normal end-to-end encrypted message.
     */
    const sendAttachment = async (
        kind: 'voice' | 'file',
        file: Blob,
        extra: Partial<AttachmentPayload>,
    ) => {
        const clientId = crypto.randomUUID();
        const replyId = replyTo?.id ?? null;
        setReplyTo(null);

        try {
            const enc = await encryptFile(file);
            const payload: AttachmentPayload = {
                v: 1,
                att: kind,
                key: enc.key,
                iv: enc.iv,
                mime: file.type || 'application/octet-stream',
                size: file.size,
                ...extra,
            };
            const json = JSON.stringify(payload);
            rememberLocal(clientId, file);
            setPlain((p) => ({ ...p, [clientId]: json }));
            setMessages((prev) => [
                ...prev,
                {
                    id: Number.MAX_SAFE_INTEGER,
                    conversation_id: open.id,
                    user_id: me.id,
                    user_name: me.name,
                    kind,
                    body: '',
                    cipher: null,
                    client_id: clientId,
                    reply_to_id: replyId,
                    reply_to: null,
                    edited: false,
                    deleted: false,
                    expires_at: ttl
                        ? new Date(Date.now() + ttl * 1000).toISOString()
                        : null,
                    reactions: [],
                    at: new Date().toISOString(),
                    state: 'sending',
                },
            ]);
            nearBottom.current = true;
            scrollToBottom(true);

            const cipher = await encryptFor(open.id, json, {
                myUserId: me.id,
                notifications: false,
            });
            const m = (await uploadAttachment(open.id, {
                kind,
                blob: enc.blob,
                cipher,
                clientId,
                replyToId: replyId,
            })) as unknown as ChatMessage;
            rememberLocal(`${open.id}:${m.id}`, file);
            setPlain((p) => ({ ...p, [`id:${m.id}`]: json }));
            add([m]);
        } catch (e) {
            setMessages((prev) => prev.filter((x) => x.client_id !== clientId));
            toast.error(e instanceof Error ? e.message : 'Not sent.');
        }
    };

    const pickFiles = async (files: FileList | null) => {
        for (const file of Array.from(files ?? []).slice(0, 10)) {
            const name = safeName(file.name);

            if (isRisky(name)) {
                toast.error(
                    `“${name}” can’t be sent: programs and scripts could harm someone’s device.`,
                );
                continue;
            }

            if (file.size > MAX_FILE_BYTES) {
                toast.error(`“${name}” is too big (48 MB at most).`);
                continue;
            }

            if (file.size === 0) {
                continue;
            }

            // Photos and videos: a preview made here (they keep their type only if it worked,
            // i.e. they really are one).
            const preview = SAFE_IMAGES.includes(file.type)
                ? await makeThumb(file)
                : SAFE_VIDEOS.includes(file.type)
                  ? await makeVideoThumb(file)
                  : null;
            const media =
                SAFE_IMAGES.includes(file.type) ||
                SAFE_VIDEOS.includes(file.type);
            await sendAttachment('file', file, {
                name,
                mime: preview
                    ? file.type
                    : media
                      ? 'application/octet-stream'
                      : file.type || 'application/octet-stream',
                ...preview,
            });
        }
    };

    /** Share where I am, once (end-to-end encrypted like a message). */
    const sendLocation = async () => {
        let payload;

        try {
            payload = await currentLocation();
        } catch (e) {
            toast.error(
                e instanceof Error ? e.message : 'Couldn’t find your location.',
            );

            return;
        }

        await sendCard('location', payload);
    };

    /** A location or contact card: end-to-end encrypted like a message. */
    const sendCard = async (
        kind: 'location' | 'contact' | 'task',
        payload: unknown,
        extra: { task_assignee?: number | null; task_due?: string | null } = {},
    ) => {
        const json = JSON.stringify(payload);
        const clientId = crypto.randomUUID();
        const replyId = replyTo?.id ?? null;
        setReplyTo(null);
        setPlain((p) => ({ ...p, [clientId]: json }));
        setMessages((prev) => [
            ...prev,
            {
                id: Number.MAX_SAFE_INTEGER,
                conversation_id: open.id,
                user_id: me.id,
                user_name: me.name,
                kind,
                // A task shows straight away, waiting for the server.
                meta:
                    kind === 'task'
                        ? ({
                              task: true,
                              created_by: me.id,
                              assignee: extra.task_assignee ?? null,
                              due: extra.task_due ?? null,
                              volunteers: [],
                              status: 'open',
                              done_by: null,
                              done_at: null,
                              credited: [],
                          } as unknown as ChatMessage['meta'])
                        : null,
                body: '',
                cipher: null,
                client_id: clientId,
                reply_to_id: replyId,
                reply_to: null,
                edited: false,
                deleted: false,
                expires_at: ttl
                    ? new Date(Date.now() + ttl * 1000).toISOString()
                    : null,
                reactions: [],
                at: new Date().toISOString(),
                state: 'sending',
            },
        ]);
        nearBottom.current = true;
        scrollToBottom(true);

        try {
            const cipher = await encryptFor(open.id, json, {
                myUserId: me.id,
                notifications: false,
            });
            const r = await api<{ message: ChatMessage }>(
                `/chat/${open.id}/messages`,
                'POST',
                {
                    cipher,
                    client_id: clientId,
                    reply_to_id: replyId,
                    kind,
                    ...extra,
                },
            );
            setPlain((p) => ({ ...p, [`id:${r.message.id}`]: json }));
            add([r.message]);
        } catch (e) {
            setMessages((prev) => prev.filter((x) => x.client_id !== clientId));
            toast.error(e instanceof Error ? e.message : 'Not sent.');
        }
    };

    const newGame = async (game: GameState['game'] | 'likely') => {
        try {
            const r = await startGame(open.id, game);
            add([r.message as ChatMessage]);
            nearBottom.current = true;
            scrollToBottom(true);
        } catch (e) {
            toast.error(
                e instanceof Error ? e.message : 'Couldn’t start the game.',
            );
        }
    };

    const startVoice = async () => {
        try {
            setRecorder(await startRecording());
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Couldn’t record.');
        }
    };

    const finishVoice = async () => {
        const r = recorder;
        setRecorder(null);

        if (!r) {
            return;
        }

        try {
            const rec = await r.stop();
            await sendAttachment('voice', rec.blob, {
                mime: rec.mime,
                seconds: rec.seconds,
                peaks: rec.peaks,
            });
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Not sent.');
        }
    };

    // While recording: the timer and meter move; it stops (and sends) at 5 minutes.
    useEffect(() => {
        if (!recorder) {
            return;
        }

        const t = window.setInterval(() => {
            setRecTick((n) => n + 1);

            if (recorder.elapsed() >= MAX_VOICE_SECONDS) {
                void finishVoice();
            }
        }, 150);

        return () => window.clearInterval(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [recorder]);

    // Leaving the chat mid-recording: throw it away. (Only on leaving: sending also clears
    // the recorder, and must not throw the recording away.)
    useEffect(() => () => recorderRef.current?.cancel(), []);

    const send = () => {
        const body = text.trim();

        if (!body) {
            return;
        }

        if (editing) {
            void saveEdit(editing, body);

            return;
        }

        const clientId = crypto.randomUUID();
        const replyId = replyTo?.id ?? null;
        setText('');
        setReplyTo(null);
        whisper(false);
        nearBottom.current = true;
        setPlain((p) => ({ ...p, [clientId]: body }));
        setMessages((prev) => [
            ...prev,
            {
                id: Number.MAX_SAFE_INTEGER,
                conversation_id: open.id,
                user_id: me.id,
                user_name: me.name,
                kind: 'text',
                body: '',
                cipher: null,
                client_id: clientId,
                reply_to_id: replyId,
                reply_to: null,
                edited: false,
                deleted: false,
                expires_at: ttl
                    ? new Date(Date.now() + ttl * 1000).toISOString()
                    : null,
                reactions: [],
                at: new Date().toISOString(),
                state: 'sending',
            },
        ]);
        scrollToBottom(true);
        void deliver(body, clientId, replyId);
    };

    const retry = (m: Shown) => {
        setMessages((prev) =>
            prev.map((x) =>
                x.client_id === m.client_id ? { ...x, state: 'sending' } : x,
            ),
        );
        void deliver(
            textOf(m) ?? m.body,
            m.client_id ?? crypto.randomUUID(),
            m.reply_to_id,
        );
    };

    const saveEdit = async (m: Shown, body: string) => {
        try {
            const content = await contentFor(body);
            const r = await api<{ message: ChatMessage }>(
                `/chat/${open.id}/messages/${m.id}`,
                'PATCH',
                content,
            );
            replace(r.message);

            setPlain((p) => ({ ...p, [`id:${m.id}`]: body }));
            setEditing(null);
            setText('');
        } catch (e) {
            explain(e);
        }
    };

    /** Pin for everyone (at most 3), or unpin. */
    const togglePin = async (m: Shown) => {
        const on = !pinned.includes(m.id);

        try {
            const r = await api<{ pinned: number[] }>(
                `/chat/${open.id}/messages/${m.id}/pin`,
                'POST',
                { on },
            );
            setPinned(r.pinned);
            toast.success(on ? 'Pinned for everyone.' : 'Unpinned.');
        } catch {
            toast.error('That didn’t work. Try again.');
        }
    };

    /** Save for myself (Saved messages), or unsave. */
    const toggleSave = async (m: Shown) => {
        const on = !saved.has(m.id);

        try {
            await api(`/chat/${open.id}/messages/${m.id}/save`, 'POST', { on });
            setSaved((s) => {
                const n = new Set(s);

                if (on) {
                    n.add(m.id);
                } else {
                    n.delete(m.id);
                }

                return n;
            });
            toast.success(
                on
                    ? 'Saved. Find it in Saved messages.'
                    : 'Removed from Saved.',
            );
        } catch {
            toast.error('That didn’t work. Try again.');
        }
    };

    /** Bring a message into view and flash it (search results, pins). */
    const jumpTo = async (id: number) => {
        // Not loaded yet: load older pages until it is (or there are no more).
        for (
            let tries = 0;
            tries < 20 &&
            !messagesRef.current.some((x) => x.id === id) &&
            hasMoreRef.current;
            tries++
        ) {
            await loadOlder();
        }

        requestAnimationFrame(() => {
            const el = document.getElementById(`msg-${id}`);

            if (!el) {
                toast('That message isn’t loaded (or has disappeared).');

                return;
            }

            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.classList.add('chat-flash');
            window.setTimeout(() => el.classList.remove('chat-flash'), 1400);
        });
    };

    // Opened from Saved messages (?msg=123): go to that message.
    useEffect(() => {
        const id = Number(
            new URLSearchParams(window.location.search).get('msg'),
        );

        if (id) {
            const t = window.setTimeout(() => void jumpTo(id), 400);

            return () => window.clearTimeout(t);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open.id]);

    /** Short text for a message (pins, search results). */
    const preview = (m: Shown | undefined): string => {
        if (!m) {
            return 'Tap to show';
        }

        if (m.kind === 'voice') return '🎤 Voice message';
        if (m.kind === 'file') return '📎 File';
        if (m.kind === 'location') return '📍 Location';
        if (m.kind === 'contact') return '👤 Contact';
        if (m.kind === 'task')
            return `📋 ${parseTask(textOf(m))?.task.title ?? 'Task'}`;
        if (m.kind === 'game') return '🎮 Game';

        return textOf(m) ?? '🔒 Message';
    };

    const q = query.trim().toLowerCase();
    const results = q
        ? messages
              .filter(
                  (m) =>
                      m.id > 0 &&
                      !m.deleted &&
                      (!m.kind ||
                          m.kind === 'text' ||
                          m.kind === 'task' ||
                          m.kind === 'contact') &&
                      preview(m).toLowerCase().includes(q),
              )
              .reverse()
        : [];

    const remove = async (m: Shown, forWhom: 'me' | 'everyone') => {
        try {
            if (forWhom === 'everyone') {
                const r = await api<{ message: ChatMessage }>(
                    `/chat/${open.id}/messages/${m.id}`,
                    'DELETE',
                    { for: 'everyone' },
                );
                replace(r.message);
            } else {
                await api(`/chat/${open.id}/messages/${m.id}`, 'DELETE', {
                    for: 'me',
                });
                setMessages((prev) => prev.filter((x) => x.id !== m.id));
            }
        } catch (e) {
            explain(e);
        }
    };

    const react = async (m: Shown, emoji: string) => {
        try {
            const r = await api<{ message: ChatMessage }>(
                `/chat/${open.id}/messages/${m.id}/react`,
                'POST',
                { emoji },
            );
            replace(r.message);
        } catch (e) {
            explain(e);
        }
    };

    const changeTimer = async (seconds: number) => {
        try {
            await api(`/chat/${open.id}/timer`, 'POST', { seconds });
            setTtl(seconds);
        } catch (e) {
            explain(e);
        }
    };

    /** Voice or video call with the other person in this chat. */
    const call = (media: 'audio' | 'video') => {
        if (!open.other) {
            return;
        }

        void startCall(
            open.id,
            { id: open.other.id, name: open.other.name },
            media,
        ).catch((e: unknown) =>
            toast.error(
                e instanceof Error ? e.message : 'The call didn’t start.',
            ),
        );
    };

    const showCode = async () => {
        setCodeOpen(true);
        setCode(null);

        try {
            setCode(await securityCode(await chatKeys(open.id, true)));
        } catch {
            setCode('—');
        }
    };

    // Delete for everyone: text, voice notes and files (editing is text only, below).
    const canChange = (m: Shown) =>
        m.user_id === me.id &&
        (!m.kind ||
            m.kind === 'text' ||
            m.kind === 'voice' ||
            m.kind === 'file' ||
            m.kind === 'location' ||
            m.kind === 'contact') &&
        !m.deleted &&
        !m.state &&
        Date.now() - new Date(m.at).getTime() < changeMinutes * 60_000;

    // Who has seen my latest message.
    const myLast = [...messages]
        .reverse()
        .find((m) => m.user_id === me.id && !m.state && m.kind === 'text');
    const seenBy = myLast
        ? open.people.filter(
              (p) => p.id !== me.id && (reads[p.id] ?? 0) >= myLast.id,
          )
        : [];

    const otherOnline = open.other ? online.has(open.other.id) : false;
    const onlineCount = open.people.filter(
        (p) => p.id !== me.id && online.has(p.id),
    ).length;
    const typingNames = Object.values(typing).map((t) => t.name);

    const quoteText = (m: Shown): { name: string; text: string } => {
        const original = messages.find((x) => x.id === m.reply_to_id);

        if (original) {
            return {
                name:
                    original.user_id === me.id
                        ? 'You'
                        : (names[original.user_id ?? 0] ?? original.user_name),
                text: original.deleted
                    ? 'Message deleted'
                    : original.kind === 'location'
                      ? '📍 Location'
                      : original.kind === 'task'
                        ? `📋 ${parseTask(textOf(original))?.task.title ?? 'Task'}`
                        : original.kind === 'contact'
                          ? `👤 ${parseContact(textOf(original))?.contact.name ?? 'Contact'}`
                          : original.kind === 'game'
                            ? '🎮 Game'
                            : original.kind === 'voice' ||
                                original.kind === 'file'
                              ? (() => {
                                    const p = parsePayload(textOf(original));

                                    return p
                                        ? attachmentLabel(p)
                                        : original.kind === 'voice'
                                          ? '🎤 Voice message'
                                          : '📎 File';
                                })()
                              : (textOf(original) ??
                                (original.cipher
                                    ? '🔒 Encrypted message'
                                    : original.body)),
            };
        }

        if (m.reply_to) {
            return {
                name: m.reply_to.user_name,
                text: m.reply_to.deleted
                    ? 'Message deleted'
                    : (m.reply_to.body ??
                      (secure ? '🔒 Earlier message' : 'Message')),
            };
        }

        return { name: '', text: 'Message no longer available' };
    };

    return (
        <>
            <header className="flex items-center gap-3 border-b px-3 py-2">
                <Button
                    variant="ghost"
                    size="icon"
                    className="lg:hidden"
                    aria-label="Back to chats"
                    asChild
                >
                    <Link href="/chat">
                        <ArrowLeft />
                    </Link>
                </Button>
                {(() => {
                    // One-to-one chats: tap the picture for their profile.
                    const other =
                        open.type === 'direct' || open.type === 'secure'
                            ? open.people.find((p) => p.id !== me.id)
                            : undefined;
                    const avatar = (
                        <ChatAvatar
                            name={open.title}
                            type={open.type}
                            online={otherOnline}
                            className="size-9"
                        />
                    );

                    return other ? (
                        <button
                            type="button"
                            aria-label={`${other.name}’s profile`}
                            onClick={() => setProfileId(other.id)}
                            className="rounded-full"
                        >
                            {avatar}
                        </button>
                    ) : (
                        avatar
                    );
                })()}
                <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate font-medium">
                        {open.title}
                        {secure && (
                            <Lock className="size-3.5 text-emerald-600" />
                        )}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                        {typingNames.length > 0
                            ? `${typingNames.join(', ')} ${typingNames.length === 1 ? 'is' : 'are'} typing…`
                            : multi
                              ? `${open.members} people${onlineCount ? ` · ${onlineCount} online` : ''}`
                              : notes
                                ? 'Only you can see these'
                                : otherOnline
                                  ? 'Online'
                                  : open.other?.last_seen_at
                                    ? `Last seen ${lastSeen(open.other.last_seen_at)}`
                                    : 'Not seen yet'}
                    </p>
                </div>
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Search this chat"
                    onClick={() => {
                        setSearching((s) => !s);
                        setQuery('');
                    }}
                    className={cn(searching && 'bg-muted')}
                >
                    <Search />
                </Button>
                {multi && (
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Members"
                        onClick={() => setMembersOpen(true)}
                    >
                        <Users />
                    </Button>
                )}
                {(open.type === 'direct' || secure) && open.other && (
                    <>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Voice call"
                            onClick={() => call('audio')}
                        >
                            <Phone />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Video call"
                            onClick={() => call('video')}
                        >
                            <Video />
                        </Button>
                    </>
                )}
                {open.type === 'direct' && (
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Security code"
                        onClick={() => void showCode()}
                    >
                        <ShieldCheck />
                    </Button>
                )}
                {secure && (
                    <>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="gap-1"
                                    aria-label="How long messages stay"
                                >
                                    <Timer className="size-4" />
                                    {ttl
                                        ? duration(ttl)
                                              .replace(' minutes', 'm')
                                              .replace(' minute', 'm')
                                              .replace(' hour', 'h')
                                        : ''}
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <p className="px-2 py-1.5 text-xs text-muted-foreground">
                                    Messages disappear after
                                </p>
                                {timers.map((s) => (
                                    <DropdownMenuItem
                                        key={s}
                                        onSelect={() => void changeTimer(s)}
                                    >
                                        {ttl === s && (
                                            <Check className="size-4" />
                                        )}
                                        <span
                                            className={ttl === s ? '' : 'pl-6'}
                                        >
                                            {duration(s)}
                                        </span>
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Security code"
                            onClick={() => void showCode()}
                        >
                            <ShieldCheck />
                        </Button>
                    </>
                )}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label="More">
                            <MoreVertical />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem asChild>
                            <Link href="/chat/saved">
                                <Bookmark /> Saved messages
                            </Link>
                        </DropdownMenuItem>
                        {open.type === 'group' && (
                            <>
                                <DropdownMenuItem
                                    onSelect={() => setGroupDialog('add')}
                                >
                                    <UserPlus /> Add people
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onSelect={() => setGroupDialog('rename')}
                                >
                                    <Pencil /> Rename group
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    className="text-red-600 focus:text-red-600"
                                    onSelect={() => setGroupDialog('leave')}
                                >
                                    <LogOut /> Leave group
                                </DropdownMenuItem>
                            </>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className="text-red-600 focus:text-red-600"
                            onSelect={() => setClearOpen(true)}
                        >
                            <Trash2 /> Delete chat
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </header>

            {searching && (
                <div className="border-b bg-background p-2">
                    <div className="relative">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            autoFocus
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={`Search in ${open.title}`}
                            className="h-9 pl-8"
                            aria-label="Search this chat"
                        />
                    </div>
                    {q && (
                        <div className="mt-2 max-h-72 overflow-y-auto rounded-md border">
                            {results.length ? (
                                <ul className="divide-y text-sm">
                                    {results.slice(0, 50).map((m) => (
                                        <li key={m.id}>
                                            <button
                                                type="button"
                                                className="w-full px-3 py-2 text-left hover:bg-muted/60"
                                                onClick={() => {
                                                    setSearching(false);
                                                    void jumpTo(m.id);
                                                }}
                                            >
                                                <span className="block text-xs text-muted-foreground">
                                                    {(names[m.user_id ?? 0] ??
                                                        m.user_name) ||
                                                        'Note'}{' '}
                                                    ·{' '}
                                                    {new Date(
                                                        m.at,
                                                    ).toLocaleDateString([], {
                                                        month: 'short',
                                                        day: 'numeric',
                                                    })}
                                                </span>
                                                <span className="line-clamp-2">
                                                    {preview(m)}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="p-3 text-sm text-muted-foreground">
                                    Nothing found in the messages loaded.
                                </p>
                            )}
                            {hasMore && (
                                <button
                                    type="button"
                                    className="w-full border-t px-3 py-2 text-left text-xs text-[#F07569] hover:bg-muted/60"
                                    onClick={() => void loadOlder()}
                                >
                                    Search older messages too
                                </button>
                            )}
                        </div>
                    )}
                    <p className="mt-1 px-1 text-[11px] text-muted-foreground">
                        Messages are end-to-end encrypted, so search happens on
                        this device.
                    </p>
                </div>
            )}

            {pinned.length > 0 && !searching && (
                <div className="flex items-center gap-2 border-b bg-amber-50/70 px-3 py-1.5 dark:bg-amber-950/30">
                    <Pin className="size-3.5 shrink-0 text-amber-700 dark:text-amber-300" />
                    <button
                        type="button"
                        className="min-w-0 flex-1 truncate text-left text-xs"
                        onClick={() => void jumpTo(pinned[0])}
                    >
                        <span className="font-medium">Pinned: </span>
                        {preview(messages.find((x) => x.id === pinned[0]))}
                    </button>
                    {pinned.length > 1 && (
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                            +{pinned.length - 1}
                        </span>
                    )}
                    {pinned.length > 1 && (
                        <button
                            type="button"
                            aria-label="Next pinned message"
                            className="shrink-0 rounded px-1 text-xs text-muted-foreground hover:bg-muted"
                            onClick={() =>
                                setPinned((p) => [...p.slice(1), p[0]])
                            }
                        >
                            ›
                        </button>
                    )}
                </div>
            )}

            <GroupDialogs
                open={open}
                mode={groupDialog}
                onClose={() => setGroupDialog(null)}
                everyone={everyone}
            />

            <ProfileSheet
                userId={profileId}
                online={profileId !== null && online.has(profileId)}
                onClose={() => setProfileId(null)}
            />
            <TaskComposer
                open={taskOpen}
                onOpenChange={setTaskOpen}
                people={open.people}
                meId={me.id}
                onSend={(t) => {
                    setTaskOpen(false);
                    void sendCard(
                        'task',
                        {
                            v: 1,
                            task: {
                                title: t.title,
                                ...(t.details ? { details: t.details } : {}),
                            },
                        },
                        { task_assignee: t.assignee, task_due: t.due },
                    );
                }}
            />
            <ContactPicker
                open={contactOpen}
                onOpenChange={setContactOpen}
                onPick={(picked) => {
                    setContactOpen(false);
                    void sendCard('contact', contactPayload(picked));
                }}
            />

            <Dialog open={clearOpen} onOpenChange={setClearOpen}>
                <DialogContent className="max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Delete this chat?</DialogTitle>
                        <DialogDescription>
                            {open.type === 'team' || open.type === 'notes'
                                ? 'All messages so far are removed for you. The chat stays in your list.'
                                : `All messages so far are removed for you only. ${open.title} still has them. The chat comes back if someone writes again.`}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex justify-end gap-2">
                        <Button
                            variant="ghost"
                            onClick={() => setClearOpen(false)}
                        >
                            Cancel
                        </Button>
                        <Button
                            variant="destructive"
                            onClick={() => {
                                setClearOpen(false);
                                router.post(
                                    `/chat/${open.id}/clear`,
                                    {},
                                    {
                                        onSuccess: () =>
                                            toast.success(
                                                'Chat deleted for you.',
                                            ),
                                    },
                                );
                            }}
                        >
                            <Trash2 /> Delete for me
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {secure && (
                <p className="flex items-center justify-center gap-1.5 border-b bg-emerald-50 px-3 py-1.5 text-center text-xs text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                    <Lock className="size-3" /> End-to-end encrypted. Messages
                    disappear after {duration(ttl ?? 3600)}.
                </p>
            )}

            <div
                ref={scroller}
                onScroll={(e) => {
                    const el = e.currentTarget;
                    nearBottom.current =
                        el.scrollHeight - el.scrollTop - el.clientHeight < 120;
                }}
                className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 py-4"
            >
                {hasMore && (
                    <div className="pb-2 text-center">
                        <Button
                            size="sm"
                            variant="ghost"
                            disabled={loadingOlder}
                            onClick={() => void loadOlder()}
                        >
                            {loadingOlder && (
                                <Loader2 className="animate-spin" />
                            )}
                            Earlier messages
                        </Button>
                    </div>
                )}
                {messages.length === 0 && (
                    <p className="py-10 text-center text-sm text-muted-foreground">
                        {multi
                            ? open.type === 'team'
                                ? 'Say hello to the team.'
                                : `Say hello to ${open.title}.`
                            : notes
                              ? 'Notes to yourself: lists, reminders, serial numbers… Only you can see them, on all your devices.'
                              : secure
                                ? `Only you and ${open.title} can read this chat.`
                                : `Send ${open.title} a message.`}
                    </p>
                )}
                {messages.map((m, i) => {
                    const prev = messages[i - 1];
                    const mine = m.user_id === me.id;
                    const newDay =
                        !prev ||
                        new Date(prev.at).toDateString() !==
                            new Date(m.at).toDateString();
                    const sameSender =
                        !newDay &&
                        prev?.kind === 'text' &&
                        prev?.user_id === m.user_id &&
                        new Date(m.at).getTime() - new Date(prev.at).getTime() <
                            5 * 60_000;
                    const body = textOf(m);

                    if (m.kind === 'call' || m.kind === 'missed_call') {
                        return (
                            <div key={m.id} id={`msg-${m.id}`}>
                                {newDay && (
                                    <p className="py-3 text-center text-xs text-muted-foreground">
                                        {dayLabel(m.at)}
                                    </p>
                                )}
                                <CallNote
                                    m={m}
                                    mine={m.user_id === me.id}
                                    onCallBack={
                                        open.other
                                            ? (media) => call(media)
                                            : undefined
                                    }
                                />
                            </div>
                        );
                    }

                    if (
                        m.kind &&
                        m.kind !== 'text' &&
                        m.kind !== 'voice' &&
                        m.kind !== 'file' &&
                        m.kind !== 'location' &&
                        m.kind !== 'contact' &&
                        m.kind !== 'task' &&
                        m.kind !== 'game'
                    ) {
                        if (m.kind === 'clock_week' && m.meta) {
                            return (
                                <div key={m.id} id={`msg-${m.id}`}>
                                    {newDay && (
                                        <p className="py-3 text-center text-xs text-muted-foreground">
                                            {dayLabel(m.at)}
                                        </p>
                                    )}
                                    <ClockWeekCard
                                        meta={m.meta as unknown as ClockWeek}
                                    />
                                </div>
                            );
                        }

                        return (
                            <div key={m.id} id={`msg-${m.id}`}>
                                {newDay && (
                                    <p className="py-3 text-center text-xs text-muted-foreground">
                                        {dayLabel(m.at)}
                                    </p>
                                )}
                                <p className="my-2 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
                                    {m.kind === 'timer' ? (
                                        <Timer className="size-3.5" />
                                    ) : (
                                        <History className="size-3.5" />
                                    )}{' '}
                                    {m.body}
                                </p>
                            </div>
                        );
                    }

                    return (
                        <div
                            key={m.client_id ?? m.id}
                            id={`msg-${m.id}`}
                            className="rounded-xl transition-colors"
                        >
                            {newDay && (
                                <p className="py-3 text-center text-xs text-muted-foreground">
                                    {dayLabel(m.at)}
                                </p>
                            )}
                            {firstUnread.current === m.id && (
                                <div className="my-3 flex items-center gap-2 text-xs font-medium text-[#D45F54]">
                                    <span className="h-px flex-1 bg-[#F07569]/40" />{' '}
                                    New messages
                                    <span className="h-px flex-1 bg-[#F07569]/40" />
                                </div>
                            )}
                            <div
                                onTouchStart={(e) => {
                                    if (m.deleted || m.state) {
                                        return;
                                    }

                                    const t = e.touches[0];
                                    swipeStart.current = {
                                        x: t.clientX,
                                        y: t.clientY,
                                        horizontal: null,
                                        buzzed: false,
                                    };
                                }}
                                onTouchMove={(e) => {
                                    const st = swipeStart.current;

                                    if (!st) {
                                        return;
                                    }

                                    const t = e.touches[0];
                                    const dx = t.clientX - st.x;
                                    const dy = t.clientY - st.y;

                                    // Decide once: sideways (reply) or up/down (scrolling).
                                    if (
                                        st.horizontal === null &&
                                        (Math.abs(dx) > 8 || Math.abs(dy) > 8)
                                    ) {
                                        st.horizontal =
                                            dx > 0 &&
                                            Math.abs(dx) > Math.abs(dy) * 1.5;
                                    }

                                    if (!st.horizontal) {
                                        return;
                                    }

                                    if (pressTimer.current) {
                                        window.clearTimeout(pressTimer.current);
                                    }

                                    const pull = Math.min(90, Math.max(0, dx));

                                    if (pull >= SWIPE_REPLY && !st.buzzed) {
                                        st.buzzed = true;
                                        navigator.vibrate?.(12);
                                    }

                                    setSwipe({ id: m.id, dx: pull });
                                }}
                                onTouchEnd={() => {
                                    const done =
                                        swipe?.id === m.id &&
                                        swipe.dx >= SWIPE_REPLY;
                                    swipeStart.current = null;
                                    setSwipe(null);

                                    if (done) {
                                        setEditing(null);
                                        setReplyTo(m);
                                        input.current?.focus();
                                    }
                                }}
                                onTouchCancel={() => {
                                    swipeStart.current = null;
                                    setSwipe(null);
                                }}
                                style={{
                                    transform:
                                        swipe?.id === m.id
                                            ? `translateX(${swipe.dx}px)`
                                            : undefined,
                                    transition:
                                        swipe?.id === m.id
                                            ? 'none'
                                            : 'transform 200ms ease-out',
                                }}
                                className={cn(
                                    'group relative flex touch-pan-y items-end gap-1',
                                    mine ? 'justify-end' : 'justify-start',
                                    !sameSender && 'pt-2',
                                )}
                            >
                                {swipe?.id === m.id && (
                                    <span
                                        className="pointer-events-none absolute top-1/2 -left-9 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-muted text-muted-foreground"
                                        style={{
                                            opacity: Math.min(
                                                1,
                                                swipe.dx / SWIPE_REPLY,
                                            ),
                                            transform: `translateY(-50%) scale(${swipe.dx >= SWIPE_REPLY ? 1.15 : 0.85})`,
                                        }}
                                    >
                                        <CornerUpLeft className="size-4" />
                                    </span>
                                )}
                                {mine && !m.deleted && !m.state && (
                                    <MessageMenuButton
                                        onOpen={() => setMenuFor(m.id)}
                                    />
                                )}
                                <DropdownMenu
                                    open={menuFor === m.id}
                                    onOpenChange={(v) =>
                                        setMenuFor(v ? m.id : null)
                                    }
                                >
                                    <DropdownMenuTrigger asChild>
                                        <div
                                            // Long-press (phones) or right-click (computers) for the menu.
                                            onPointerDown={(e) => {
                                                e.preventDefault();

                                                if (
                                                    e.pointerType === 'touch' &&
                                                    !m.deleted &&
                                                    !m.state
                                                ) {
                                                    pressTimer.current =
                                                        window.setTimeout(
                                                            () =>
                                                                setMenuFor(
                                                                    m.id,
                                                                ),
                                                            450,
                                                        );
                                                }
                                            }}
                                            onPointerUp={() =>
                                                pressTimer.current &&
                                                window.clearTimeout(
                                                    pressTimer.current,
                                                )
                                            }
                                            onPointerLeave={() =>
                                                pressTimer.current &&
                                                window.clearTimeout(
                                                    pressTimer.current,
                                                )
                                            }
                                            onPointerMove={() =>
                                                pressTimer.current &&
                                                window.clearTimeout(
                                                    pressTimer.current,
                                                )
                                            }
                                            onContextMenu={(e) => {
                                                e.preventDefault();

                                                if (!m.deleted && !m.state) {
                                                    setMenuFor(m.id);
                                                }
                                            }}
                                            className={cn(
                                                'max-w-[85%] cursor-default rounded-2xl px-3 py-2 text-sm select-none sm:max-w-[70%]',
                                                mine
                                                    ? 'rounded-br-md bg-[#F07569] text-white dark:bg-[#C9584D]'
                                                    : 'rounded-bl-md bg-muted',
                                                m.deleted &&
                                                    'bg-transparent text-muted-foreground ring-1 ring-border',
                                                m.state === 'failed' &&
                                                    'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
                                            )}
                                        >
                                            {!mine && multi && !sameSender && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        m.user_id &&
                                                        setProfileId(m.user_id)
                                                    }
                                                    className="mb-0.5 block text-left text-xs font-semibold opacity-80 hover:underline"
                                                >
                                                    {names[m.user_id ?? 0] ??
                                                        m.user_name}
                                                    {badgesOf(m.user_id) && (
                                                        <span className="ml-1 font-normal">
                                                            {badgesOf(
                                                                m.user_id,
                                                            )}
                                                        </span>
                                                    )}
                                                </button>
                                            )}
                                            {m.reply_to_id !== null &&
                                                !m.deleted &&
                                                (() => {
                                                    const q = quoteText(m);

                                                    return (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                m.reply_to_id &&
                                                                jumpTo(
                                                                    m.reply_to_id,
                                                                )
                                                            }
                                                            className={cn(
                                                                'mb-1 block w-full rounded-lg border-l-4 px-2 py-1 text-left text-xs',
                                                                mine
                                                                    ? 'border-white/70 bg-white/15'
                                                                    : 'border-[#F07569] bg-background/60',
                                                            )}
                                                        >
                                                            {q.name && (
                                                                <span className="block font-semibold">
                                                                    {q.name}
                                                                </span>
                                                            )}
                                                            <span className="line-clamp-2 opacity-90">
                                                                {q.text}
                                                            </span>
                                                        </button>
                                                    );
                                                })()}
                                            {m.deleted ? (
                                                <p className="italic">
                                                    {mine
                                                        ? 'You deleted this message'
                                                        : 'This message was deleted'}
                                                </p>
                                            ) : m.cipher && body === null ? (
                                                <p className="flex items-center gap-1 italic opacity-80">
                                                    <Lock className="size-3.5" />
                                                    {unreadable[m.id]
                                                        ? 'Not unlocked on this device yet. It arrives once one of your other devices (or theirs) is online.'
                                                        : 'Decrypting…'}
                                                </p>
                                            ) : m.kind === 'game' &&
                                              m.meta &&
                                              (m.meta as { game?: string })
                                                  .game === 'likely' ? (
                                                <LikelyCard
                                                    state={
                                                        m.meta as unknown as LikelyState
                                                    }
                                                    conversationId={open.id}
                                                    messageId={m.id}
                                                    meId={me.id}
                                                    names={names}
                                                    onUpdate={(x) => {
                                                        const msg =
                                                            x as ChatMessage;

                                                        if (
                                                            messages.some(
                                                                (y) =>
                                                                    y.id ===
                                                                    msg.id,
                                                            )
                                                        ) {
                                                            replace(msg);
                                                        } else {
                                                            add([msg]);
                                                        }
                                                    }}
                                                />
                                            ) : m.kind === 'game' && m.meta ? (
                                                <GameCard
                                                    state={
                                                        m.meta as unknown as GameState
                                                    }
                                                    conversationId={open.id}
                                                    messageId={m.id}
                                                    meId={me.id}
                                                    names={names}
                                                    onUpdate={(x) => {
                                                        const msg =
                                                            x as ChatMessage;

                                                        if (
                                                            messages.some(
                                                                (y) =>
                                                                    y.id ===
                                                                    msg.id,
                                                            )
                                                        ) {
                                                            replace(msg);
                                                        } else {
                                                            add([msg]);
                                                        }
                                                    }}
                                                />
                                            ) : m.kind === 'task' && m.meta ? (
                                                (() => {
                                                    const task =
                                                        parseTask(body);

                                                    return task ? (
                                                        <TaskCard
                                                            payload={task}
                                                            state={
                                                                m.meta as unknown as TaskState
                                                            }
                                                            conversationId={
                                                                open.id
                                                            }
                                                            messageId={m.id}
                                                            meId={me.id}
                                                            names={names}
                                                            onUpdate={(x) =>
                                                                replace(
                                                                    x as ChatMessage,
                                                                )
                                                            }
                                                        />
                                                    ) : (
                                                        <p className="italic opacity-80">
                                                            📋 Task
                                                        </p>
                                                    );
                                                })()
                                            ) : m.kind === 'contact' ? (
                                                (() => {
                                                    const card =
                                                        parseContact(body);

                                                    return card ? (
                                                        <ContactCard
                                                            payload={card}
                                                            mine={mine}
                                                        />
                                                    ) : (
                                                        <p className="italic opacity-80">
                                                            👤 Contact
                                                        </p>
                                                    );
                                                })()
                                            ) : m.kind === 'location' ? (
                                                (() => {
                                                    const loc =
                                                        parseLocation(body);

                                                    return loc ? (
                                                        <LocationCard
                                                            payload={loc}
                                                            mine={mine}
                                                        />
                                                    ) : (
                                                        <p className="italic opacity-80">
                                                            📍 Location
                                                        </p>
                                                    );
                                                })()
                                            ) : m.kind === 'voice' ||
                                              m.kind === 'file' ? (
                                                (() => {
                                                    const payload =
                                                        parsePayload(body);

                                                    return payload ? (
                                                        <AttachmentView
                                                            payload={payload}
                                                            conversationId={
                                                                open.id
                                                            }
                                                            messageId={m.id}
                                                            localKey={
                                                                m.state
                                                                    ? m.client_id
                                                                    : null
                                                            }
                                                            mine={mine}
                                                        />
                                                    ) : (
                                                        <p className="italic opacity-80">
                                                            {m.kind === 'voice'
                                                                ? '🎤 Voice message'
                                                                : '📎 File'}
                                                        </p>
                                                    );
                                                })()
                                            ) : (
                                                <p className="break-words whitespace-pre-wrap select-text">
                                                    <Linkified
                                                        text={body ?? ''}
                                                    />
                                                </p>
                                            )}
                                            <p className="mt-0.5 flex items-center justify-end gap-1 text-[10px] opacity-70">
                                                {m.expires_at && !m.deleted && (
                                                    <span
                                                        className="flex items-center gap-0.5"
                                                        title="Disappears"
                                                    >
                                                        <Timer className="size-3" />
                                                        {timeLeft(m.expires_at)}
                                                    </span>
                                                )}
                                                {m.edited && !m.deleted && (
                                                    <span>edited</span>
                                                )}
                                                {new Date(
                                                    m.at,
                                                ).toLocaleTimeString(
                                                    undefined,
                                                    {
                                                        hour: 'numeric',
                                                        minute: '2-digit',
                                                    },
                                                )}
                                                {mine &&
                                                    m.state === 'sending' && (
                                                        <Loader2 className="size-3 animate-spin" />
                                                    )}
                                                {mine &&
                                                    !notes &&
                                                    !m.state &&
                                                    !m.deleted &&
                                                    (open.people.some(
                                                        (p) =>
                                                            p.id !== me.id &&
                                                            (reads[p.id] ??
                                                                0) >= m.id,
                                                    ) ? (
                                                        <CheckCheck className="size-3.5" />
                                                    ) : (
                                                        <Check className="size-3.5" />
                                                    ))}
                                            </p>
                                        </div>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent
                                        align={mine ? 'end' : 'start'}
                                        className="w-56"
                                    >
                                        <div className="flex justify-between px-1 py-1">
                                            {reactions.map((r) => (
                                                <button
                                                    key={r}
                                                    type="button"
                                                    onClick={() => {
                                                        setMenuFor(null);
                                                        void react(m, r);
                                                    }}
                                                    className={cn(
                                                        'flex size-9 items-center justify-center rounded-full text-lg hover:bg-muted',
                                                        m.reactions.some(
                                                            (x) =>
                                                                x.emoji === r &&
                                                                x.users.includes(
                                                                    me.id,
                                                                ),
                                                        ) && 'bg-muted',
                                                    )}
                                                    aria-label={`React ${r}`}
                                                >
                                                    {r}
                                                </button>
                                            ))}
                                        </div>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                            onSelect={() => {
                                                setEditing(null);
                                                setReplyTo(m);
                                                input.current?.focus();
                                            }}
                                        >
                                            <CornerUpLeft /> Reply
                                        </DropdownMenuItem>
                                        {m.id > 0 && !m.deleted && (
                                            <>
                                                <DropdownMenuItem
                                                    onSelect={() =>
                                                        void togglePin(m)
                                                    }
                                                >
                                                    {pinned.includes(m.id) ? (
                                                        <>
                                                            <PinOff /> Unpin
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Pin /> Pin for
                                                            everyone
                                                        </>
                                                    )}
                                                </DropdownMenuItem>
                                                <DropdownMenuItem
                                                    onSelect={() =>
                                                        void toggleSave(m)
                                                    }
                                                >
                                                    {saved.has(m.id) ? (
                                                        <>
                                                            <BookmarkX /> Unsave
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Bookmark /> Save
                                                        </>
                                                    )}
                                                </DropdownMenuItem>
                                            </>
                                        )}
                                        {canChange(m) &&
                                            body !== null &&
                                            (!m.kind || m.kind === 'text') && (
                                                <DropdownMenuItem
                                                    onSelect={() => {
                                                        setReplyTo(null);
                                                        setEditing(m);
                                                        setText(body);
                                                        input.current?.focus();
                                                    }}
                                                >
                                                    <Pencil /> Edit
                                                </DropdownMenuItem>
                                            )}
                                        {body &&
                                            (!m.kind || m.kind === 'text') && (
                                                <DropdownMenuItem
                                                    onSelect={() =>
                                                        void navigator.clipboard
                                                            ?.writeText(body)
                                                            .then(() =>
                                                                toast.success(
                                                                    'Copied.',
                                                                ),
                                                            )
                                                    }
                                                >
                                                    <Copy /> Copy
                                                </DropdownMenuItem>
                                            )}
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                            onSelect={() =>
                                                void remove(m, 'me')
                                            }
                                        >
                                            <Trash2 /> Delete for me
                                        </DropdownMenuItem>
                                        {canChange(m) && (
                                            <DropdownMenuItem
                                                className="text-red-600 focus:text-red-600"
                                                onSelect={() => {
                                                    if (
                                                        confirm(
                                                            'Delete this message for everyone?',
                                                        )
                                                    ) {
                                                        void remove(
                                                            m,
                                                            'everyone',
                                                        );
                                                    }
                                                }}
                                            >
                                                <Trash2 /> Delete for everyone
                                            </DropdownMenuItem>
                                        )}
                                        {m.user_id === me.id &&
                                            m.kind === 'text' &&
                                            !canChange(m) && (
                                                <p className="px-2 py-1.5 text-xs text-muted-foreground">
                                                    Editing and deleting for
                                                    everyone is possible for{' '}
                                                    {changeMinutes} minutes.
                                                </p>
                                            )}
                                    </DropdownMenuContent>
                                </DropdownMenu>
                                {!mine && !m.deleted && !m.state && (
                                    <MessageMenuButton
                                        onOpen={() => setMenuFor(m.id)}
                                    />
                                )}
                            </div>
                            {m.reactions.length > 0 && !m.deleted && (
                                <div
                                    className={cn(
                                        '-mt-1 flex flex-wrap gap-1 px-2',
                                        mine ? 'justify-end' : 'justify-start',
                                    )}
                                >
                                    {m.reactions.map((r) => (
                                        <button
                                            key={r.emoji}
                                            type="button"
                                            onClick={() =>
                                                void react(m, r.emoji)
                                            }
                                            title={r.users
                                                .map((u) =>
                                                    u === me.id
                                                        ? 'You'
                                                        : (names[u] ?? ''),
                                                )
                                                .join(', ')}
                                            className={cn(
                                                'flex items-center gap-1 rounded-full border bg-background px-1.5 py-0.5 text-xs shadow-sm',
                                                r.users.includes(me.id) &&
                                                    'border-[#F07569]',
                                            )}
                                        >
                                            {r.emoji}
                                            {r.users.length > 1 && (
                                                <span className="tabular-nums">
                                                    {r.users.length}
                                                </span>
                                            )}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {m.state === 'failed' && (
                                <button
                                    type="button"
                                    onClick={() => retry(m)}
                                    className="ml-auto flex items-center gap-1 pt-0.5 text-xs text-red-600 dark:text-red-400"
                                >
                                    <AlertCircle className="size-3.5" /> Not
                                    sent. Tap to try again.
                                </button>
                            )}
                            {myLast?.id === m.id && seenBy.length > 0 && (
                                <p className="pt-0.5 text-right text-[11px] text-muted-foreground">
                                    {open.type !== 'team'
                                        ? 'Seen'
                                        : seenBy.length <= 3
                                          ? `Seen by ${seenBy.map((p) => p.name.split(' ')[0]).join(', ')}`
                                          : `Seen by ${seenBy.length}`}
                                </p>
                            )}
                        </div>
                    );
                })}
                {typingNames.length > 0 && (
                    <div className="flex items-center gap-2 pt-2 text-xs text-muted-foreground">
                        <span className="flex gap-0.5 rounded-full bg-muted px-3 py-2">
                            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
                            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
                            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
                        </span>
                        {typingNames.join(', ')}
                    </div>
                )}
            </div>

            {(replyTo || editing) && (
                <div className="flex items-center gap-2 border-t bg-muted/40 px-3 py-2 text-xs">
                    {editing ? (
                        <Pencil className="size-4 shrink-0" />
                    ) : (
                        <CornerUpLeft className="size-4 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                        <p className="font-semibold">
                            {editing
                                ? 'Editing message'
                                : `Replying to ${replyTo!.user_id === me.id ? 'yourself' : (names[replyTo!.user_id ?? 0] ?? replyTo!.user_name)}`}
                        </p>
                        <p className="truncate text-muted-foreground">
                            {textOf((editing ?? replyTo)!) ??
                                '🔒 Encrypted message'}
                        </p>
                    </div>
                    <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Cancel"
                        onClick={() => {
                            if (editing) {
                                setText('');
                            }

                            setEditing(null);
                            setReplyTo(null);
                        }}
                    >
                        <X />
                    </Button>
                </div>
            )}

            {recorder ? (
                <div className="flex items-center gap-2 border-t p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-10 shrink-0 rounded-full text-red-600"
                        aria-label="Delete recording"
                        onClick={() => {
                            recorder.cancel();
                            setRecorder(null);
                        }}
                    >
                        <Trash2 />
                    </Button>
                    <div className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl border bg-background px-3 py-2 text-sm">
                        <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-red-600" />
                        <span className="tabular-nums">
                            {Math.floor(recorder.elapsed() / 60)}:
                            {String(
                                Math.floor(recorder.elapsed() % 60),
                            ).padStart(2, '0')}
                        </span>
                        <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                            <span
                                className="block h-full rounded-full bg-[#F07569] transition-[width] duration-150"
                                style={{
                                    width: `${Math.round(Math.max(0.04, recorder.level()) * 100)}%`,
                                }}
                            />
                        </span>
                        <span className="hidden text-xs text-muted-foreground sm:inline">
                            Recording…
                        </span>
                    </div>
                    <Button
                        type="button"
                        size="icon"
                        className="size-10 shrink-0 rounded-full bg-[#F07569] text-white hover:bg-[#D45F54]"
                        aria-label="Send voice note"
                        onClick={() => void finishVoice()}
                    >
                        <SendHorizontal />
                    </Button>
                </div>
            ) : (
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        send();
                    }}
                    className="flex items-end gap-2 border-t p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
                >
                    {!editing && (
                        <>
                            <input
                                ref={filePicker}
                                type="file"
                                multiple
                                className="hidden"
                                onChange={(e) => {
                                    void pickFiles(e.target.files);
                                    e.target.value = '';
                                }}
                            />
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="size-10 shrink-0 rounded-full"
                                        aria-label="Attach"
                                    >
                                        <Paperclip />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start" side="top">
                                    <DropdownMenuItem
                                        onSelect={() =>
                                            filePicker.current?.click()
                                        }
                                    >
                                        <ImageIcon /> Photo, video or file
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        onSelect={() => void sendLocation()}
                                    >
                                        <MapPin /> Location
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        onSelect={() => setContactOpen(true)}
                                    >
                                        <Contact2 /> Contact
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        onSelect={() => setTaskOpen(true)}
                                    >
                                        <ListTodo /> Task
                                    </DropdownMenuItem>
                                    {!notes && (
                                        <>
                                            <DropdownMenuSeparator />
                                            <DropdownMenuItem
                                                onSelect={() =>
                                                    void newGame('connect4')
                                                }
                                            >
                                                <Gamepad2 /> Connect 4
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                onSelect={() =>
                                                    void newGame('tictactoe')
                                                }
                                            >
                                                <Gamepad2 /> Tic-tac-toe
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                onSelect={() =>
                                                    void newGame('likely')
                                                }
                                            >
                                                <Gamepad2 /> Who’s most likely
                                                to…
                                            </DropdownMenuItem>
                                        </>
                                    )}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </>
                    )}
                    <textarea
                        ref={input}
                        value={text}
                        rows={1}
                        onChange={(e) => {
                            setText(e.target.value);

                            if (!editing) {
                                whisper(e.target.value.trim() !== '');
                            }

                            e.target.style.height = 'auto';
                            e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
                        }}
                        onKeyDown={(e) => {
                            // Computers: Enter sends, Shift+Enter adds a line. Phones and tablets:
                            // Enter adds a line (the Send button sends).
                            if (
                                e.key === 'Enter' &&
                                !e.shiftKey &&
                                !e.nativeEvent.isComposing &&
                                !/Android|iPhone|iPad|iPod|Mobile/i.test(
                                    navigator.userAgent,
                                )
                            ) {
                                e.preventDefault();
                                send();
                            }

                            if (e.key === 'Escape') {
                                setReplyTo(null);

                                if (editing) {
                                    setEditing(null);
                                    setText('');
                                }
                            }
                        }}
                        placeholder={
                            secure
                                ? 'Secure message'
                                : notes
                                  ? 'Note'
                                  : 'Message'
                        }
                        maxLength={4000}
                        className="max-h-40 min-h-10 flex-1 resize-none rounded-2xl border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    {!text.trim() && !editing ? (
                        <Button
                            type="button"
                            size="icon"
                            className="size-10 shrink-0 rounded-full bg-[#F07569] text-white hover:bg-[#D45F54]"
                            aria-label="Record a voice note"
                            onClick={() => void startVoice()}
                        >
                            <Mic />
                        </Button>
                    ) : (
                        <Button
                            type="submit"
                            size="icon"
                            className="size-10 shrink-0 rounded-full bg-[#F07569] text-white hover:bg-[#D45F54]"
                            disabled={!text.trim()}
                            aria-label={editing ? 'Save' : 'Send'}
                        >
                            {editing ? <Check /> : <SendHorizontal />}
                        </Button>
                    )}
                </form>
            )}

            <Dialog open={membersOpen} onOpenChange={setMembersOpen}>
                <DialogContent className="max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Members</DialogTitle>
                        <DialogDescription>
                            Messages are end-to-end encrypted. People who joined
                            later see messages from then on; share the earlier
                            ones with them here.
                        </DialogDescription>
                    </DialogHeader>
                    <ul className="max-h-[60vh] divide-y overflow-y-auto rounded-md border">
                        {open.people.map((p) => (
                            <li
                                key={p.id}
                                className="flex items-center gap-3 px-3 py-2.5 text-sm"
                            >
                                <button
                                    type="button"
                                    aria-label={`${p.name}’s profile`}
                                    onClick={() => setProfileId(p.id)}
                                    className="rounded-full"
                                >
                                    <ChatAvatar
                                        name={p.name}
                                        online={online.has(p.id)}
                                        className="size-8"
                                    />
                                </button>
                                <span className="min-w-0 flex-1 truncate">
                                    {p.id === me.id
                                        ? `${p.name} (you)`
                                        : p.name}
                                    {p.badges?.length ? (
                                        <span className="ml-1.5">
                                            {p.badges.join('')}
                                        </span>
                                    ) : null}
                                </span>
                                {withoutHistory.includes(p.id) &&
                                    !withoutHistory.includes(me.id) && (
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() =>
                                                void api(
                                                    `/chat/${open.id}/share-history/${p.id}`,
                                                    'POST',
                                                )
                                                    .then(() => {
                                                        setWithoutHistory((w) =>
                                                            w.filter(
                                                                (x) =>
                                                                    x !== p.id,
                                                            ),
                                                        );
                                                        toast.success(
                                                            `${p.name} will see the earlier messages once one of your devices is online.`,
                                                        );
                                                        // Re-lock the history for them right away.
                                                        void shareMissingKeys();
                                                    })
                                                    .catch(explain)
                                            }
                                        >
                                            <History /> Share history
                                        </Button>
                                    )}
                            </li>
                        ))}
                    </ul>
                </DialogContent>
            </Dialog>

            <Dialog open={codeOpen} onOpenChange={setCodeOpen}>
                <DialogContent className="max-w-sm">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <ShieldCheck className="size-5 text-emerald-600" />{' '}
                            Security code
                        </DialogTitle>
                        <DialogDescription>
                            Compare this with {open.title}’s screen, in person
                            or on a call. If it’s the same, this chat is only
                            between your devices and theirs.
                        </DialogDescription>
                    </DialogHeader>
                    <p className="rounded-lg bg-muted p-4 text-center font-mono text-lg tracking-wider">
                        {code ?? <Loader2 className="mx-auto animate-spin" />}
                    </p>
                    <p className="text-xs text-muted-foreground">
                        It changes when either of you uses a new phone or
                        computer for secure chats.
                    </p>
                </DialogContent>
            </Dialog>
        </>
    );
}

/** The ⋯ next to a message (computers: shows on hover; phones: long-press the message). */
function MessageMenuButton({ onOpen }: { onOpen: () => void }) {
    return (
        <button
            type="button"
            onClick={onOpen}
            aria-label="Message options"
            className="mb-1 hidden size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-muted focus:opacity-100 sm:flex"
        >
            <MoreHorizontal className="size-4" />
        </button>
    );
}

/** Groups: add people, rename, leave. */
function GroupDialogs({
    open,
    mode,
    onClose,
    everyone,
}: {
    open: OpenChat;
    mode: 'add' | 'rename' | 'leave' | null;
    onClose: () => void;
    everyone: { id: number; name: string }[];
}) {
    const [title, setTitle] = useState(open.title);
    const [picked, setPicked] = useState<Set<number>>(new Set());
    const inGroup = new Set(open.people.map((p) => p.id));
    const others = everyone.filter((p) => !inGroup.has(p.id));

    return (
        <Dialog open={mode !== null} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="max-w-sm">
                {mode === 'rename' && (
                    <form
                        className="space-y-3"
                        onSubmit={(e) => {
                            e.preventDefault();
                            router.patch(
                                `/chat/${open.id}/title`,
                                { title },
                                { preserveScroll: true, onSuccess: onClose },
                            );
                        }}
                    >
                        <DialogHeader>
                            <DialogTitle>Rename group</DialogTitle>
                        </DialogHeader>
                        <Input
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            maxLength={80}
                            required
                            aria-label="Group name"
                        />
                        <div className="flex justify-end gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={onClose}
                            >
                                Cancel
                            </Button>
                            <Button type="submit">Save</Button>
                        </div>
                    </form>
                )}
                {mode === 'add' && (
                    <div className="space-y-3">
                        <DialogHeader>
                            <DialogTitle>Add people</DialogTitle>
                            <DialogDescription>
                                They see messages from now on. Anyone in the
                                group can share the earlier ones.
                            </DialogDescription>
                        </DialogHeader>
                        {others.length ? (
                            <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
                                {others.map((p) => (
                                    <li key={p.id}>
                                        <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/60">
                                            <input
                                                type="checkbox"
                                                className="size-4 accent-[#F07569]"
                                                checked={picked.has(p.id)}
                                                onChange={(e) =>
                                                    setPicked((s) => {
                                                        const n = new Set(s);

                                                        if (e.target.checked) {
                                                            n.add(p.id);
                                                        } else {
                                                            n.delete(p.id);
                                                        }

                                                        return n;
                                                    })
                                                }
                                            />
                                            {p.name}
                                        </label>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                Everyone is already in this group.
                            </p>
                        )}
                        <div className="flex justify-end gap-2">
                            <Button variant="outline" onClick={onClose}>
                                Cancel
                            </Button>
                            <Button
                                disabled={!picked.size}
                                onClick={() =>
                                    router.post(
                                        `/chat/${open.id}/members`,
                                        { members: [...picked] },
                                        {
                                            preserveScroll: true,
                                            onSuccess: () => {
                                                setPicked(new Set());
                                                onClose();
                                            },
                                        },
                                    )
                                }
                            >
                                <UserPlus /> Add {picked.size || ''}
                            </Button>
                        </div>
                    </div>
                )}
                {mode === 'leave' && (
                    <div className="space-y-3">
                        <DialogHeader>
                            <DialogTitle>Leave “{open.title}”?</DialogTitle>
                            <DialogDescription>
                                You won’t get its messages any more. Someone in
                                the group can add you back.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="flex justify-end gap-2">
                            <Button variant="outline" onClick={onClose}>
                                Stay
                            </Button>
                            <Button
                                variant="destructive"
                                onClick={() =>
                                    router.post(`/chat/${open.id}/leave`)
                                }
                            >
                                <LogOut /> Leave
                            </Button>
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
