import { router, usePage } from '@inertiajs/react';
import { ArrowLeft } from 'lucide-react';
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

function recordVisit(path: string): void {
    const stack = readStack();
    const last = stack[stack.length - 1];

    if (last === path) {
        return; // Same page (filters, sorting, polling reloads).
    }

    if (stack[stack.length - 2] === path) {
        stack.pop(); // Went back one page.
    } else {
        stack.push(path);
    }

    writeStack(stack);
}

if (typeof window !== 'undefined') {
    recordVisit(window.location.pathname);
    router.on('navigate', () => recordVisit(window.location.pathname));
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

    if (path === home || path === '/') {
        return null;
    }

    const goBack = () => {
        if (readStack().length > 1) {
            window.history.back();

            return;
        }

        const parent = breadcrumbs[breadcrumbs.length - 2];
        router.visit(parent ? hrefToString(parent.href) : home);
    };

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
