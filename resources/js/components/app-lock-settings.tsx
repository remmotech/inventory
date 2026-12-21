import { usePage } from '@inertiajs/react';
import { Fingerprint, Loader2, LockKeyhole } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import Heading from '@/components/heading';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
    LOCK_AFTER,
    LOCK_CHANGED,
    biometric,
    biometricAvailable,
    checkPin,
    lockSettings,
    removeLock,
    setPin,
    updateLock,
} from '@/lib/app-lock';

const afterLabel = (s: number) =>
    s === 0
        ? 'Every time I leave the app'
        : s === 60
          ? 'After 1 minute away'
          : `After ${s / 60} minutes away`;

/** Settings → Security: app lock for this device (PIN, optional fingerprint). */
export function AppLockSettings() {
    const userId =
        usePage<{ auth?: { user?: { id: number } } }>().props.auth?.user?.id ??
        0;
    const [settings, setSettings] = useState(lockSettings);
    const [bioOk, setBioOk] = useState(false);
    const [editing, setEditing] = useState(false);
    const [pin1, setPin1] = useState('');
    const [pin2, setPin2] = useState('');
    const [useBio, setUseBio] = useState(false);
    const [after, setAfter] = useState(60);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const on = !!settings && settings.userId === userId;

    useEffect(() => {
        void biometricAvailable().then(setBioOk);
        const onChange = () => setSettings(lockSettings());
        window.addEventListener(LOCK_CHANGED, onChange);

        return () => window.removeEventListener(LOCK_CHANGED, onChange);
    }, []);

    const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);

    const save = async () => {
        setError(null);

        if (!/^\d{4,6}$/.test(pin1)) {
            setError('Use 4 to 6 digits.');

            return;
        }

        if (
            /^(\d)\1+$/.test(pin1) ||
            '0123456789'.includes(pin1) ||
            '9876543210'.includes(pin1)
        ) {
            setError('That PIN is too easy to guess (like 1111 or 1234).');

            return;
        }

        if (pin1 !== pin2) {
            setError('The two PINs don’t match.');

            return;
        }

        // Turning fingerprint on: check it works first.
        if (useBio) {
            const b = await biometric();

            try {
                await b?.api.authenticate({
                    title: 'Confirm your fingerprint',
                });
            } catch {
                setError(
                    'Fingerprint wasn’t confirmed. Try again, or leave it off.',
                );

                return;
            }
        }

        setBusy(true);
        await setPin(userId, pin1, useBio, after);
        setBusy(false);
        setEditing(false);
        setPin1('');
        setPin2('');
        toast.success('App lock is on for this device.');
    };

    const turnOff = async () => {
        const pin = prompt('Enter your PIN to turn the app lock off:');

        if (pin === null) {
            return;
        }

        if (await checkPin(pin)) {
            removeLock();
            toast.success('App lock is off on this device.');
        } else {
            toast.error('Wrong PIN.');
        }
    };

    return (
        <div className="space-y-6">
            <Heading
                variant="small"
                title="App lock"
                description="A PIN to open the app on this device, and fingerprint or face unlock in the Android app. Each phone or computer has its own."
            />

            {on && !editing ? (
                <div className="space-y-4 rounded-lg border p-4">
                    <p className="flex items-center gap-2 text-sm font-medium">
                        <LockKeyhole className="size-4 text-emerald-600" /> On
                        for this device
                    </p>
                    <label className="flex items-center justify-between gap-3 text-sm">
                        <span className="flex items-center gap-2">
                            <Fingerprint className="size-4" /> Unlock with
                            fingerprint or face
                        </span>
                        <Checkbox
                            checked={settings!.biometric}
                            disabled={!bioOk}
                            onCheckedChange={async (v) => {
                                if (v === true) {
                                    const b = await biometric();

                                    try {
                                        await b?.api.authenticate({
                                            title: 'Confirm your fingerprint',
                                        });
                                    } catch {
                                        return;
                                    }
                                }

                                updateLock({ biometric: v === true });
                            }}
                        />
                    </label>
                    {!bioOk && (
                        <p className="text-xs text-muted-foreground">
                            Fingerprint unlock works in the Android app (version
                            1.2.6 or later) on a phone with a fingerprint or
                            face set up.
                        </p>
                    )}
                    <label className="flex items-center justify-between gap-3 text-sm">
                        <span>Lock</span>
                        <select
                            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                            value={settings!.after}
                            onChange={(e) =>
                                updateLock({ after: Number(e.target.value) })
                            }
                        >
                            {LOCK_AFTER.map((s) => (
                                <option key={s} value={s}>
                                    {afterLabel(s)}
                                </option>
                            ))}
                        </select>
                    </label>
                    <div className="flex flex-wrap gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setEditing(true)}
                        >
                            Change PIN
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void turnOff()}
                        >
                            Turn off
                        </Button>
                    </div>
                </div>
            ) : (
                <div className="space-y-4 rounded-lg border p-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1 text-sm">
                            <span>New PIN (4–6 digits)</span>
                            <Input
                                type="password"
                                inputMode="numeric"
                                autoComplete="off"
                                value={pin1}
                                onChange={(e) =>
                                    setPin1(digits(e.target.value))
                                }
                            />
                        </label>
                        <label className="space-y-1 text-sm">
                            <span>Same PIN again</span>
                            <Input
                                type="password"
                                inputMode="numeric"
                                autoComplete="off"
                                value={pin2}
                                onChange={(e) =>
                                    setPin2(digits(e.target.value))
                                }
                            />
                        </label>
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                        <Checkbox
                            checked={useBio}
                            disabled={!bioOk}
                            onCheckedChange={(v) => setUseBio(v === true)}
                        />
                        <Fingerprint className="size-4" /> Also unlock with
                        fingerprint or face
                        {!bioOk && (
                            <span className="text-xs text-muted-foreground">
                                (Android app 1.2.6+)
                            </span>
                        )}
                    </label>
                    <label className="flex items-center justify-between gap-3 text-sm">
                        <span>Lock</span>
                        <select
                            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                            value={after}
                            onChange={(e) => setAfter(Number(e.target.value))}
                        >
                            {LOCK_AFTER.map((s) => (
                                <option key={s} value={s}>
                                    {afterLabel(s)}
                                </option>
                            ))}
                        </select>
                    </label>
                    {error && (
                        <p className="text-sm text-red-600 dark:text-red-400">
                            {error}
                        </p>
                    )}
                    <div className="flex gap-2">
                        <Button
                            onClick={() => void save()}
                            disabled={busy || !pin1 || !pin2}
                        >
                            {busy && <Loader2 className="animate-spin" />}
                            {on ? 'Save new PIN' : 'Turn on app lock'}
                        </Button>
                        {editing && (
                            <Button
                                variant="ghost"
                                onClick={() => setEditing(false)}
                            >
                                Cancel
                            </Button>
                        )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Forgot it later? Tap “Forgot PIN?” on the lock screen:
                        you’re signed out and sign in again with your password.
                    </p>
                </div>
            )}
        </div>
    );
}
