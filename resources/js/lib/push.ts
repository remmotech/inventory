import { router } from '@inertiajs/react';
import { toast } from 'sonner';

/**
 * Push notifications inside the Android app.
 *
 * Only APKs built with the Firebase file (google-services.json) can receive pushes; the
 * build marks those with "RemmoPush" in the WebView's user agent. Older or unconfigured
 * builds skip all of this — asking Firebase for a token there would crash the app.
 */
let started = false;

export function pushSupported(): boolean {
    return (
        typeof navigator !== 'undefined' &&
        navigator.userAgent.includes('RemmoPush/')
    );
}

function xsrfToken(): string {
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);

    return match ? decodeURIComponent(match[1]) : '';
}

/** Only follow links to pages of this app, never to other sites. */
function safePath(url: unknown): string | null {
    return typeof url === 'string' && /^\/(?!\/)/.test(url) ? url : null;
}

/** Ask for permission once, register this phone with the server, open alerts when tapped. */
export async function startPush(): Promise<void> {
    if (started || !pushSupported()) {
        return;
    }

    started = true;

    const { PushNotifications } = await import('@capacitor/push-notifications');

    // Tapping a notification opens the rental / tracker / item it is about.
    await PushNotifications.addListener(
        'pushNotificationActionPerformed',
        (action) => {
            const path = safePath(action.notification.data?.url);

            if (path) {
                router.visit(path);
            }
        },
    );

    // A push while the app is open: Android shows no system notification then, so show it
    // in the app instead (tap "Open" to go to it) and refresh the alert badge.
    await PushNotifications.addListener(
        'pushNotificationReceived',
        (notification) => {
            // An end-to-end chat message: the open app already shows its own note.
            if (
                notification.data?.type === 'e2e-chat' ||
                notification.data?.type === 'call' ||
                notification.data?.type === 'call-end'
            ) {
                return;
            }

            const path = safePath(notification.data?.url);

            toast(notification.title ?? 'Notification', {
                description: notification.body,
                duration: 8000,
                action: path
                    ? { label: 'Open', onClick: () => router.visit(path) }
                    : undefined,
            });
            router.reload({ only: ['unreadAlerts'] });
        },
    );

    await PushNotifications.addListener('registration', async ({ value }) => {
        try {
            await fetch('/push/devices', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-XSRF-TOKEN': xsrfToken(),
                },
                body: JSON.stringify({ token: value, name: deviceName() }),
            });
            // End-to-end chats: this phone's notification key, so it can show the text.
            const { registerPushKey } = await import('@/lib/e2e');
            await registerPushKey(value);
        } catch {
            // Offline: it registers again next time the app opens.
        }
    });

    await PushNotifications.createChannel({
        id: 'alerts',
        name: 'Inventory alerts',
        description: 'Rentals due, tracker batteries and low stock',
        importance: 4,
        visibility: 1,
    }).catch(() => undefined);

    let permission = await PushNotifications.checkPermissions();

    if (
        permission.receive === 'prompt' ||
        permission.receive === 'prompt-with-rationale'
    ) {
        permission = await PushNotifications.requestPermissions();
    }

    if (permission.receive === 'granted') {
        await PushNotifications.register();
    }
}

/** e.g. "Samsung SM-S711U" from the WebView's user agent; good enough to tell phones apart. */
function deviceName(): string {
    const m = navigator.userAgent.match(
        /Android [\d.]+; ([^;)]+?)(?: Build|\))/,
    );

    return m ? m[1].trim().slice(0, 120) : 'Android phone';
}
