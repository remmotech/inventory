import { usePage } from '@inertiajs/react';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { CallPopOut, CallScreen } from '@/components/call/call-screen';
import { callNative } from '@/lib/call-native';
import {
    answer,
    callState,
    callsSupported,
    hangUp,
    incoming,
    onAnswered,
    onCallNotice,
    onEnded,
    onSignal,
    setCallUser,
    setMinimized,
    setPip,
    useCall,
} from '@/lib/calls';
import type { CallInfo } from '@/lib/calls';
import type { Cipher } from '@/lib/e2e';
import { echo, echoConnected } from '@/lib/echo';

async function fetchCall(url: string): Promise<CallInfo | null> {
    try {
        const res = await fetch(url, {
            credentials: 'same-origin',
            headers: {
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
            },
        });

        return res.ok
            ? (((await res.json()) as { call: CallInfo | null }).call ?? null)
            : null;
    } catch {
        return null;
    }
}

/** Opened from the phone's ringing screen: show the call, or answer it straight away. */
async function nativeAction(action: string | null, callId: string | null) {
    if (!action || !callId) {
        return;
    }

    if (action === 'show') {
        setPip(false);
        setMinimized(false);

        return;
    }

    if (action === 'hangup') {
        if (callState().call?.id === Number(callId)) {
            void hangUp(null);
        }

        return;
    }

    const call = await fetchCall(`/calls/${callId}`);

    if (!call || call.status !== 'ringing') {
        if (call) {
            toast(`Missed call from ${call.caller.name}`);
        }

        return;
    }

    incoming(call);

    if (action === 'answer') {
        await answer();
    }
}

/**
 * Always on (in the app layout): incoming calls, the other side answering or hanging up,
 * and the connection details passed between the two devices. Shows the call screen.
 */
export function CallLive() {
    const page = usePage<{ auth?: { user?: { id: number; name: string } } }>();
    const user = page.props.auth?.user;
    const userId = user?.id;

    useEffect(() => {
        setCallUser(user ? { id: user.id, name: user.name } : null);
    }, [user]);

    useEffect(() => {
        onCallNotice((text) => toast(text));
    }, []);

    useEffect(() => {
        const live = echo();

        if (!userId || !live || !callsSupported()) {
            return;
        }

        const own = live.private(`chat.user.${userId}`);
        own.listen('.call.incoming', (e: { call: CallInfo }) =>
            incoming(e.call),
        );
        own.listen(
            '.call.answered',
            (e: { call: CallInfo; answer?: Cipher }) =>
                void onAnswered(e.call, e.answer),
        );
        own.listen('.call.ended', (e: { call: CallInfo }) => onEnded(e.call));
        own.listen(
            '.call.signal',
            (e: Parameters<typeof onSignal>[0]) => void onSignal(e),
        );

        return () => {
            own.stopListening('.call.incoming');
            own.stopListening('.call.answered');
            own.stopListening('.call.ended');
            own.stopListening('.call.signal');
        };
    }, [userId]);

    // A call that's ringing now (missed live, or the app just opened), and the phone's buttons.
    useEffect(() => {
        if (!userId || !callsSupported()) {
            return;
        }

        let removed = false;
        const handles: { remove: () => Promise<void> }[] = [];

        const check = async () => {
            const api = await callNative();
            const pending = api ? await api.takePendingAction() : null;

            if (pending?.action) {
                await nativeAction(pending.action, pending.callId);

                return;
            }

            if (callState().phase === 'idle') {
                const call = await fetchCall('/calls/current');

                if (call) {
                    incoming(call);
                }
            }
        };

        void check();

        void callNative().then(async (api) => {
            if (!api || removed) {
                return;
            }

            handles.push(
                await api.addListener('callAction', (e) => {
                    void api.takePendingAction();
                    void nativeAction(e.action, e.callId);
                }),
                await api.addListener('pip', (e) => setPip(e.pip)),
            );
        });

        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                void check();
            }
        };
        document.addEventListener('visibilitychange', onVisible);
        // A computer: clicking back onto the browser window doesn't always change "visible".
        window.addEventListener('focus', onVisible);
        // The live connection is down (sleeping laptop, flaky Wi-Fi): look every few seconds.
        const poll = window.setInterval(() => {
            if (!echoConnected() && callState().phase === 'idle') {
                void check();
            }
        }, 5000);

        return () => {
            removed = true;
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', onVisible);
            window.clearInterval(poll);
            handles.forEach((h) => void h.remove());
        };
    }, [userId]);

    return (
        <>
            <CallScreen />
            <CallPopOut />
            <RingingElsewhere />
        </>
    );
}

/**
 * Ringing while you're in another tab or window (computer): the tab title flashes and a
 * desktop notification shows; clicking it brings you to the call.
 */
function RingingElsewhere() {
    const state = useCall();
    const ringing = state.phase === 'incoming';
    const name = state.peer?.name ?? 'Someone';
    const video = state.call?.media === 'video';

    // Ask once (after a click, as browsers want) whether calls may show desktop notifications.
    useEffect(() => {
        if (
            typeof Notification === 'undefined' ||
            Notification.permission !== 'default'
        ) {
            return;
        }

        const ask = () => {
            try {
                if (localStorage.getItem('calls:asked-notify')) {
                    return;
                }

                localStorage.setItem('calls:asked-notify', '1');
            } catch {
                return;
            }

            void Notification.requestPermission().catch(() => undefined);
        };
        const onClick = () => {
            if (window.location.pathname.startsWith('/chat')) {
                ask();
                window.removeEventListener('click', onClick);
            }
        };
        window.addEventListener('click', onClick);

        return () => window.removeEventListener('click', onClick);
    }, []);

    useEffect(() => {
        if (
            !ringing ||
            (document.visibilityState === 'visible' && document.hasFocus())
        ) {
            return;
        }

        const title = document.title;
        let on = false;
        const flash = window.setInterval(() => {
            on = !on;
            document.title = on ? `📞 ${name} is calling…` : title;
        }, 900);
        let note: Notification | null = null;

        try {
            if (
                typeof Notification !== 'undefined' &&
                Notification.permission === 'granted'
            ) {
                note = new Notification(`${name} is calling`, {
                    body: video
                        ? 'Video call · tap to answer'
                        : 'Voice call · tap to answer',
                    tag: 'remmo-call',
                    requireInteraction: true,
                });
                note.onclick = () => {
                    window.focus();
                    note?.close();
                };
            }
        } catch {
            // some browsers only allow notifications from a service worker
        }

        return () => {
            window.clearInterval(flash);
            document.title = title;
            note?.close();
        };
    }, [ringing, name, video]);

    return null;
}
