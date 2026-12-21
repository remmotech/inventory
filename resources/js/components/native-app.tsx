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
    sha256?: string | null;
    test?: boolean;
};

/** The app's own native updater (Android 1.2.0+): downloads, checks and installs updates itself. */
type AppUpdater = {
    canInstall(): Promise<{
        allowed: boolean;
        silent: boolean;
        lastError: string | null;
    }>;
    openSettings(): Promise<void>;
    install(options: {
        url: string;
        sha256: string;
    }): Promise<{ started: boolean }>;
};

/**
 * The plugin comes back wrapped in an object on purpose: a Capacitor plugin is a proxy that
 * answers every property, including `then`, so returning it bare from an async function makes
 * JavaScript treat it as a promise and wait for it forever.
 */
async function appUpdater(): Promise<{ api: AppUpdater } | null> {
    const { Capacitor, registerPlugin } = await import('@capacitor/core');

    return Capacitor.isPluginAvailable('AppUpdater')
        ? { api: registerPlugin<AppUpdater>('AppUpdater') }
        : null;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const t = window.setTimeout(
            () => reject(new Error('The app didn’t answer the update check.')),
            ms,
        );
        promise.then(
            (v) => {
                window.clearTimeout(t);
                resolve(v);
            },
            (e) => {
                window.clearTimeout(t);
                reject(e);
            },
        );
    });
}

/** Ask the update banner to check right now (Settings → Android app → Check for updates). */
export const CHECK_UPDATE_EVENT = 'inventory:check-update';

export type PhoneUpdateStatus = {
    installedName: string;
    installedBuild: number;
    updater: boolean;
    allowed: boolean | null;
    lastError: string | null;
    serverName: string | null;
    serverBuild: number | null;
    skippedBuild: number | null;
    problem: string | null;
};

/** What this phone sees: its own version, the server's, and whether it can update itself. */
export async function phoneUpdateStatus(): Promise<PhoneUpdateStatus> {
    const status: PhoneUpdateStatus = {
        installedName: '?',
        installedBuild: 0,
        updater: false,
        allowed: null,
        lastError: null,
        serverName: null,
        serverBuild: null,
        skippedBuild:
            parseInt(
                localStorage.getItem('android-update-skipped') ?? '',
                10,
            ) || null,
        problem: null,
    };

    try {
        const { App } = await import('@capacitor/app');
        const info = await withTimeout(App.getInfo(), 5000);
        status.installedName = info.version;
        status.installedBuild = parseInt(info.build, 10) || 0;
    } catch (e) {
        status.problem = `Couldn’t read the app version: ${e instanceof Error ? e.message : String(e)}`;
    }

    try {
        const res = await fetch('/app/android/latest', {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
        });
        const latest: Latest = await res.json();
        status.serverName = latest.version_name ?? null;
        status.serverBuild = latest.version_code ?? null;
    } catch (e) {
        status.problem ??= `Couldn’t ask the server: ${e instanceof Error ? e.message : String(e)}`;
    }

    try {
        const updater = (await appUpdater())?.api;

        if (updater) {
            status.updater = true;
            const can = await withTimeout(updater.canInstall(), 8000);
            status.allowed = can.allowed;
            status.lastError = can.lastError;
        }
    } catch (e) {
        status.problem ??= `The updater didn’t answer: ${e instanceof Error ? e.message : String(e)}`;
    }

    return status;
}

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

        // Is there a newer version? Asked when the app starts, whenever it comes back to the
        // front (it may have been open in the background for days), and every 15 minutes.
        const checkForUpdate = async () => {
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
                    setUpdate((current) =>
                        current?.version_code === latest.version_code
                            ? current
                            : latest,
                    );
                    setHidden(false);
                }
            } catch {
                // No update info right now; asked again later.
            }
        };

        void checkForUpdate();

        const onManualCheck = () => {
            localStorage.removeItem('android-update-skipped');
            void checkForUpdate();
        };
        window.addEventListener(CHECK_UPDATE_EVENT, onManualCheck);

        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                void checkForUpdate();
            }
        };
        document.addEventListener('visibilitychange', onVisible);
        const timer = window.setInterval(
            () => void checkForUpdate(),
            15 * 60_000,
        );

        return () => {
            cancelled = true;
            window.removeEventListener(CHECK_UPDATE_EVENT, onManualCheck);
            document.removeEventListener('visibilitychange', onVisible);
            window.clearInterval(timer);
        };
    }, []);

    if (!update || hidden) {
        return null;
    }

    return (
        <UpdateBanner
            key={update.version_code}
            update={update}
            onHide={() => setHidden(true)}
        />
    );
}

