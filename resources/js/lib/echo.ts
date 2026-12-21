import Echo from 'laravel-echo';
import Pusher from 'pusher-js';

/**
 * The live connection to Laravel Reverb (chat messages, typing, who's online).
 * Made on first use; null when the server has no Reverb settings, and then the chat
 * still works by checking for news every few seconds.
 */
let instance: Echo<'reverb'> | null | undefined;

function xsrfToken(): string {
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);

    return match ? decodeURIComponent(match[1]) : '';
}

export function echo(): Echo<'reverb'> | null {
    if (instance !== undefined) {
        return instance;
    }

    const key = import.meta.env.VITE_REVERB_APP_KEY as string | undefined;

    if (!key || typeof window === 'undefined') {
        instance = null;

        return instance;
    }

    const scheme =
        (import.meta.env.VITE_REVERB_SCHEME as string | undefined) ?? 'https';
    const host =
        (import.meta.env.VITE_REVERB_HOST as string | undefined) ||
        window.location.hostname;
    const port = Number(
        import.meta.env.VITE_REVERB_PORT ?? (scheme === 'https' ? 443 : 80),
    );

    (window as unknown as { Pusher: typeof Pusher }).Pusher = Pusher;

    instance = new Echo({
        broadcaster: 'reverb',
        key,
        wsHost: host,
        wsPort: port,
        wssPort: port,
        forceTLS: scheme === 'https',
        enabledTransports: ['ws', 'wss'],
        // Private and presence channels ask our server first (with this session's cookie).
        authorizer: (channel: { name: string }) => ({
            authorize: (
                socketId: string,
                callback: (
                    error: Error | null,
                    data: { auth: string; channel_data?: string } | null,
                ) => void,
            ) => {
                fetch('/broadcasting/auth', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: 'application/json',
                        'X-XSRF-TOKEN': xsrfToken(),
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                    body: JSON.stringify({
                        socket_id: socketId,
                        channel_name: channel.name,
                    }),
                })
                    .then((r) =>
                        r.ok
                            ? r.json()
                            : Promise.reject(new Error(`auth ${r.status}`)),
                    )
                    .then((data: { auth: string; channel_data?: string }) =>
                        callback(null, data),
                    )
                    .catch((e: Error) => callback(e, null));
            },
        }),
    });

    return instance;
}

/** True while the live connection is up (otherwise the chat checks every few seconds). */
export function echoConnected(): boolean {
    const e = echo();
    const state = (
        e?.connector as unknown as {
            pusher?: { connection?: { state?: string } };
        }
    )?.pusher?.connection?.state;

    return state === 'connected';
}
