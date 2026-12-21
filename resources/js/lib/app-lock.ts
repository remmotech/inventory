/**
 * App lock: a PIN for this device (and, in the Android app, fingerprint/face unlock).
 * Only a salted, slow hash of the PIN is kept on this device (PBKDF2-SHA-256, 200,000 rounds),
 * never the PIN itself. It's per device, like a phone's own app locks, so it works offline too.
 */

export type LockSettings = {
    userId: number;
    salt: string;
    hash: string;
    iterations: number;
    biometric: boolean;
    /** Lock again after this many seconds away (0 = every time). */
    after: number;
    /** How many digits (so the pad can check as soon as they're in). */
    length: number;
};

const KEY = 'app-lock';
const AWAY_KEY = 'app-lock.away-since';
const FAILS_KEY = 'app-lock.fails';
export const LOCK_CHANGED = 'inventory:app-lock-changed';
export const LOCK_AFTER = [0, 60, 300, 900];

const b64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));

export function lockSettings(): LockSettings | null {
    try {
        const raw = localStorage.getItem(KEY);

        return raw ? (JSON.parse(raw) as LockSettings) : null;
    } catch {
        return null;
    }
}

async function hashPin(
    pin: string,
    salt: string,
    iterations: number,
): Promise<string> {
    const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(pin),
        'PBKDF2',
        false,
        ['deriveBits'],
    );
    const bits = await crypto.subtle.deriveBits(
        {
            name: 'PBKDF2',
            hash: 'SHA-256',
            salt: Uint8Array.from(atob(salt), (c) => c.charCodeAt(0)),
            iterations,
        },
        key,
        256,
    );

    return b64(new Uint8Array(bits));
}

export async function setPin(
    userId: number,
    pin: string,
    biometric: boolean,
    after: number,
): Promise<void> {
    const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
    const iterations = 200_000;
    const settings: LockSettings = {
        userId,
        salt,
        hash: await hashPin(pin, salt, iterations),
        iterations,
        biometric,
        after,
        length: pin.length,
    };
    localStorage.setItem(KEY, JSON.stringify(settings));
    localStorage.removeItem(FAILS_KEY);
    window.dispatchEvent(new Event(LOCK_CHANGED));
}

export function updateLock(
    changes: Partial<Pick<LockSettings, 'biometric' | 'after'>>,
) {
    const s = lockSettings();

    if (s) {
        localStorage.setItem(KEY, JSON.stringify({ ...s, ...changes }));
        window.dispatchEvent(new Event(LOCK_CHANGED));
    }
}

export function removeLock() {
    localStorage.removeItem(KEY);
    localStorage.removeItem(FAILS_KEY);
    localStorage.removeItem(AWAY_KEY);
    window.dispatchEvent(new Event(LOCK_CHANGED));
}

/** Timing-safe-ish compare (both are fixed-length hashes). */
function same(a: string, b: string): boolean {
    if (a.length !== b.length) {
        return false;
    }

    let diff = 0;

    for (let i = 0; i < a.length; i++) {
        diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }

    return diff === 0;
}

export async function checkPin(pin: string): Promise<boolean> {
    const s = lockSettings();

    if (!s) {
        return true;
    }

    const ok = same(await hashPin(pin, s.salt, s.iterations), s.hash);

    if (ok) {
        localStorage.removeItem(FAILS_KEY);
    } else {
        localStorage.setItem(FAILS_KEY, String(failures() + 1));
    }

    return ok;
}

export function failures(): number {
    return Number(localStorage.getItem(FAILS_KEY) ?? 0) || 0;
}

/** Remember when the app went to the background (to know if it should lock on return). */
export function markAway() {
    localStorage.setItem(AWAY_KEY, String(Date.now()));
}

export function awayLongEnough(): boolean {
    const s = lockSettings();

    if (!s) {
        return false;
    }

    const since = Number(localStorage.getItem(AWAY_KEY) ?? 0);

    return !since || Date.now() - since >= s.after * 1000;
}

type Biometric = {
    isAvailable(): Promise<{ available: boolean; kind: string }>;
    authenticate(o: { title: string; subtitle?: string }): Promise<void>;
};

/** The Android app's fingerprint/face unlock (1.2.6+); null in a browser or older app. */
export async function biometric(): Promise<{ api: Biometric } | null> {
    try {
        const { Capacitor, registerPlugin } = await import('@capacitor/core');

        // Wrapped in an object: a plugin returned bare from an async function is awaited forever.
        return Capacitor.isPluginAvailable('AppLock')
            ? { api: registerPlugin<Biometric>('AppLock') }
            : null;
    } catch {
        return null;
    }
}

export async function biometricAvailable(): Promise<boolean> {
    const b = await biometric();

    if (!b) {
        return false;
    }

    try {
        return (await b.api.isAvailable()).available;
    } catch {
        return false;
    }
}
