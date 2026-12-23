import { useEffect, useState } from 'react';

/** What the chat screens share: live events, who's online, unread count, the open chat. */

export type Reaction = { emoji: string; users: number[] };

export type ChatMessage = {
    id: number;
    conversation_id: number;
    user_id: number | null;
    user_name: string;
    kind:
        | 'text'
        | 'timer'
        | 'history'
        | 'call'
        | 'missed_call'
        | 'voice'
        | 'file'
        | 'location'
        | 'contact'
        | 'game'
        | 'task'
        /** Friday: the week on the Team clock (meta has the numbers). */
        | 'clock_week';
    /** Pinned for everyone in the chat. */
    pinned?: boolean;
    /** Call notes: which call, voice/video, how it went, how long (seconds). */
    meta?: {
        call_id?: number;
        media?: 'audio' | 'video';
        outcome?: string;
        seconds?: number;
    } | null;
    body: string;
    cipher: import('@/lib/e2e').Cipher | null;
    client_id: string | null;
    reply_to_id: number | null;
    reply_to: {
        id: number;
        user_name: string;
        body: string | null;
        deleted: boolean;
    } | null;
    edited: boolean;
    deleted: boolean;
    expires_at: string | null;
    reactions: Reaction[];
    at: string;
};

export type ChatEvent =
    | {
          kind: 'message';
          message: ChatMessage;
          type: 'team' | 'direct' | 'secure' | 'group';
      }
    | { kind: 'updated'; message: ChatMessage }
    | {
          kind: 'read';
          conversation_id: number;
          user_id: number;
          last_read_message_id: number;
      };

const listeners = new Set<(e: ChatEvent) => void>();

export function emitChatEvent(e: ChatEvent) {
    listeners.forEach((fn) => fn(e));
}

export function useChatEvents(fn: (e: ChatEvent) => void) {
    useEffect(() => {
        listeners.add(fn);

        return () => {
            listeners.delete(fn);
        };
    }, [fn]);
}

// Who has the app open right now.
let online = new Set<number>();
const onlineListeners = new Set<() => void>();

export function setOnline(ids: Iterable<number>) {
    online = new Set(ids);
    onlineListeners.forEach((fn) => fn());
}

export function markOnline(id: number, isOnline: boolean) {
    const next = new Set(online);

    if (isOnline) {
        next.add(id);
    } else {
        next.delete(id);
    }

    setOnline(next);
}

export function useOnline(): Set<number> {
    const [value, setValue] = useState(online);

    useEffect(() => {
        const fn = () => setValue(online);
        onlineListeners.add(fn);

        return () => {
            onlineListeners.delete(fn);
        };
    }, []);

    return value;
}

// Unread messages (the menu badge).
let unread = 0;
const unreadListeners = new Set<() => void>();

export function setChatUnread(n: number) {
    unread = Math.max(0, n);
    unreadListeners.forEach((fn) => fn());
}

export function useChatUnread(): number {
    const [value, setValue] = useState(unread);

    useEffect(() => {
        const fn = () => setValue(unread);
        unreadListeners.add(fn);
        fn();

        return () => {
            unreadListeners.delete(fn);
        };
    }, []);

    return value;
}

export function chatUnread(): number {
    return unread;
}

/** The chat open on screen right now (its messages count as read). */
export const openChat: { id: number | null } = { id: null };