type UpdateState =
    | { step: 'checking' }
    | { step: 'browser' } // older app: download in the browser
    | { step: 'allow' } // needs "Install unknown apps" once
    | { step: 'countdown'; seconds: number }
    | { step: 'installing' }
    | { step: 'error'; message: string };

/**
 * A newer app version: from 1.2.0 the app installs it itself (no browser, no Update/Open
 * taps on Android 12+); older versions download it in the browser.
 */
function UpdateBanner({
    update,
    onHide,
}: {
    update: Latest;
    onHide: () => void;
}) {
    const [state, setState] = useState<UpdateState>({ step: 'checking' });
    const url = new URL(
        update.url ?? '/app/android/download',
        window.location.origin,
    ).toString();

    // What can this app do?
    useEffect(() => {
        let cancelled = false;

        const check = async () => {
            const updater = (await appUpdater().catch(() => null))?.api;

            if (!updater || !update.sha256) {
                if (!cancelled) {
                    setState({ step: 'browser' });
                }

                return;
            }

            let can: Awaited<ReturnType<AppUpdater['canInstall']>>;

            try {
                can = await withTimeout(updater.canInstall(), 8000);
            } catch (e) {
                // Show the problem (and the browser download) instead of nothing.
                if (!cancelled) {
                    setState({
                        step: 'error',
                        message: `${e instanceof Error ? e.message : 'The app couldn’t prepare the update.'} You can also use Download.`,
                    });
                }

                return;
            }

            if (cancelled) {
                return;
            }

            if (!can.allowed) {
                setState({ step: 'allow' });
            } else if (can.lastError) {
                setState({ step: 'error', message: can.lastError });
            } else {
                setState({ step: 'countdown', seconds: 5 });
            }
        };

        void check();

        // Back from Android's settings after allowing it: check again.
        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                void check();
            }
        };
        document.addEventListener('visibilitychange', onVisible);

        return () => {
            cancelled = true;
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [update.sha256]);

    // A few seconds' warning (the app closes while it updates), then install.
    useEffect(() => {
        if (state.step !== 'countdown') {
            return;
        }

        if (state.seconds <= 0) {
            setState({ step: 'installing' });
            void (async () => {
                try {
                    const updater = (await appUpdater())?.api;
                    await updater?.install({
                        url,
                        sha256: update.sha256 ?? '',
                    });
                } catch (e) {
                    setState({
                        step: 'error',
                        message:
                            e instanceof Error
                                ? e.message
                                : 'The update didn’t install.',
                    });
                }
            })();

            return;
        }

        const t = window.setTimeout(
            () => setState({ step: 'countdown', seconds: state.seconds - 1 }),
            1000,
        );

        return () => window.clearTimeout(t);
    }, [state, url, update.sha256]);

    const browserDownload = async () => {
        try {
            // Opens in the phone's browser, which downloads the APK and offers to install it.
            const { Browser } = await import('@capacitor/browser');
            await Browser.open({ url });
        } catch {
            window.location.href = url;
        }
    };

    const skip = () => {
        try {
            localStorage.setItem(
                'android-update-skipped',
                String(update.version_code),
            );
        } catch {
            // ignore
        }

        onHide();
    };

    if (state.step === 'checking') {
        return null;
    }

    const text: Record<UpdateState['step'], string> = {
        checking: '',
        browser: 'Tap Download, then Install.',
        allow: 'Allow this app to install its own updates (once) — then updates install by themselves.',
        countdown: `Updating in ${state.step === 'countdown' ? state.seconds : 0}s… The app closes for a moment; open it again.`,
        installing: 'Installing… The app closes for a moment; open it again.',
        error: state.step === 'error' ? state.message : '',
    };

    return (
        <div className="fixed inset-x-3 bottom-20 z-40 flex items-center gap-3 rounded-xl border bg-background p-3 shadow-lg md:inset-x-auto md:right-4 md:bottom-4 md:max-w-sm">
            <Download className="size-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">
                    App update: version {update.version_name}
                    {update.test ? ' (test build)' : ''}
                </p>
                <p className="text-muted-foreground">{text[state.step]}</p>
            </div>
            {state.step === 'browser' && (
                <Button size="sm" onClick={browserDownload}>
                    Download
                </Button>
            )}
            {state.step === 'allow' && (
                <Button
                    size="sm"
                    onClick={() =>
                        void appUpdater().then((u) => u?.api.openSettings())
                    }
                >
                    Allow
                </Button>
            )}
            {state.step === 'error' && (
                <>
                    <Button
                        size="sm"
                        onClick={() =>
                            setState({ step: 'countdown', seconds: 0 })
                        }
                    >
                        Try again
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={browserDownload}
                    >
                        Download
                    </Button>
                </>
            )}
            {state.step !== 'installing' && (
                <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Not now"
                    onClick={skip}
                >
                    <X />
                </Button>
            )}
        </div>
    );
}
