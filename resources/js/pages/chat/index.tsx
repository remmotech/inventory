import { Head, Link, router } from '@inertiajs/react';
import {
    Bookmark,
    Contact,
    Lock,
    MessageSquarePlus,
    MessagesSquare,
    Phone,
    PhoneIncoming,
    PhoneMissed,
    PhoneOutgoing,
    Search,
    Users,
    Video,
} from 'lucide-react';
import { startCall } from '@/lib/calls';
import { toast } from 'sonner';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ChatAvatar, Conversation } from '@/components/chat/conversation';
import type { OpenChat } from '@/components/chat/conversation';
import { openChat, useChatEvents, useOnline } from '@/lib/chat-live';
import type { ChatEvent } from '@/lib/chat-live';
import { FullScreenCallsTip } from '@/components/call/full-screen-tip';
import { ContactsList } from '@/components/chat/contacts-list';
import { decrypt } from '@/lib/e2e';
import type { Cipher } from '@/lib/e2e';
import { echoConnected } from '@/lib/echo';
import { cn } from '@/lib/utils';
import { lastSeen } from '@/lib/when';

type Person = {
    id: number;
    name: string;
    last_seen_at: string | null;
    direct_id?: number | null;
};

type Summary = {
    id: number;
    type: 'team' | 'direct' | 'secure' | 'notes' | 'group';
    title: string;
    other: Person | null;
    members: number;
    ttl_seconds: number | null;
    last: {
        body: string;
        user_name: string;
        user_id?: number | null;
        /** End-to-end: the preview is read on this device. */
        cipher?: Cipher | null;
        mine: boolean;
        at: string | null;
    } | null;
    last_at: string | null;
    unread: number;
};

type Open = OpenChat;

type CallRow = {
    id: number;
    conversation_id: number;
    other: { id: number | null; name: string };
    media: 'audio' | 'video';
    outgoing: boolean;
    outcome: 'ended' | 'missed' | 'declined' | 'busy';
    seconds: number;
    at: string | null;
};

type Props = {
    me: { id: number; name: string };
    conversations: Summary[];
    calls: CallRow[];
    people: Person[];
    teamId: number;
    timers: number[];
    changeMinutes: number;
    reactions: string[];
    open: Open | null;
};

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

/** Shown in the list instead of decrypting (the details stay encrypted). */
const KIND_LABELS: Partial<Record<string, string>> = {
    voice: '🎤 Voice message',
    file: '📎 File',
    location: '📍 Location',
    contact: '👤 Contact',
    task: '📋 Task',
    game: '🎮 Game',
};

