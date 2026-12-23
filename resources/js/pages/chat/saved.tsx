import { Head, Link, router } from '@inertiajs/react';
import { Bookmark, BookmarkX, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ChatAvatar } from '@/components/chat/conversation';
import { PageHeader, PageShell } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import type { ChatMessage } from '@/lib/chat-live';
import { decrypt } from '@/lib/e2e';

type Item = {
    message: ChatMessage;
    chat: {
        id: number;
        title: string;
        type: 'team' | 'direct' | 'secure' | 'notes' | 'group';
    };
    saved_at: string;
};

const KIND: Record<string, string> = {
    voice: '🎤 Voice message',
    file: '📎 File',
    location: '📍 Location',
    contact: '👤 Contact',
    task: '📋 Task',
    game: '🎮 Game',
};

/** Saved messages: what I bookmarked in any chat, read on this device. */
export default function SavedMessages({ items }: { items: Item[] }) {
    const [text, setText] = useState<Record<number, string>>({});

    useEffect(() => {
        let stop = false;

        void (async () => {
            for (const it of items) {
                const m = it.message;

                if (
                    !m.cipher ||
                    KIND[m.kind ?? ''] ||
                    text[m.id] !== undefined
                ) {
                    continue;
                }

                const t = await decrypt(
                    m.conversation_id,
                    m.user_id ?? null,
                    m.cipher,
                ).catch(() => '🔒 Can’t read this on this device');

                if (!stop) {
                    setText((p) => ({ ...p, [m.id]: t }));
                }
            }
        })();

        return () => {
            stop = true;
        };
    }, [items, text]);

    return (
        <>
            <Head title="Saved messages" />
            <PageShell className="max-w-2xl">
                <PageHeader
                    title="Saved messages"
                    description="Messages you saved from any chat. Only you see this list."
                />
                {items.length ? (
                    <ul className="space-y-2">
                        {items.map(({ message: m, chat, saved_at }) => (
                            <li
                                key={m.id}
                                className="flex items-start gap-3 rounded-xl border bg-card p-3 shadow-sm"
                            >
                                <ChatAvatar
                                    name={chat.title}
                                    type={chat.type}
                                    className="size-9"
                                />
                                <Link
                                    href={`/chat/${chat.id}?msg=${m.id}`}
                                    className="min-w-0 flex-1"
                                >
                                    <p className="flex items-center gap-1 text-xs text-muted-foreground">
                                        {chat.type === 'secure' && (
                                            <Lock className="size-3" />
                                        )}
                                        <span className="font-medium text-foreground">
                                            {chat.title}
                                        </span>
                                        {' · '}
                                        {m.user_name || 'Note'}
                                        {' · '}
                                        {new Date(m.at).toLocaleDateString([], {
                                            month: 'short',
                                            day: 'numeric',
                                        })}
                                    </p>
                                    <p className="mt-0.5 text-sm whitespace-pre-line">
                                        {KIND[m.kind ?? ''] ??
                                            (m.cipher
                                                ? (text[m.id] ?? '…')
                                                : m.body)}
                                    </p>
                                    <p className="mt-1 text-[11px] text-muted-foreground">
                                        Saved{' '}
                                        {new Date(saved_at).toLocaleDateString(
                                            [],
                                            { month: 'short', day: 'numeric' },
                                        )}
                                    </p>
                                </Link>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Unsave"
                                    title="Unsave"
                                    onClick={() =>
                                        void fetch(
                                            `/chat/${chat.id}/messages/${m.id}/save`,
                                            {
                                                method: 'POST',
                                                credentials: 'same-origin',
                                                headers: {
                                                    Accept: 'application/json',
                                                    'Content-Type':
                                                        'application/json',
                                                    'X-Requested-With':
                                                        'XMLHttpRequest',
                                                    'X-XSRF-TOKEN':
                                                        decodeURIComponent(
                                                            document.cookie.match(
                                                                /(?:^|;\s*)XSRF-TOKEN=([^;]+)/,
                                                            )?.[1] ?? '',
                                                        ),
                                                },
                                                body: JSON.stringify({
                                                    on: false,
                                                }),
                                            },
                                        ).then(() =>
                                            router.reload({ only: ['items'] }),
                                        )
                                    }
                                >
                                    <BookmarkX />
                                </Button>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <div className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">
                        <Bookmark className="mx-auto mb-2 size-8 opacity-40" />
                        Nothing saved yet. Hold a message (or tap ⋮) and choose
                        Save.
                    </div>
                )}
            </PageShell>
        </>
    );
}

SavedMessages.layout = {
    breadcrumbs: [
        { title: 'Chat', href: '/chat' },
        { title: 'Saved', href: '/chat/saved' },
    ],
};
