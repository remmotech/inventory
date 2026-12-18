import { router } from '@inertiajs/react';
import { Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { startPush } from '@/lib/push';

type Latest = {
    available: boolean;
    version_code?: number;
    version_name?: string;
    url?: string;
    test?: boolean;
};

type CapacitorGlobal = {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
};

/** True inside the Android app (Capacitor injects window.Capacitor). */
export function isNativeApp(): boolean {
    const cap = (window as unknown as { Capacitor?: CapacitorGlobal })
        .Capacitor;

    return typeof window !== 'undefined' && !!cap?.isNativePlatform?.();
}

function xsrfToken(): string {
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);

    return match ? decodeURIComponent(match[1]) : '';
}

/** A random id this installed app keeps, so the server can count installs (no personal data). */
function installId(): string {
    const key = 'inventory.install-id';

    try {
        let id = localStorage.getItem(key);

        if (!id) {
            id =
                typeof crypto !== 'undefined' && 'randomUUID' in crypto
                    ? crypto.randomUUID()
                    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
            localStorage.setItem(key, id);
        }

        return id;
    } catch {
        return '';
    }
}

/**
 * Tell the server which app version this phone runs and that it is open (Admin → App installs).
 * Sent when the app opens, every minute while it is on screen, and when it comes back to the front.
 * Android pauses the app in the background, so it then shows as offline after a couple of minutes.
 */
let lastCheckIn = 0;

async function checkIn(): Promise<void> {
    if (Date.now() - lastCheckIn < 45_000) {
        return;
    }

    lastCheckIn = Date.now();
    const id = installId();

    if (!id) {
        return;
    }

    const { App } = await import('@capacitor/app');
    const info = await App.getInfo();

    await fetch('/app/checkin', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
        },
        body: JSON.stringify({
            install_id: id,
            version: info.version,
            build: parseInt(info.build, 10) || 0,
        }),
    });
}

/** Refresh the page's data when you come back to it after a while (app or browser tab). */
function useRefreshOnReturn(afterMs = 30_000) {
    useEffect(() => {
        let hiddenAt = 0;

        const onChange = () => {
            if (document.visibilityState === 'hidden') {
                hiddenAt = Date.now();
            } else if (hiddenAt && Date.now() - hiddenAt > afterMs) {
                hiddenAt = 0;
                router.reload();
            }
        };

        document.addEventListener('visibilitychange', onChange);

        return () => document.removeEventListener('visibilitychange', onChange);
    }, [afterMs]);
}

/**
 * Inside the Android app: checks the server for a newer APK and offers it.
 * Page and data changes never need an update — the app loads them from the server.
 */
export function NativeAppBridge() {
    const [update, setUpdate] = useState<Latest | null>(null);
    const [hidden, setHidden] = useState(false);

    useRefreshOnReturn();

    // Push notifications (only in app builds that include Firebase).
    useEffect(() => {
        if (!isNativeApp()) {
            return;
        }

        void startPush().catch(() => undefined);

        const ping = () => {
            if (document.visibilityState === 'visible') {
                void checkIn().catch(() => undefined);
            }
        };

        ping();
        const timer = window.setInterval(ping, 60_000);
        document.addEventListener('visibilitychange', ping);

        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', ping);
        };
    }, []);

    useEffect(() => {
        if (!isNativeApp()) {
            return;
        }

        let cancelled = false;

        void (async () => {
            try {
                const [{ App }, res] = await Promise.all([
                    import('@capacitor/app'),
                    fetch('/app/android/latest', {
                        headers: { Accept: 'application/json' },
                        cache: 'no-store',
                    }),
                ]);
                const latest: Latest = await res.json();
                const info = await App.getInfo();
                const installed = parseInt(info.build, 10) || 0;
                const skipped = parseInt(
                    localStorage.getItem('android-update-skipped') ?? '0',
                    10,
                );

                if (
                    !cancelled &&
                    latest.available &&
                    (latest.version_code ?? 0) > installed &&
                    latest.version_code !== skipped
                ) {
                    setUpdate(latest);
                }
            } catch {
                // No update info — try again next launch.
            }
        })();

        return () => {
            cancelled = true;
        };
    }, []);

    if (!update || hidden) {
        return null;
    }

    const download = async () => {
        const url = new URL(
            update.url ?? '/app/android/download',
            window.location.origin,
        ).toString();

        try {
            // Opens in the phone's browser, which downloads the APK and offers to install it.
            const { Browser } = await import('@capacitor/browser');
            await Browser.open({ url });
        } catch {
            window.location.href = url;
        }
    };

    return (
        <div className="fixed inset-x-3 bottom-20 z-40 flex items-center gap-3 rounded-xl border bg-background p-3 shadow-lg md:inset-x-auto md:right-4 md:bottom-4 md:max-w-sm">
            <Download className="size-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">App update available</p>
                <p className="text-muted-foreground">
                    Version {update.version_name}
                    {update.test ? ' (test build)' : ''}
                </p>
            </div>
            <Button size="sm" onClick={download}>
                Download
            </Button>
            <Button
                size="icon"
                variant="ghost"
                aria-label="Not now"
                onClick={() => {
                    try {
                        localStorage.setItem(
                            'android-update-skipped',
                            String(update.version_code),
                        );
                    } catch {
                        // ignore
                    }

                    setHidden(true);
                }}
            >
                <X />
            </Button>
        </div>
    );
}