function callLength(s: number) {
    return s >= 3600
        ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
        : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Calls tab: recent calls, with call back (voice or video). */
function CallsList({ calls }: { calls: CallRow[] }) {
    if (!calls.length) {
        return (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted-foreground">
                <Phone className="size-8 opacity-40" />
                No calls yet. Call someone from their chat.
            </div>
        );
    }

    const callBack = (c: CallRow, media: 'audio' | 'video') => {
        if (!c.other.id) {
            return;
        }

        void startCall(
            c.conversation_id,
            { id: c.other.id, name: c.other.name },
            media,
        ).catch((e: unknown) =>
            toast.error(
                e instanceof Error ? e.message : 'The call didn’t start.',
            ),
        );
    };

    return (
        <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
            {calls.map((c) => {
                const missed =
                    !c.outgoing &&
                    (c.outcome === 'missed' || c.outcome === 'busy');
                const Icon = missed
                    ? PhoneMissed
                    : c.outgoing
                      ? PhoneOutgoing
                      : PhoneIncoming;
                const what = c.outgoing
                    ? c.outcome === 'ended'
                        ? 'Outgoing'
                        : c.outcome === 'declined'
                          ? 'Declined'
                          : 'No answer'
                    : c.outcome === 'ended'
                      ? 'Incoming'
                      : c.outcome === 'declined'
                        ? 'You declined'
                        : 'Missed';

                return (
                    <li
                        key={c.id}
                        className="flex items-center gap-3 px-3 py-2.5"
                    >
                        <Link
                            href={`/chat/${c.conversation_id}`}
                            className="flex min-w-0 flex-1 items-center gap-3"
                        >
                            <ChatAvatar name={c.other.name} type="direct" />
                            <div className="min-w-0 flex-1">
                                <p
                                    className={cn(
                                        'truncate text-sm font-medium',
                                        missed && 'text-red-600',
                                    )}
                                >
                                    {c.other.name}
                                </p>
                                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                                    <Icon
                                        className={cn(
                                            'size-3.5',
                                            missed && 'text-red-600',
                                        )}
                                    />
                                    {c.media === 'video' && (
                                        <Video className="size-3.5" />
                                    )}
                                    {what}
                                    {c.outcome === 'ended' &&
                                        c.seconds > 0 &&
                                        ` · ${callLength(c.seconds)}`}
                                    {' · '}
                                    {shortTime(c.at)}
                                </p>
                            </div>
                        </Link>
                        {c.other.id && (
                            <>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Voice call"
                                    onClick={() => callBack(c, 'audio')}
                                >
                                    <Phone />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Video call"
                                    onClick={() => callBack(c, 'video')}
                                >
                                    <Video />
                                </Button>
                            </>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}

export default function ChatPage({
    me,
    conversations,
    calls,
    people,
    teamId,
    timers,
    changeMinutes,
    reactions,
    open,
}: Props) {
    const [list, setList] = useState<Summary[]>(conversations);
    const [tab, setTab] = useState<'chats' | 'calls' | 'contacts'>(() => {
        const t =
            typeof window !== 'undefined'
                ? new URLSearchParams(window.location.search).get('tab')
                : null;

        return t === 'calls' || t === 'contacts' ? t : 'chats';
    });
    const missedCalls = calls.filter(
        (c) =>
            !c.outgoing &&
            (c.outcome === 'missed' || c.outcome === 'busy') &&
            c.at &&
            Date.now() - new Date(c.at).getTime() < 86_400_000,
    ).length;

    // A call just ended (a call note arrived): refresh the Calls tab.
    useChatEvents(
        useCallback((e: ChatEvent) => {
            if (
                e.kind === 'message' &&
                (e.message.kind === 'call' || e.message.kind === 'missed_call')
            ) {
                router.reload({ only: ['calls'] });
            }
        }, []),
    );
    // Previews of end-to-end messages, read on this device (secure chats: never).
    const [previews, setPreviews] = useState<Record<string, string>>({});

    useEffect(() => {
        let cancelled = false;

        void (async () => {
            for (const c of list) {
                const key = `${c.id}:${c.last?.at ?? ''}`;

                if (
                    !c.last?.cipher ||
                    c.type === 'secure' ||
                    previews[key] !== undefined
                ) {
                    continue;
                }

                const text = await decrypt(
                    c.id,
                    c.last.user_id ?? null,
                    c.last.cipher,
                ).catch(() => '🔒 Message');

                if (!cancelled) {
                    setPreviews((p) => ({ ...p, [key]: text }));
                }
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [list, previews]);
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
                                      body:
                                          KIND_LABELS[m.kind] ??
                                          (m.cipher ? '🔒 Message' : m.body),
                                      cipher: KIND_LABELS[m.kind]
                                          ? null
                                          : m.cipher,
                                      user_id: m.user_id,
                                      user_name: m.user_name,
                                      mine: m.user_id === me.id,
                                      at: m.at,
                                  },
                                  last_at: m.at,
                                  unread:
                                      m.user_id !== me.id &&
                                      m.kind === 'text' &&
                                      openChat.id !== c.id
                                          ? c.unread + 1
                                          : c.unread,
                              }
                            : c,
                    )
                    .sort((a, b) => {
                        // Team chat first, then my notes, then the most recent.
                        const rank = (c: Summary) =>
                            c.type === 'team' ? 0 : c.type === 'notes' ? 1 : 2;

                        return (
                            rank(a) - rank(b) ||
                            (b.last_at ?? '').localeCompare(a.last_at ?? '')
                        );
                    });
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
            <div className="flex h-[calc(100dvh-4rem-var(--call-bar,0px))] min-h-0 w-full">
                {/* The list of chats (on phones: only when no chat is open). */}
                <aside
                    className={cn(
                        'flex min-h-0 w-full flex-col border-r lg:w-80 lg:shrink-0',
                        open && 'hidden lg:flex',
                    )}
                >
                    <div className="flex items-center justify-between gap-2 border-b p-3">
                        <h1 className="text-lg font-semibold">Chat</h1>
                        <Link
                            href="/chat/saved"
                            className="ml-auto flex size-10 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                            aria-label="Saved messages"
                            title="Saved messages"
                        >
                            <Bookmark className="size-5" />
                        </Link>
                        <Button
                            size="icon"
                            variant="ghost"
                            className="size-10 rounded-full text-[#F07569] hover:text-[#D45F54]"
                            onClick={() => setPicking(true)}
                            aria-label="New chat"
                            title="New chat"
                        >
                            <MessageSquarePlus className="size-5" />
                        </Button>
                    </div>
                    <FullScreenCallsTip />
                    <div className="grid grid-cols-3 border-b p-1.5 text-sm">
                        {(['chats', 'calls', 'contacts'] as const).map((t) => (
                            <button
                                key={t}
                                type="button"
                                onClick={() => setTab(t)}
                                className={cn(
                                    'flex items-center justify-center gap-1.5 rounded-md py-1.5 font-medium transition',
                                    tab === t
                                        ? 'bg-muted text-foreground'
                                        : 'text-muted-foreground hover:text-foreground',
                                )}
                            >
                                {t === 'chats' ? (
                                    <MessagesSquare className="size-4" />
                                ) : t === 'calls' ? (
                                    <Phone className="size-4" />
                                ) : (
                                    <Contact className="size-4" />
                                )}
                                {t === 'chats'
                                    ? 'Chats'
                                    : t === 'calls'
                                      ? 'Calls'
                                      : 'Contacts'}
                                {t === 'calls' && missedCalls > 0 && (
                                    <span className="rounded-full bg-red-600 px-1.5 text-[11px] leading-4 text-white">
                                        {missedCalls}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                    {tab === 'calls' && <CallsList calls={calls} />}
                    {tab === 'contacts' && (
                        <ContactsList
                            people={people.map((x) => ({
                                ...x,
                                direct_id: x.direct_id ?? null,
                            }))}
                        />
                    )}
                    <ul
                        className={cn(
                            'min-h-0 flex-1 divide-y overflow-y-auto',
                            tab !== 'chats' && 'hidden',
                        )}
                    >
                        {[
                            ...list.filter((c) => c.type !== 'secure'),
                            ...list.filter((c) => c.type === 'secure'),
                        ].map((c, i, all) => {
                            // Secure chats: their own section at the bottom.
                            const header =
                                c.type === 'secure' &&
                                (i === 0 || all[i - 1].type !== 'secure');
                            const isOnline = c.other
                                ? online.has(c.other.id)
                                : false;

                            return (
                                <Fragment key={c.id}>
                                    {header && (
                                        <li className="flex items-center gap-1.5 bg-muted/50 px-3 py-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                                            <Lock className="size-3" /> Secure
                                            chats
                                        </li>
                                    )}
                                    <li>
                                        <Link
                                            href={`/chat/${c.id}`}
                                            preserveScroll
                                            onClick={() => opened(c.id)}
                                            className={cn(
                                                'flex items-center gap-3 px-3 py-3 hover:bg-muted/60',
                                                open?.id === c.id && 'bg-muted',
                                            )}
                                        >
                                            <ChatAvatar
                                                name={c.title}
                                                type={c.type}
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
                                                            ? `${c.last.mine ? 'You' : c.type === 'team' || c.type === 'group' ? c.last.user_name : ''}${c.last.mine || c.type === 'team' || c.type === 'group' ? ': ' : ''}${
                                                                  c.last.cipher
                                                                      ? c.type ===
                                                                        'secure'
                                                                          ? '🔒 Encrypted message'
                                                                          : (previews[
                                                                                `${c.id}:${c.last.at ?? ''}`
                                                                            ] ??
                                                                            '🔒 Message')
                                                                      : c.last
                                                                            .body
                                                              }`
                                                            : c.type === 'team'
                                                              ? `Everyone · ${c.members} people`
                                                              : c.type ===
                                                                  'group'
                                                                ? `Group · ${c.members} people`
                                                                : c.type ===
                                                                    'secure'
                                                                  ? '🔒 Secure chat'
                                                                  : c.type ===
                                                                      'notes'
                                                                    ? 'Only you can see these'
                                                                    : 'No messages yet'}
                                                    </p>
                                                    {c.unread > 0 && (
                                                        <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#F07569] px-1.5 text-[11px] font-semibold text-white">
                                                            {c.unread > 99
                                                                ? '99+'
                                                                : c.unread}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </Link>
                                    </li>
                                </Fragment>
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
                            timers={timers}
                            changeMinutes={changeMinutes}
                            reactions={reactions}
                            onRead={() => opened(open.id)}
                            everyone={people}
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
    const [groupMode, setGroupMode] = useState(false);
    const [groupName, setGroupName] = useState('');
    const [members, setMembers] = useState<Set<number>>(new Set());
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
                    <DialogTitle>
                        {groupMode ? 'New group' : 'New message'}
                    </DialogTitle>
                </DialogHeader>
                {groupMode && (
                    <form
                        className="space-y-3"
                        onSubmit={(e) => {
                            e.preventDefault();
                            router.post(
                                '/chat/groups',
                                { title: groupName, members: [...members] },
                                {
                                    onSuccess: () => {
                                        onOpenChange(false);
                                        setGroupMode(false);
                                        setGroupName('');
                                        setMembers(new Set());
                                    },
                                },
                            );
                        }}
                    >
                        <Input
                            value={groupName}
                            onChange={(e) => setGroupName(e.target.value)}
                            placeholder="Group name, e.g. Field techs"
                            maxLength={80}
                            required
                            autoFocus
                            aria-label="Group name"
                        />
                        <ul className="max-h-[45vh] divide-y overflow-y-auto rounded-md border">
                            {people.map((p) => (
                                <li key={p.id}>
                                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/60">
                                        <input
                                            type="checkbox"
                                            className="size-4 accent-[#F07569]"
                                            checked={members.has(p.id)}
                                            onChange={(e) =>
                                                setMembers((m) => {
                                                    const n = new Set(m);

                                                    if (e.target.checked) {
                                                        n.add(p.id);
                                                    } else {
                                                        n.delete(p.id);
                                                    }

                                                    return n;
                                                })
                                            }
                                        />
                                        <ChatAvatar
                                            name={p.name}
                                            online={online.has(p.id)}
                                            className="size-8"
                                        />
                                        {p.name}
                                    </label>
                                </li>
                            ))}
                        </ul>
                        <div className="flex justify-between gap-2">
                            <Button
                                type="button"
                                variant="ghost"
                                onClick={() => setGroupMode(false)}
                            >
                                Back
                            </Button>
                            <Button
                                type="submit"
                                disabled={!members.size || !groupName.trim()}
                            >
                                <Users /> Make group ({members.size + 1})
                            </Button>
                        </div>
                    </form>
                )}
                <div className={cn('relative', groupMode && 'hidden')}>
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        placeholder="Search people"
                        className="pl-8"
                        autoFocus
                    />
                </div>
                <ul
                    className={cn(
                        'max-h-[60vh] divide-y overflow-y-auto rounded-md border',
                        groupMode && 'hidden',
                    )}
                >
                    {!q.trim() && (
                        <li>
                            <Link
                                href="/chat/notes"
                                onClick={() => onOpenChange(false)}
                                className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/60"
                            >
                                <ChatAvatar
                                    name="My notes"
                                    type="notes"
                                    className="size-9"
                                />
                                <div className="min-w-0">
                                    <p className="truncate text-sm font-medium">
                                        My notes
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        Message yourself: only you can see it
                                    </p>
                                </div>
                            </Link>
                        </li>
                    )}
                    {!q.trim() && (
                        <li>
                            <button
                                type="button"
                                onClick={() => setGroupMode(true)}
                                className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/60"
                            >
                                <ChatAvatar
                                    name="New group"
                                    type="group"
                                    className="size-9"
                                />
                                <div className="min-w-0">
                                    <p className="truncate text-sm font-medium">
                                        New group
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        A chat with a few people, with a name
                                    </p>
                                </div>
                            </button>
                        </li>
                    )}
                    {shown.map((p) => (
                        <li key={p.id} className="flex items-center gap-1 pr-2">
                            <Link
                                href={`/chat/with/${p.id}`}
                                onClick={() => onOpenChange(false)}
                                className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 hover:bg-muted/60"
                            >
                                <ChatAvatar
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
                            <Button
                                size="sm"
                                variant="outline"
                                className="shrink-0 gap-1"
                                asChild
                                title="End-to-end encrypted; messages disappear"
                            >
                                <Link
                                    href={`/chat/secure/${p.id}`}
                                    onClick={() => onOpenChange(false)}
                                >
                                    <Lock className="size-3.5" /> Secure
                                </Link>
                            </Button>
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

ChatPage.layout = {
    breadcrumbs: [{ title: 'Chat', href: '/chat' }],
};
