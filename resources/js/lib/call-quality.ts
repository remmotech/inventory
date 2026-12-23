import { useSyncExternalStore } from 'react';

/**
 * "Show call quality": the resolution, frame rate and speed of a call, shown over the call.
 * Kept on this device (it's about this screen). Turned on and off from the call screen
 * (the gauge button) or Settings → Appearance.
 */
const KEY = 'calls:show-quality';
const listeners = new Set<() => void>();

function read(): boolean {
    try {
        return localStorage.getItem(KEY) === '1';
    } catch {
        return false;
    }
}

export function setShowCallQuality(on: boolean) {
    try {
        localStorage.setItem(KEY, on ? '1' : '0');
    } catch {
        // private mode: just for now
    }

    listeners.forEach((l) => l());
}

export function useShowCallQuality(): boolean {
    return useSyncExternalStore(
        (l) => {
            listeners.add(l);
            const onStorage = (e: StorageEvent) => e.key === KEY && l();
            window.addEventListener('storage', onStorage);

            return () => {
                listeners.delete(l);
                window.removeEventListener('storage', onStorage);
            };
        },
        read,
        () => false,
    );
}
