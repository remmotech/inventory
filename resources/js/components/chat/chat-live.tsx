import { router, usePage } from '@inertiajs/react';
import { useEffect } from 'react';
import { toast } from 'sonner';
import {
    chatUnread,
    emitChatEvent,
    markOnline,
    openChat,
    setChatUnread,
    setOnline,
} from '@/lib/chat-live';
import type { ChatMessage } from '@/lib/chat-live';
import { echo } from '@/lib/echo';

/**
 * Always on (in the app layout): listens for new chat messages and "seen" updates on this
 * person's own channel, keeps the unread badge right, shows a small note for a new message
 * when that chat isn't open, and tracks who's online.
 */
export function ChatLive() {
    const page = usePage<{
        auth?: { user?: { id: number } };
        chatUnread?: number;
    }>();
    const userId = page.props.auth?.user?.id;
    const fromServer = page.props.chatUnread;

    // The server's count on every page load is the truth.
    useEffect(() => {
        if (typeof fromServer === 'number') {
            setChatUnread(fromServer);
        }
    }, [fromServer]);

    useEffect(() => {
        const live = echo();

        if (!userId || !live) {
            return;
        }

        const own = live.private(`chat.user.${userId}`);
        own.listen(
            '.chat.message',
            (e: {
                message: ChatMessage;
                type: 'team' | 'direct' | 'secure';
            }) => {
                emitChatEvent({ kind: 'message', ...e });

                // Your own, and notes like "set to disappear after…", don't count.
                if (e.message.user_id === userId || e.message.kind !== 'text') {
                    return;
                }

                if (openChat.id !== e.message.conversation_id) {
                    setChatUnread(chatUnread() + 1);

                    // Not over the lock screen (it would show the message).
                    if (
                        !window.location.pathname.startsWith('/chat') &&
                        !document.querySelector('[data-app-locked]')
                    ) {
                        toast(
                            e.type === 'team'
                                ? `${e.message.user_name} · Team chat`
                                : e.type === 'secure'
                                  ? `🔒 ${e.message.user_name}`
                                  : e.message.user_name,
                            {
                                // Secure chats: never the text (it's encrypted anyway).
                                description: e.message.cipher
                                    ? '🔒 Secure message'
                                    : e.message.body.length > 120
                                      ? `${e.message.body.slice(0, 120)}…`
                                      : e.message.body,
                                action: {
                                    label: 'Open',
                                    onClick: () =>
                                        router.visit(
                                            `/chat/${e.message.conversation_id}`,
                                        ),
                                },
                            },
                        );
                    }
                }
            },
        );
        own.listen('.chat.updated', (e: { message: ChatMessage }) =>
            emitChatEvent({ kind: 'updated', message: e.message }),
        );
        own.listen(
            '.chat.read',
            (e: {
                conversation_id: number;
                user_id: number;
                last_read_message_id: number;
            }) => emitChatEvent({ kind: 'read', ...e }),
        );

        live.join('chat.online')
            .here((people: { id: number }[]) =>
                setOnline(people.map((p) => p.id)),
            )
            .joining((p: { id: number }) => markOnline(p.id, true))
            .leaving((p: { id: number }) => markOnline(p.id, false));

        return () => {
            live.leave(`chat.user.${userId}`);
            live.leave('chat.online');
        };
    }, [userId]);

    return null;
}
