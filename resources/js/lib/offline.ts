/**
 * The offline copy of the app (public/sw.js): registered once, and while online the main
 * pages and their code are saved on this device, so they open without a connection.
 */

/** Pages that should always open offline (Sell / Rent / Add item save drafts there). */
const OFFLINE_PAGES = [
    '/dashboard',
    '/items',
    '/items/create',
    '/scan',
    '/sales',
    '/sales/create',
    '/rentals',
    '/rentals/create',
    '/customers',
    '/alerts',
    '/trackers',
    '/tools/calculator',
];

const WARM_EVERY_MS = 10 * 60_000;

export function registerOfflineCopy() {
    if (
        typeof window === 'undefined' ||
        !('serviceWorker' in navigator) ||
        !window.isSecureContext
    ) {
        return;
    }

    void navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch(() => undefined);
}

/** Forget saved pages (another person signed in on this device). */
function clearSavedPages() {
    void navigator.serviceWorker?.ready
        .then((reg) => reg.active?.postMessage('clear-pages'))
        .catch(() => undefined);
}

let warming = false;

/**
 * While online and signed in: fetch the main pages (data and code) so they're saved.
 * At most every 10 minutes; quietly skipped if anything fails.
 */
export async function warmOfflineCopy(userId: number, inertiaVersion: string) {
    if (
        warming ||
        !navigator.onLine ||
        !('serviceWorker' in navigator) ||
        !navigator.serviceWorker.controller
    ) {
        return;
    }

    try {
        const owner = localStorage.getItem('offline.user');

        if (owner && owner !== String(userId)) {
            clearSavedPages();
            localStorage.removeItem('offline.warmed');
        }

        localStorage.setItem('offline.user', String(userId));

        const last = Number(localStorage.getItem('offline.warmed') ?? 0);

        if (Date.now() - last < WARM_EVERY_MS) {
            return;
        }

        localStorage.setItem('offline.warmed', String(Date.now()));
    } catch {
        return;
    }

    warming = true;

    try {
        // The pages' code (each page is its own file).
        const pages = import.meta.glob('../pages/**/*.tsx');
        await Promise.allSettled(
            [
                'dashboard',
                'items/index',
                'items/form',
                'items/show',
                'scan/index',
                'sales/index',
                'sales/form',
                'rentals/index',
                'rentals/form',
                'customers/index',
                'alerts/index',
                'trackers/index',
                'tools/calculator',
            ]
                .map((name) => pages[`../pages/${name}.tsx`])
                .filter(Boolean)
                .map((load) => load()),
        );

        // The pages' data, one after another (gentle on the server).
        for (const url of OFFLINE_PAGES) {
            await fetch(url, {
                credentials: 'same-origin',
                headers: {
                    Accept: 'text/html, application/xhtml+xml',
                    'X-Inertia': 'true',
                    'X-Inertia-Version': inertiaVersion,
                    'X-Requested-With': 'XMLHttpRequest',
                },
            }).catch(() => undefined);
        }

        // And one whole page, for opening the app with no connection at all.
        await fetch('/dashboard', {
            credentials: 'same-origin',
            headers: { Accept: 'text/html', 'X-Offline-Warm': 'html' },
        }).catch(() => undefined);
    } finally {
        warming = false;
    }
}
