import { usePage } from '@inertiajs/react';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { CallScreen } from '@/components/call/call-screen';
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
} from '@/lib/calls';
import type { CallInfo } from '@/lib/calls';
import type { Cipher } from '@/lib/e2e';
import { echo } from '@/lib/echo';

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

        return () => {
            removed = true;
            document.removeEventListener('visibilitychange', onVisible);
            handles.forEach((h) => void h.remove());
        };
    }, [userId]);

    return <CallScreen />;
}
