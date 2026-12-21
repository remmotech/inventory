/*
 * Offline copy of the app (service worker).
 *
 * While online, pages come from the server as usual and a copy is kept on this device.
 * With no connection, the copy is used, so you can still move between pages and save
 * sales, rentals and new items as drafts (sent by themselves when back online).
 *
 *   - Page data (Inertia) and full page loads: network first, the saved copy if offline
 *     (or if the server takes more than a few seconds).
 *   - The built app files (/build/...): saved once (their names change with every version).
 *   - Nothing that changes things (POST etc.), no scanning look-ups, chat messages or updates.
 *   - Signing out clears the saved pages.
 */
const PAGES = 'remmo-pages-v1';
const FILES = 'remmo-files-v1';
const SLOW_MS = 6000;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            const keep = [PAGES, FILES];
            for (const name of await caches.keys()) {
                if (!keep.includes(name)) {
                    await caches.delete(name);
                }
            }
            await self.clients.claim();
        })(),
    );
});

// The app asks: forget the saved pages (signed out, or another person signed in).
self.addEventListener('message', (event) => {
    if (event.data === 'clear-pages') {
        event.waitUntil(caches.delete(PAGES));
    }
});

/**
 * Pages are saved under their address plus what kind of answer it is (page data, or the
 * whole page). A query mark, not "#…": the cache ignores the part after #.
 */
function pageKey(url, inertia) {
    const key = new URL(url.pathname + url.search, url.origin);
    key.searchParams.set('__offline', inertia ? 'data' : 'html');
    return new Request(key.toString());
}

const NEVER = [
    /^\/scan\/lookup/,
    /^\/chat\/\d+\/messages/,
    /^\/broadcasting\//,
    /^\/app\//,
    /^\/up$/,
    /^\/sw\.js$/,
    /^\/storage\//,
    /^\/login/,
    /^\/logout/,
    /^\/welcome/,
];

self.addEventListener('fetch', (event) => {
    const req = event.request;
    const url = new URL(req.url);

    if (url.origin !== self.location.origin) {
        return;
    }

    // Signing out: let it through, then forget the saved pages.
    if (req.method === 'POST' && url.pathname === '/logout') {
        event.respondWith(fetch(req).finally(() => caches.delete(PAGES)));

        return;
    }

    if (req.method !== 'GET' || NEVER.some((re) => re.test(url.pathname))) {
        return;
    }

    // App files: keep the first copy (versioned names).
    if (url.pathname.startsWith('/build/')) {
        event.respondWith(
            caches.open(FILES).then(async (cache) => {
                const hit = await cache.match(req);
                if (hit) {
                    return hit;
                }
                const res = await fetch(req);
                if (res.ok) {
                    cache.put(req, res.clone());
                }
                return res;
            }),
        );

        return;
    }

    const inertia = req.headers.get('X-Inertia') === 'true';
    // The app saving a whole page for opening offline (see resources/js/lib/offline.ts).
    const warmHtml = req.headers.get('X-Offline-Warm') === 'html';
    const page = req.mode === 'navigate' || inertia || warmHtml;

    // Partial reloads (e.g. a refreshed list) aren't whole pages: don't save those.
    if (
        !page ||
        req.headers.get('X-Inertia-Partial-Data') ||
        req.headers.get('X-Inertia-Partial-Except')
    ) {
        return;
    }

    event.respondWith(pageResponse(req, url, inertia));
});

async function pageResponse(req, url, inertia) {
    const cache = await caches.open(PAGES);
    const key = pageKey(url, inertia);
    const saved = await cache.match(key, { ignoreVary: true });

    const network = fetch(req).then((res) => {
        // Only real pages: not redirects (e.g. to sign in) or errors.
        if (res.ok && res.type === 'basic' && !res.redirected) {
            cache.put(key, res.clone());
        }
        return res;
    });
    // If a saved copy answers first and the network then fails, that's fine.
    network.catch(() => undefined);

    try {
        if (!saved) {
            return await network;
        }

        // A saved copy exists: don't keep a slow connection waiting forever.
        return await Promise.race([
            network,
            new Promise((resolve) => setTimeout(() => resolve(saved), SLOW_MS)),
        ]);
    } catch {
        if (saved) {
            return saved;
        }

        // Opening the app with no connection at an address never saved: the dashboard.
        if (!inertia) {
            const home = await cache.match(
                pageKey(new URL('/dashboard', url.origin), false),
                { ignoreVary: true },
            );
            if (home) {
                return home;
            }
        }

        return Response.error();
    }
}
