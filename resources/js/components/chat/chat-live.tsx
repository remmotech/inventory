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
import { decrypt, registerDevice, shareMissingKeys } from '@/lib/e2e';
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

    // End-to-end encryption: this device's key is known, and messages this device can read
    // are re-locked for devices that still need them (a new phone, shared history).
    useEffect(() => {
        if (!userId) {
            return;
        }

        const run = () =>
            void registerDevice()
                .then(() => shareMissingKeys())
                .catch(() => undefined);
        const t0 = window.setTimeout(run, 3000);
        const t = window.setInterval(run, 60_000);
        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                run();
            }
        };
        document.addEventListener('visibilitychange', onVisible);

        return () => {
            window.clearTimeout(t0);
            window.clearInterval(t);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [userId]);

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

                // Your own, and notes like "set to disappear after…", don't count (missed calls do).
                if (
                    e.message.user_id === userId ||
                    (e.message.kind &&
                        e.message.kind !== 'text' &&
                        e.message.kind !== 'missed_call' &&
                        e.message.kind !== 'voice' &&
                        e.message.kind !== 'file' &&
                        e.message.kind !== 'location' &&
                        e.message.kind !== 'contact' &&
                        e.message.kind !== 'task' &&
                        e.message.kind !== 'game')
                ) {
                    return;
                }

                if (openChat.id !== e.message.conversation_id) {
                    setChatUnread(chatUnread() + 1);

                    // Not over the lock screen (it would show the message).
                    if (
                        !window.location.pathname.startsWith('/chat') &&
                        !document.querySelector('[data-app-locked]')
                    ) {
                        const title =
                            e.type === 'team'
                                ? `${e.message.user_name} · Team chat`
                                : e.type === 'secure'
                                  ? `🔒 ${e.message.user_name}`
                                  : e.message.user_name;
                        const show = (description: string) =>
                            toast(title, {
                                description:
                                    description.length > 120
                                        ? `${description.slice(0, 120)}…`
                                        : description,
                                action: {
                                    label: 'Open',
                                    onClick: () =>
                                        router.visit(
                                            `/chat/${e.message.conversation_id}`,
                                        ),
                                },
                            });

                        if (
                            e.message.kind === 'voice' ||
                            e.message.kind === 'file' ||
                            e.message.kind === 'location' ||
                            e.message.kind === 'contact' ||
                            e.message.kind === 'task' ||
                            e.message.kind === 'game'
                        ) {
                            show(
                                e.type === 'secure'
                                    ? '🔒 Secure message'
                                    : ({
                                          voice: '🎤 Voice message',
                                          file: '📎 File',
                                          location: '📍 Location',
                                          contact: '👤 Contact',
                                          task: '📋 New task',
                                          game: '🎮 Let’s play a game!',
                                      }[e.message.kind] ?? 'New message'),
                            );
                        } else if (!e.message.cipher) {
                            show(e.message.body);
                        } else if (e.type === 'secure') {
                            // Secure chats: never the text.
                            show('🔒 Secure message');
                        } else {
                            // End-to-end: read on this device.
                            void decrypt(
                                e.message.conversation_id,
                                e.message.user_id,
                                e.message.cipher,
                            )
                                .then(show)
                                .catch(() => show('New message'));
                        }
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
