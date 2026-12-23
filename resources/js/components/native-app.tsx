import { router, usePage } from '@inertiajs/react';
import { Download, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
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
        /** 1.2.2+: ['background'] — downloads in the background, installs when idle. */
        features?: string[];
        readySha256?: string | null;
        downloading?: boolean;
    }>;
    openSettings(): Promise<void>;
    /** 1.2.0–1.2.1: download and install in one go (the app closes). */
    install(options: {
        url: string;
        sha256: string;
    }): Promise<{ started: boolean }>;
    download(options: {
        url: string;
        sha256: string;
        version: string;
    }): Promise<{ ready: boolean }>;
    installWhenIdle(): Promise<void>;
    /** 1.2.4+: show "Updated to …" after a quiet update while the app was closed. */
    setOptions(options: { notifyUpdated: boolean }): Promise<void>;
    installNow(): Promise<void>;
    addListener(
        event: 'downloadProgress',
        listener: (p: { percent: number }) => void,
    ): Promise<{ remove: () => Promise<void> }>;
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
type HomeApi = {
    getShortcut(): Promise<{ path: string | null }>;
    updateWidget(data: Record<string, string | boolean>): Promise<void>;
    addListener(
        event: 'shortcut',
        cb: (e: { path: string }) => void,
    ): Promise<{ remove: () => void }>;
};

/** The phone's home screen: keep the widget's numbers fresh, and follow long-press shortcuts. */
function useHomeScreen() {
    useEffect(() => {
        if (!isNativeApp()) {
            return;
        }

        let home: HomeApi | null = null;
        let sub: { remove: () => void } | null = null;
        const refresh = () =>
            void fetch('/me/widget', {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            })
                .then((r) => (r.ok ? r.json() : null))
                .then((d) => {
                    if (d && home) {
                        void home
                            .updateWidget({
                                clock: !!d.clock,
                                percent:
                                    d.percent === null ? '' : String(d.percent),
                                level: d.level ?? '',
                                hours: d.hours ?? '',
                                remmies: String(d.remmies ?? 0),
                                name: d.name ?? '',
                            })
                            .catch(() => undefined);
                    }
                })
                .catch(() => undefined);
        const go = (path: string | null) => {
            if (
                path &&
                path.startsWith('/') &&
                path !== window.location.pathname
            ) {
                router.visit(path);
            }
        };

        void import('@capacitor/core').then(async ({ registerPlugin }) => {
            home = registerPlugin<HomeApi>('Home');

            try {
                // Older app versions don't have it: nothing happens.
                go((await home.getShortcut()).path);
                sub = await home.addListener('shortcut', (e) => go(e.path));
            } catch {
                home = null;

                return;
            }

            refresh();
        });

        const t = window.setInterval(refresh, 10 * 60_000);
        const onVisible = () =>
            document.visibilityState === 'visible' && refresh();
        document.addEventListener('visibilitychange', onVisible);

        return () => {
            window.clearInterval(t);
            document.removeEventListener('visibilitychange', onVisible);
            sub?.remove();
        };
    }, []);
}

