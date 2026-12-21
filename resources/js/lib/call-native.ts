/**
 * The Android app's call helpers (1.2.8+): ongoing-call notification, speaker/earpiece,
 * screen off near your ear, picture-in-picture, and Answer/Decline from the ringing screen.
 * In a browser (or an older app) there's nothing here and calls still work.
 */
type Listener = { remove: () => Promise<void> };

export type CallNativeApi = {
    takePendingAction(): Promise<{
        action: string | null;
        callId: string | null;
    }>;
    callStarted(o: {
        callId: string;
        name: string;
        video: boolean;
    }): Promise<void>;
    callUpdated(o: { name: string; video: boolean }): Promise<void>;
    callEnded(o: { callId?: string }): Promise<void>;
    cancelIncoming(o: { callId: string }): Promise<void>;
    setSpeaker(o: { on: boolean }): Promise<{ on: boolean; headset: boolean }>;
    audioState(): Promise<{ headset: boolean }>;
    setProximity(o: { on: boolean }): Promise<void>;
    setVideoMode(o: { on: boolean }): Promise<void>;
    fullScreenAllowed(): Promise<{ allowed: boolean }>;
    openFullScreenSettings(): Promise<void>;
    addListener(
        event: 'callAction',
        fn: (e: { action: string; callId: string }) => void,
    ): Promise<Listener>;
    addListener(
        event: 'pip',
        fn: (e: { pip: boolean }) => void,
    ): Promise<Listener>;
};

let cached: Promise<CallNativeApi | null> | null = null;

/** Wrapped in an object: a Capacitor plugin returned straight from an async function hangs. */
async function load(): Promise<{ api: CallNativeApi } | null> {
    try {
        const { Capacitor, registerPlugin } = await import('@capacitor/core');

        if (
            !Capacitor.isNativePlatform() ||
            !Capacitor.isPluginAvailable('CallNative')
        ) {
            return null;
        }

        return { api: registerPlugin<CallNativeApi>('CallNative') };
    } catch {
        return null;
    }
}

export function callNative(): Promise<CallNativeApi | null> {
    cached ??= load().then((r) => r?.api ?? null);

    return cached.then((api) => api);
}
