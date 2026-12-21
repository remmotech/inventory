import { router, usePage } from '@inertiajs/react';
import { Delete, Fingerprint, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
    LOCK_CHANGED,
    awayLongEnough,
    biometric,
    checkPin,
    failures,
    lockSettings,
    markAway,
    removeLock,
} from '@/lib/app-lock';
import { cn } from '@/lib/utils';

const UNLOCKED = 'app-lock.unlocked';

/**
 * Covers the app until the PIN (or fingerprint) is given: when the app opens, and after the
 * chosen time away. Only for the person who set the lock on this device.
 */
export function AppLockScreen() {
    const userId = usePage<{ auth?: { user?: { id: number } } }>().props.auth
        ?.user?.id;
    const [settings, setSettings] = useState(lockSettings);
    const mine = !!settings && settings.userId === userId;
    const [locked, setLocked] = useState(() => {
        try {
            return (
                mine && !(sessionStorage.getItem(UNLOCKED) && !awayLongEnough())
            );
        } catch {
            return mine;
        }
    });
    const [pin, setPin] = useState('');
    const [shake, setShake] = useState(false);
    const [busy, setBusy] = useState(false);
    const [waitUntil, setWaitUntil] = useState(0);
    const [, tick] = useState(0);
    const asked = useRef(false);

    useEffect(() => {
        const onChange = () => setSettings(lockSettings());
        window.addEventListener(LOCK_CHANGED, onChange);

        return () => window.removeEventListener(LOCK_CHANGED, onChange);
    }, []);

    // Away and back: lock again if it was long enough.
    useEffect(() => {
        if (!mine) {
            return;
        }

        const onVisibility = () => {
            if (document.visibilityState === 'hidden') {
                if (!locked) {
                    markAway();
                }
            } else if (!locked && awayLongEnough()) {
                asked.current = false;
                setLocked(true);
            }
        };
        document.addEventListener('visibilitychange', onVisibility);

        return () =>
            document.removeEventListener('visibilitychange', onVisibility);
    }, [mine, locked]);

    const unlock = useCallback(() => {
        try {
            sessionStorage.setItem(UNLOCKED, '1');
        } catch {
            // ignore
        }

        markAway(); // counts from now
        setPin('');
        setLocked(false);
    }, []);

    // Fingerprint first, if it's on (once per lock).
    const tryBiometric = useCallback(async () => {
        const b = await biometric();

        if (!b) {
            return;
        }

        try {
            await b.api.authenticate({ title: 'Unlock Remmo Inventory' });
            unlock();
        } catch {
            // Cancelled or not recognised: the PIN pad is still there.
        }
    }, [unlock]);

    useEffect(() => {
        if (locked && mine && settings?.biometric && !asked.current) {
            asked.current = true;
            void tryBiometric();
        }
    }, [locked, mine, settings?.biometric, tryBiometric]);

    useEffect(() => {
        if (waitUntil <= Date.now()) {
            return;
        }

        const t = window.setInterval(() => tick((n) => n + 1), 1000);

        return () => window.clearInterval(t);
    }, [waitUntil]);

    const signOut = () => {
        removeLock();
        router.post('/logout');
    };

    const submit = async (value: string) => {
        setBusy(true);
        const ok = await checkPin(value);
        setBusy(false);

        if (ok) {
            unlock();

            return;
        }

        setShake(true);
        window.setTimeout(() => setShake(false), 400);
        setPin('');
        const fails = failures();

        // Too many tries: wait, then sign out.
        if (fails >= 10) {
            signOut();
        } else if (fails >= 5) {
            setWaitUntil(Date.now() + 30_000);
        }
    };

    const press = (d: string) => {
        if (busy || waitUntil > Date.now() || !settings) {
            return;
        }

        const next = (pin + d).slice(0, settings.length);
        setPin(next);

        if (next.length === settings.length) {
            void submit(next);
        }
    };

    if (!mine || !locked || !settings) {
        return null;
    }

    const waiting = Math.max(0, Math.ceil((waitUntil - Date.now()) / 1000));
    const fails = failures();

    return (
        <div
            data-app-locked
            className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-8 bg-background p-6 select-none"
        >
            <div className="flex flex-col items-center gap-3">
                <img
                    src="/favicon.svg"
                    alt=""
                    className="size-16 rounded-2xl shadow"
                />
                <p className="text-lg font-semibold">Enter your PIN</p>
                <div
                    className={cn(
                        'flex gap-3',
                        shake && 'animate-[app-lock-shake_0.4s]',
                    )}
                >
                    {Array.from({ length: settings.length }, (_, i) => (
                        <span
                            key={i}
                            className={cn(
                                'size-3.5 rounded-full border-2 border-foreground/60',
                                i < pin.length && 'bg-foreground',
                            )}
                        />
                    ))}
                </div>
                <p className="h-5 text-sm text-muted-foreground">
                    {busy ? (
                        <Loader2 className="size-4 animate-spin" />
                    ) : waiting > 0 ? (
                        `Too many tries. Wait ${waiting} s.`
                    ) : fails > 0 ? (
                        `Wrong PIN${fails >= 5 ? `: ${10 - fails} more tries before you’re signed out` : ''}.`
                    ) : (
                        ''
                    )}
                </p>
            </div>

            <div className="grid grid-cols-3 gap-4">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                    <button
                        key={d}
                        type="button"
                        onClick={() => press(d)}
                        className="size-[4.5rem] rounded-full bg-muted text-2xl font-medium active:bg-muted-foreground/20"
                    >
                        {d}
                    </button>
                ))}
                {settings.biometric ? (
                    <button
                        type="button"
                        onClick={() => void tryBiometric()}
                        aria-label="Use fingerprint"
                        className="flex size-[4.5rem] items-center justify-center rounded-full text-primary active:bg-muted"
                    >
                        <Fingerprint className="size-8" />
                    </button>
                ) : (
                    <span />
                )}
                <button
                    type="button"
                    onClick={() => press('0')}
                    className="size-[4.5rem] rounded-full bg-muted text-2xl font-medium active:bg-muted-foreground/20"
                >
                    0
                </button>
                <button
                    type="button"
                    onClick={() => setPin((p) => p.slice(0, -1))}
                    aria-label="Delete"
                    className="flex size-[4.5rem] items-center justify-center rounded-full active:bg-muted"
                >
                    <Delete className="size-6" />
                </button>
            </div>

            <button
                type="button"
                className="text-sm text-muted-foreground underline underline-offset-2"
                onClick={() => {
                    if (
                        confirm(
                            'Forgot your PIN? You’ll be signed out; sign in again with your password and set a new PIN.',
                        )
                    ) {
                        signOut();
                    }
                }}
            >
                Forgot PIN?
            </button>
        </div>
    );
}