export function NativeAppBridge() {
    const [update, setUpdate] = useState<Latest | null>(null);
    const [hidden, setHidden] = useState(false);

    useRefreshOnReturn();
    useHomeScreen();

    // Tell the phone whether this person wants "Updated to …" after a quiet update while the
    // app was closed (Settings → Notifications → New Android app version).
    const pushAlerts = (
        usePage().props as {
            auth?: { user?: { push_alerts?: string[] | null } };
        }
    ).auth?.user?.push_alerts;
    const notifyUpdated =
        Array.isArray(pushAlerts) && pushAlerts.includes('app_update');

    useEffect(() => {
        if (!isNativeApp()) {
            return;
        }

        void appUpdater()
            .then((u) => u?.api.setOptions({ notifyUpdated }))
            .catch(() => undefined); // older app versions don't have it
    }, [notifyUpdated]);

    // Opened on a new version: say so once.
    useEffect(() => {
        if (!isNativeApp()) {
            return;
        }

        void (async () => {
            try {
                const { App } = await import('@capacitor/app');
                const info = await App.getInfo();
                const before = localStorage.getItem('android-last-version');
                localStorage.setItem('android-last-version', info.version);

                if (before && before !== info.version) {
                    toast.success(`Updated to version ${info.version}`);
                }
            } catch {
                // ignore
            }
        })();
    }, []);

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

/** Phone errors in plain words (the raw text stays at the end for an admin). */
export function friendlyUpdateError(message: string): string {
    if (
        /allocat|ENOSPC|no space|not enough space|insufficient storage/i.test(
            message,
        )
    ) {
        // "Failed to allocate 5150183 because only 0 allocatable": how much it needed.
        const bytes = Number(/allocate (\d+)/i.exec(message)?.[1] ?? 0);
        const need = bytes
            ? ` It needs about ${Math.max(1, Math.ceil((bytes * 2) / 1_048_576))} MB free.`
            : '';

        return `Your phone is out of storage space, so the update can’t be saved.${need} Free up some space (Settings → Storage), then tap Try again.`;
    }

    return message;
}

type UpdateState =
    | { step: 'checking' }
    | { step: 'browser' } // older app: download in the browser
    | { step: 'allow' } // needs "Install unknown apps" once
    | { step: 'countdown'; seconds: number } // 1.2.0–1.2.1: install now, app closes
    | { step: 'installing' }
    | { step: 'downloading'; percent: number } // 1.2.2+: in the background
    | { step: 'ready' } // 1.2.2+: installs when the app is left alone
    | { step: 'restarting' } // 1.2.2+: "Restart now"
    | { step: 'retrying' }
    | { step: 'error'; message: string };

/**
 * A newer app version.
 *  - 1.2.2+: downloads in the background with a small progress bar while you keep working,
 *    then installs once the app has been in the background for a minute (or "Restart now",
 *    and the app reopens itself).
 *  - 1.2.0–1.2.1: installs itself after a short countdown; the app closes, open it again.
 *  - Older: download in the browser.
 */
function UpdateBanner({
    update,
    onHide,
}: {
    update: Latest;
    onHide: () => void;
}) {
    const [state, setState] = useState<UpdateState>({ step: 'checking' });
    const [minimized, setMinimized] = useState(false);
    const started = useRef(false);
    const url = new URL(
        update.url ?? '/app/android/download',
        window.location.origin,
    ).toString();

    // 1.2.2+: download in the background, then leave the install for when the app is idle.
    const startBackground = async (
        updater: AppUpdater,
        alreadyReady: boolean,
    ) => {
        if (started.current) {
            return;
        }

        started.current = true;

        try {
            if (!alreadyReady) {
                setState({ step: 'downloading', percent: 0 });
                const listener = await updater.addListener(
                    'downloadProgress',
                    ({ percent }) =>
                        setState((s) =>
                            s.step === 'downloading'
                                ? { step: 'downloading', percent }
                                : s,
                        ),
                );

                try {
                    await updater.download({
                        url,
                        sha256: update.sha256 ?? '',
                        version: update.version_name ?? '',
                    });
                } finally {
                    void listener.remove();
                }
            }

            await updater.installWhenIdle();
            setState((s) => (s.step === 'restarting' ? s : { step: 'ready' }));
        } catch (e) {
            started.current = false;
            setState({
                step: 'error',
                message:
                    e instanceof Error
                        ? e.message
                        : 'The update didn’t download.',
            });
        }
    };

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

            if (started.current) {
                return; // Already downloading / ready (a failed install resets this).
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
            } else if (
                can.features?.includes('background') &&
                can.lastError &&
                can.readySha256?.toLowerCase() === update.sha256?.toLowerCase()
            ) {
                // Downloaded, but the quiet install failed (e.g. phone storage full): say so,
                // and Try again installs the file that's already here.
                setState({ step: 'error', message: can.lastError });
            } else if (can.features?.includes('background')) {
                void startBackground(
                    updater,
                    can.readySha256?.toLowerCase() ===
                        update.sha256?.toLowerCase(),
                );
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
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [update.sha256]);

    // 1.2.0–1.2.1: a few seconds' warning (the app closes while it updates), then install.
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

    const restartNow = async () => {
        setState({ step: 'restarting' });

        try {
            const updater = (await appUpdater())?.api;
            await updater?.installNow();
        } catch (e) {
            // Not under way any more: Try again, or coming back to the app, can start over
            // straight away (no reload needed).
            started.current = false;
            setState({
                step: 'error',
                message:
                    e instanceof Error
                        ? e.message
                        : 'The update didn’t install.',
            });
        }
    };

    /**
     * Try again (e.g. after freeing space): if the update is already downloaded and checked,
     * install it now; otherwise download it again. Right away, no reload needed.
     */
    const tryAgain = async () => {
        setState({ step: 'retrying' });
        const updater = (await appUpdater().catch(() => null))?.api;
        const can = await updater
            ?.canInstall()
            .catch(
                () =>
                    null as Awaited<
                        ReturnType<AppUpdater['canInstall']>
                    > | null,
            );

        if (updater && can?.features?.includes('background')) {
            if (
                can.readySha256 &&
                can.readySha256.toLowerCase() === update.sha256?.toLowerCase()
            ) {
                await restartNow();

                return;
            }

            started.current = false;
            void startBackground(updater, false);
        } else {
            setState({ step: 'countdown', seconds: 0 });
        }
    };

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

    // "Restart now": a full-screen loader while the app swaps itself out.
    if (state.step === 'restarting') {
        return <UpdatingScreen version={update.version_name ?? ''} />;
    }

    // Downloading / ready can be tucked away; the download and the quiet install carry on.
    if (minimized && (state.step === 'downloading' || state.step === 'ready')) {
        return null;
    }

    const text: Record<UpdateState['step'], string> = {
        checking: '',
        browser: 'Tap Download, then Install.',
        allow: 'Allow this app to install its own updates (once) — then updates install by themselves.',
        countdown: `Updating in ${state.step === 'countdown' ? state.seconds : 0}s… The app closes for a moment; open it again.`,
        installing: 'Installing… The app closes for a moment; open it again.',
        retrying: 'Trying again…',
        downloading: `Downloading in the background… ${state.step === 'downloading' ? state.percent : 0}%. Keep working.`,
        ready: 'Ready. It installs by itself when you leave the app for a minute, or restart now.',
        restarting: '',
        error: state.step === 'error' ? friendlyUpdateError(state.message) : '',
    };

    return (
        <div className="fixed inset-x-3 bottom-20 z-40 rounded-xl border bg-background p-3 shadow-lg md:inset-x-auto md:right-4 md:bottom-4 md:max-w-sm">
            <div className="flex items-start gap-3">
                {state.step === 'downloading' || state.step === 'retrying' ? (
                    <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin text-primary" />
                ) : (
                    <Download className="mt-0.5 size-5 shrink-0 text-primary" />
                )}
                <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium">
                        App update: version {update.version_name}
                        {update.test ? ' (test build)' : ''}
                    </p>
                    <p className="text-muted-foreground">{text[state.step]}</p>
                </div>
                {state.step !== 'installing' && state.step !== 'retrying' && (
                    <Button
                        size="icon"
                        variant="ghost"
                        className="-mt-1 -mr-1 shrink-0"
                        aria-label={
                            state.step === 'downloading' ||
                            state.step === 'ready'
                                ? 'Hide'
                                : 'Not now'
                        }
                        onClick={
                            state.step === 'downloading' ||
                            state.step === 'ready'
                                ? () => setMinimized(true)
                                : skip
                        }
                    >
                        <X />
                    </Button>
                )}
            </div>
            {['browser', 'allow', 'ready', 'error'].includes(state.step) && (
                <div className="mt-2 flex flex-wrap justify-end gap-2 pl-8">
                    {state.step === 'browser' && (
                        <Button size="sm" onClick={browserDownload}>
                            Download
                        </Button>
                    )}
                    {state.step === 'allow' && (
                        <Button
                            size="sm"
                            onClick={() =>
                                void appUpdater().then((u) =>
                                    u?.api.openSettings(),
                                )
                            }
                        >
                            Allow
                        </Button>
                    )}
                    {state.step === 'ready' && (
                        <Button size="sm" onClick={() => void restartNow()}>
                            Restart now
                        </Button>
                    )}
                    {state.step === 'error' && (
                        <>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={browserDownload}
                            >
                                Download
                            </Button>
                            <Button size="sm" onClick={() => void tryAgain()}>
                                Try again
                            </Button>
                        </>
                    )}
                </div>
            )}
            {state.step === 'downloading' && (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                        className="h-full rounded-full bg-primary transition-[width] duration-300"
                        style={{ width: `${state.percent}%` }}
                    />
                </div>
            )}
        </div>
    );
}

/**
 * Full-screen "Updating…" while the app installs its new version. Android doesn't let an app
 * open itself again from the background, so it says to tap the notification.
 */
function UpdatingScreen({ version }: { version: string }) {
    return (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 bg-[#F07569] p-8 text-center text-white">
            <img
                src="/favicon.svg"
                alt=""
                className="size-20 rounded-2xl shadow-lg"
            />
            <div className="space-y-1">
                <p className="text-lg font-semibold">
                    Updating to version {version}
                </p>
                <p className="text-sm text-white/85">
                    The app closes for a moment. When it’s done, tap the “Remmo
                    Inventory is updated” notification (or the app icon) to open
                    it again.
                </p>
            </div>
            <div className="h-1.5 w-48 overflow-hidden rounded-full bg-white/30">
                <div className="h-full w-1/3 animate-[updating_1.2s_ease-in-out_infinite] rounded-full bg-white" />
            </div>
        </div>
    );
}
