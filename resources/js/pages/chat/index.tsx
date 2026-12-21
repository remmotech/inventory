import { Head, Link, router } from '@inertiajs/react';
import {
    AlertCircle,
    ArrowLeft,
    Check,
    CheckCheck,
    Loader2,
    MessageSquarePlus,
    MessagesSquare,
    Search,
    SendHorizontal,
    Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
    openChat,
    setChatUnread,
    useChatEvents,
    useOnline,
} from '@/lib/chat-live';
import type { ChatEvent, ChatMessage } from '@/lib/chat-live';
import { echo, echoConnected } from '@/lib/echo';
import { cn } from '@/lib/utils';
import { lastSeen } from '@/lib/when';

type Person = { id: number; name: string; last_seen_at: string | null };

type Summary = {
    id: number;
    type: 'team' | 'direct';
    title: string;
    other: Person | null;
    members: number;
    last: {
        body: string;
        user_name: string;
        mine: boolean;
        at: string | null;
    } | null;
    last_at: string | null;
    unread: number;
};

type Open = Summary & {
    messages: ChatMessage[];
    has_more: boolean;
    reads: Record<string, number>;
    people: { id: number; name: string }[];
};

type Props = {
    me: { id: number; name: string };
    conversations: Summary[];
    people: Person[];
    teamId: number;
    open: Open | null;
};

/** A message on screen: sent, or still on its way (or failed: tap to retry). */
type Shown = ChatMessage & { state?: 'sending' | 'failed' };

function xsrfToken(): string {
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);

    return match ? decodeURIComponent(match[1]) : '';
}

async function api<T>(
    url: string,
    method: 'GET' | 'POST' = 'GET',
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
                  method: 'POST',
                  credentials: 'same-origin',
                  headers,
                  body: JSON.stringify(body ?? {}),
              });

    if (!res.ok) {
        throw new Error(String(res.status));
    }

    return (await res.json()) as T;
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

function Avatar({
    name,
    team = false,
    online = false,
    className,
}: {
    name: string;
    team?: boolean;
    online?: boolean;
    className?: string;
}) {
    return (
        <span
            className={cn(
                'relative flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
                team
                    ? 'bg-[#F07569] text-white'
                    : 'bg-muted text-muted-foreground',
                className,
            )}
        >
            {team ? <Users className="size-5" /> : initials(name)}
            {online && (
                <span
                    className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-background bg-emerald-500"
                    title="Online"
                />
            )}
        </span>
    );
}

