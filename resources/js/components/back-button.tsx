import { router, usePage } from '@inertiajs/react';
import { ArrowLeft } from 'lucide-react';
import { setMinimized } from '@/lib/calls';
import { Button } from '@/components/ui/button';
import { dashboard } from '@/routes';
import type { BreadcrumbItem } from '@/types';

/**
 * Remembers the pages visited inside the app during this tab's session, so
 * the back arrow only uses browser history when the previous entry is one of
 * our own pages. Otherwise (a link opened straight to an item, a fresh app
 * start) it goes "up" to the parent breadcrumb or the dashboard instead of
 * leaving the app.
 */
const STACK_KEY = 'inventory.nav-stack';

function readStack(): string[] {
    try {
        const raw = window.sessionStorage.getItem(STACK_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : [];

        return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
        return [];
    }
}

function writeStack(stack: string[]): void {
    try {
        window.sessionStorage.setItem(
            STACK_KEY,
            JSON.stringify(stack.slice(-50)),
        );
    } catch {
        // Storage can be unavailable (private mode); the arrow then falls back to "up".
    }
}

function recordVisit(path: string, replaced = false): void {
    const stack = readStack();
    const last = stack[stack.length - 1];

    if (last === path) {
        return; // Same page (filters, sorting, polling reloads).
    }

    if (replaced) {
        // Saved a form: the page you land on takes the form's place…
        stack[stack.length - 1] = path;

        // …and if that's the page you came from (e.g. back to the list), it's one step.
        if (stack[stack.length - 2] === path) {
            stack.pop();
        }
    } else if (stack[stack.length - 2] === path) {
        stack.pop(); // Went back one page.
    } else {
        stack.push(path);
    }

    writeStack(stack);
}

/**
 * Saving anything (POST/PUT/PATCH/DELETE) replaces the current page in the history instead
 * of adding one, so Back never returns into a form you already sent.
 */
let lastVisitReplaced = false;

if (typeof window !== 'undefined') {
    recordVisit(window.location.pathname);
    router.on('before', (event) => {
        const visit = event.detail.visit;

        if (visit.method !== 'get') {
            visit.replace = true;
        }

        lastVisitReplaced = visit.replace;
    });
    router.on('navigate', () => {
        recordVisit(window.location.pathname, lastVisitReplaced);
        lastVisitReplaced = false;
    });
}

/** Where "up" goes when there's no page of ours to go back to (set by the back arrow). */
let upHref: string | null = null;

/** Back: the previous page of ours, else "up" (parent page or the dashboard). */
export function goBack(): void {
    if (readStack().length > 1) {
        window.history.back();

        return;
    }

    router.visit(upHref ?? dashboard().url);
}

/**
 * Android's own back button does the same as the arrow; on the dashboard it puts the app
 * in the background (like other apps) instead of going nowhere.
 */
if (typeof window !== 'undefined') {
    const cap = (
        window as unknown as {
            Capacitor?: { isNativePlatform?: () => boolean };
        }
    ).Capacitor;

    if (cap?.isNativePlatform?.()) {
        void import('@capacitor/app')
            .then(({ App }) =>
                App.addListener('backButton', () => {
                    const path = window.location.pathname;

                    // On the call screen: shrink the call to the bar (it keeps going).
                    if (document.querySelector('[data-call-screen]')) {
                        setMinimized(true);

                        return;
                    }

                    // An open dialog or menu closes first (as Escape does).
                    if (
                        document.querySelector(
                            '[role="dialog"][data-state="open"]',
                        )
                    ) {
                        document.dispatchEvent(
                            new KeyboardEvent('keydown', {
                                key: 'Escape',
                                bubbles: true,
                            }),
                        );

                        return;
                    }

                    if (path === dashboard().url || path === '/') {
                        void App.minimizeApp();

                        return;
                    }

                    goBack();
                }),
            )
            .catch(() => undefined);
    }
}

function hrefToString(href: BreadcrumbItem['href']): string {
    return typeof href === 'string' ? href : href.url;
}

export function BackButton({
    breadcrumbs = [],
}: {
    breadcrumbs?: BreadcrumbItem[];
}) {
    const { url } = usePage();
    const home = dashboard().url;
    const path = url.split(/[?#]/)[0];

    // "Up" for this page: its parent in the breadcrumbs, else the dashboard.
    const parent = breadcrumbs[breadcrumbs.length - 2];
    upHref = parent ? hrefToString(parent.href) : home;

    if (path === home || path === '/') {
        return null;
    }

    return (
        <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 shrink-0"
            onClick={goBack}
            aria-label="Go back"
            title="Back"
        >
            <ArrowLeft className="size-5" />
        </Button>
    );
}