/** "14:05" today, "Mon" this week, "Dec 12" otherwise. */
function shortTime(iso: string | null): string {
    if (!iso) {
        return '';
    }

    const d = new Date(iso);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();

    if (sameDay) {
        return d.toLocaleTimeString(undefined, {
            hour: 'numeric',
            minute: '2-digit',
        });
    }

    if (now.getTime() - d.getTime() < 6 * 86_400_000) {
        return d.toLocaleDateString(undefined, { weekday: 'short' });
    }

    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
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

export default function ChatPage({
    me,
    conversations,
    people,
    teamId,
    open,
}: Props) {
    const [list, setList] = useState<Summary[]>(conversations);
    const [picking, setPicking] = useState(false);
    const online = useOnline();

    useEffect(() => setList(conversations), [conversations]);

    // New messages move their chat to the top (team chat stays first) and count as unread.
    const onEvent = useCallback(
        (e: ChatEvent) => {
            if (e.kind !== 'message') {
                return;
            }

            const m = e.message;
            setList((prev) => {
                if (!prev.some((c) => c.id === m.conversation_id)) {
                    // A chat this list doesn't have yet (someone messaged you first).
                    router.reload({ only: ['conversations'] });

                    return prev;
                }

                return prev
                    .map((c) =>
                        c.id === m.conversation_id
                            ? {
                                  ...c,
                                  last: {
                                      body: m.body,
                                      user_name: m.user_name,
                                      mine: m.user_id === me.id,
                                      at: m.at,
                                  },
                                  last_at: m.at,
                                  unread:
                                      m.user_id !== me.id &&
                                      openChat.id !== c.id
                                          ? c.unread + 1
                                          : c.unread,
                              }
                            : c,
                    )
                    .sort((a, b) =>
                        a.type === 'team'
                            ? -1
                            : b.type === 'team'
                              ? 1
                              : (b.last_at ?? '').localeCompare(
                                    a.last_at ?? '',
                                ),
                    );
            });
        },
        [me.id],
    );
    useChatEvents(onEvent);

    // No live connection: refresh the list now and then.
    useEffect(() => {
        const t = window.setInterval(() => {
            if (!echoConnected() && document.visibilityState === 'visible') {
                router.reload({ only: ['conversations', 'chatUnread'] });
            }
        }, 20_000);

        return () => window.clearInterval(t);
    }, []);

    const opened = (id: number) =>
        setList((prev) =>
            prev.map((c) => (c.id === id ? { ...c, unread: 0 } : c)),
        );

    return (
        <>
            <Head title={open ? open.title : 'Chat'} />
            <div className="flex h-[calc(100dvh-4rem)] min-h-0 w-full">
                {/* The list of chats (on phones: only when no chat is open). */}
                <aside
                    className={cn(
                        'flex min-h-0 w-full flex-col border-r lg:w-80 lg:shrink-0',
                        open && 'hidden lg:flex',
                    )}
                >
                    <div className="flex items-center justify-between gap-2 border-b p-3">
                        <h1 className="text-lg font-semibold">Chat</h1>
                        <Button size="sm" onClick={() => setPicking(true)}>
                            <MessageSquarePlus /> New message
                        </Button>
                    </div>
                    <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
                        {list.map((c) => {
                            const isOnline = c.other
                                ? online.has(c.other.id)
                                : false;

                            return (
                                <li key={c.id}>
                                    <Link
                                        href={`/chat/${c.id}`}
                                        preserveScroll
                                        onClick={() => opened(c.id)}
                                        className={cn(
                                            'flex items-center gap-3 px-3 py-3 hover:bg-muted/60',
                                            open?.id === c.id && 'bg-muted',
                                        )}
                                    >
                                        <Avatar
                                            name={c.title}
                                            team={c.type === 'team'}
                                            online={isOnline}
                                        />
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-baseline justify-between gap-2">
                                                <p
                                                    className={cn(
                                                        'truncate text-sm',
                                                        c.unread > 0
                                                            ? 'font-semibold'
                                                            : 'font-medium',
                                                    )}
                                                >
                                                    {c.title}
                                                </p>
                                                <span className="shrink-0 text-xs text-muted-foreground">
                                                    {shortTime(
                                                        c.last?.at ?? null,
                                                    )}
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between gap-2">
                                                <p className="truncate text-xs text-muted-foreground">
                                                    {c.last
                                                        ? `${c.last.mine ? 'You' : c.type === 'team' ? c.last.user_name : ''}${c.last.mine || c.type === 'team' ? ': ' : ''}${c.last.body}`
                                                        : c.type === 'team'
                                                          ? `Everyone · ${c.members} people`
                                                          : 'No messages yet'}
                                                </p>
                                                {c.unread > 0 && (
                                                    <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">
                                                        {c.unread > 99
                                                            ? '99+'
                                                            : c.unread}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </aside>

                {/* The open chat (wide screens: a hint when none is open). */}
                <section
                    className={cn(
                        'min-h-0 min-w-0 flex-1 flex-col',
                        open ? 'flex' : 'hidden lg:flex',
                    )}
                >
                    {open ? (
                        <Conversation
                            key={open.id}
                            me={me}
                            open={open}
                            onRead={() => opened(open.id)}
                        />
                    ) : (
                        <div className="m-auto max-w-xs space-y-3 p-6 text-center text-sm text-muted-foreground">
                            <MessagesSquare className="mx-auto size-10" />
                            <p>
                                Pick a chat on the left, or start one with{' '}
                                <strong>New message</strong>.
                            </p>
                            <Button variant="outline" asChild>
                                <Link href={`/chat/${teamId}`}>
                                    <Users /> Open the team chat
                                </Link>
                            </Button>
                        </div>
                    )}
                </section>
            </div>

            <PeoplePicker
                open={picking}
                onOpenChange={setPicking}
                people={people}
            />
        </>
    );
}

/** Start a direct chat: everyone, with who's online first. */
function PeoplePicker({
    open,
    onOpenChange,
    people,
}: {
    open: boolean;
    onOpenChange: (v: boolean) => void;
    people: Person[];
}) {
    const online = useOnline();
    const [q, setQ] = useState('');
    const shown = people
        .filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
        .sort(
            (a, b) =>
                Number(online.has(b.id)) - Number(online.has(a.id)) ||
                a.name.localeCompare(b.name),
        );

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>New message</DialogTitle>
                </DialogHeader>
                <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        placeholder="Search people"
                        className="pl-8"
                        autoFocus
                    />
                </div>
                <ul className="max-h-[60vh] divide-y overflow-y-auto rounded-md border">
                    {shown.map((p) => (
                        <li key={p.id}>
                            <Link
                                href={`/chat/with/${p.id}`}
                                onClick={() => onOpenChange(false)}
                                className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/60"
                            >
                                <Avatar
                                    name={p.name}
                                    online={online.has(p.id)}
                                    className="size-9"
                                />
                                <div className="min-w-0">
                                    <p className="truncate text-sm font-medium">
                                        {p.name}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {online.has(p.id)
                                            ? 'Online'
                                            : p.last_seen_at
                                              ? `Last seen ${lastSeen(p.last_seen_at)}`
                                              : 'Not seen yet'}
                                    </p>
                                </div>
                            </Link>
                        </li>
                    ))}
                    {shown.length === 0 && (
                        <li className="p-4 text-sm text-muted-foreground">
                            Nobody matches.
                        </li>
                    )}
                </ul>
            </DialogContent>
        </Dialog>
    );
}

function Conversation({
    me,
    open,
    onRead,
}: {
    me: { id: number; name: string };
    open: Open;
    onRead: () => void;
}) {
    const [messages, setMessages] = useState<Shown[]>(open.messages);
    const [hasMore, setHasMore] = useState(open.has_more);
    const [reads, setReads] = useState<Record<string, number>>(open.reads);
    const [typing, setTyping] = useState<
        Record<number, { name: string; until: number }>
    >({});
    const [text, setText] = useState('');
    const [loadingOlder, setLoadingOlder] = useState(false);
    const scroller = useRef<HTMLDivElement>(null);
    const nearBottom = useRef(true);
    const lastWhisper = useRef(0);
    const online = useOnline();
    const names = useMemo(
        () => Object.fromEntries(open.people.map((p) => [p.id, p.name])),
        [open.people],
    );

    const scrollToBottom = (smooth = false) =>
        requestAnimationFrame(() =>
            scroller.current?.scrollTo({
                top: scroller.current.scrollHeight,
                behavior: smooth ? 'smooth' : 'auto',
            }),
        );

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

    // Live: new messages and "seen" moves.
    const onEvent = useCallback(
        (e: ChatEvent) => {
            if (e.kind === 'message' && e.message.conversation_id === open.id) {
                add([e.message]);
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
        [open.id, me.id, add, markRead],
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

    // Typing dots fade if no news for 5 s.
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

    // No live connection: check for new messages every 5 s.
    useEffect(() => {
        const t = window.setInterval(() => {
            if (echoConnected() || document.visibilityState !== 'visible') {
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
        }, 5000);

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

    const deliver = async (body: string, clientId: string) => {
        try {
            const r = await api<{ message: ChatMessage }>(
                `/chat/${open.id}/messages`,
                'POST',
                { body, client_id: clientId },
            );
            add([r.message]);
        } catch {
            setMessages((prev) =>
                prev.map((m) =>
                    m.client_id === clientId ? { ...m, state: 'failed' } : m,
                ),
            );
        }
    };

    const send = () => {
        const body = text.trim();

        if (!body) {
            return;
        }

        const clientId = crypto.randomUUID();
        setText('');
        whisper(false);
        nearBottom.current = true;
        setMessages((prev) => [
            ...prev,
            {
                id: Number.MAX_SAFE_INTEGER,
                conversation_id: open.id,
                user_id: me.id,
                user_name: me.name,
                body,
                client_id: clientId,
                at: new Date().toISOString(),
                state: 'sending',
            },
        ]);
        scrollToBottom(true);
        void deliver(body, clientId);
    };

    const retry = (m: Shown) => {
        setMessages((prev) =>
            prev.map((x) =>
                x.client_id === m.client_id ? { ...x, state: 'sending' } : x,
            ),
        );
        void deliver(m.body, m.client_id ?? crypto.randomUUID());
    };

    // Who has seen my latest message.
    const myLast = [...messages]
        .reverse()
        .find((m) => m.user_id === me.id && !m.state);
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
                <Avatar
                    name={open.title}
                    team={open.type === 'team'}
                    online={otherOnline}
                    className="size-9"
                />
                <div className="min-w-0">
                    <p className="truncate font-medium">{open.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                        {typingNames.length > 0
                            ? `${typingNames.join(', ')} ${typingNames.length === 1 ? 'is' : 'are'} typing…`
                            : open.type === 'team'
                              ? `${open.members} people${onlineCount ? ` · ${onlineCount} online` : ''}`
                              : otherOnline
                                ? 'Online'
                                : open.other?.last_seen_at
                                  ? `Last seen ${lastSeen(open.other.last_seen_at)}`
                                  : 'Not seen yet'}
                    </p>
                </div>
            </header>

            <div
                ref={scroller}
                onScroll={(e) => {
                    const el = e.currentTarget;
                    nearBottom.current =
                        el.scrollHeight - el.scrollTop - el.clientHeight < 120;
                }}
                className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4"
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
                        {open.type === 'team'
                            ? 'Say hello to the team.'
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
                        prev?.user_id === m.user_id &&
                        new Date(m.at).getTime() - new Date(prev.at).getTime() <
                            5 * 60_000;

                    return (
                        <div key={m.client_id ?? m.id}>
                            {newDay && (
                                <p className="py-3 text-center text-xs text-muted-foreground">
                                    {dayLabel(m.at)}
                                </p>
                            )}
                            <div
                                className={cn(
                                    'flex',
                                    mine ? 'justify-end' : 'justify-start',
                                    !sameSender && 'pt-2',
                                )}
                            >
                                <div
                                    className={cn(
                                        'max-w-[85%] rounded-2xl px-3 py-2 text-sm sm:max-w-[70%]',
                                        mine
                                            ? 'rounded-br-md bg-primary text-primary-foreground'
                                            : 'rounded-bl-md bg-muted',
                                        m.state === 'failed' &&
                                            'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
                                    )}
                                >
                                    {!mine &&
                                        open.type === 'team' &&
                                        !sameSender && (
                                            <p className="mb-0.5 text-xs font-semibold opacity-80">
                                                {names[m.user_id ?? 0] ??
                                                    m.user_name}
                                            </p>
                                        )}
                                    <p className="break-words whitespace-pre-wrap">
                                        <Linkified text={m.body} />
                                    </p>
                                    <p
                                        className={cn(
                                            'mt-0.5 flex items-center justify-end gap-1 text-[10px] opacity-70',
                                        )}
                                    >
                                        {new Date(m.at).toLocaleTimeString(
                                            undefined,
                                            {
                                                hour: 'numeric',
                                                minute: '2-digit',
                                            },
                                        )}
                                        {mine && m.state === 'sending' && (
                                            <Loader2 className="size-3 animate-spin" />
                                        )}
                                        {mine && !m.state && (
                                            <>
                                                {open.people.some(
                                                    (p) =>
                                                        p.id !== me.id &&
                                                        (reads[p.id] ?? 0) >=
                                                            m.id,
                                                ) ? (
                                                    <CheckCheck className="size-3.5" />
                                                ) : (
                                                    <Check className="size-3.5" />
                                                )}
                                            </>
                                        )}
                                    </p>
                                </div>
                            </div>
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
                                    {open.type === 'direct'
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

            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    send();
                }}
                className="flex items-end gap-2 border-t p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
            >
                <textarea
                    value={text}
                    rows={1}
                    onChange={(e) => {
                        setText(e.target.value);
                        whisper(e.target.value.trim() !== '');
                        e.target.style.height = 'auto';
                        e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
                    }}
                    onKeyDown={(e) => {
                        // Enter sends on a keyboard; Shift+Enter (or a phone's Enter) adds a line.
                        if (
                            e.key === 'Enter' &&
                            !e.shiftKey &&
                            window.matchMedia('(pointer: fine)').matches
                        ) {
                            e.preventDefault();
                            send();
                        }
                    }}
                    placeholder="Message"
                    maxLength={4000}
                    className="max-h-40 min-h-10 flex-1 resize-none rounded-2xl border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <Button
                    type="submit"
                    size="icon"
                    className="size-10 shrink-0 rounded-full"
                    disabled={!text.trim()}
                    aria-label="Send"
                >
                    <SendHorizontal />
                </Button>
            </form>
        </>
    );
}

ChatPage.layout = {
    breadcrumbs: [{ title: 'Chat', href: '/chat' }],
};
