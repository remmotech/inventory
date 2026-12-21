import { router } from '@inertiajs/react';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { draftableVisitPending } from '@/lib/drafts';
import type { FlashToast } from '@/types/ui';

/** Short, plain message for an error answer from the server. */
function errorMessage(status: number, data: unknown): string {
    const message =
        data && typeof data === 'object' && 'message' in data
            ? (data as { message: unknown }).message
            : null;
    const fromServer = typeof message === 'string' ? message : '';

    switch (true) {
        case status === 429:
            return 'Too many tries in a short time. Wait a minute and try again.';
        case status === 419:
            return 'This page was open too long. Refreshing it…';
        case status === 403:
            return fromServer || 'You don’t have access to that.';
        case status === 404:
            return 'That page or item doesn’t exist (any more).';
        case status === 503:
            return 'The app is being updated. Try again in a minute.';
        case status >= 500:
            return 'Something went wrong on the server. Try again; if it keeps happening, tell an admin.';
        default:
            return (
                fromServer || `The server answered with an error (${status}).`
            );
    }
}

export function useFlashToast(): void {
    useEffect(() => {
        return router.on('flash', (event) => {
            const flash = (event as CustomEvent).detail?.flash;
            const data = flash?.toast as FlashToast | undefined;

            if (!data) {
                return;
            }

            toast[data.type](data.message);
        });
    }, []);

    // Errors (too many requests, server errors, no access…) show as a message at the bottom
    // instead of a full-screen error page, so the page you're on keeps working.
    // While developing on your PC the full error page still shows, to help debugging.
    useEffect(() => {
        if (import.meta.env.DEV) {
            return;
        }

        const offHttp = router.on('httpException', (event) => {
            event.preventDefault();

            const { status, data } = event.detail.response;
            toast.error(errorMessage(status, data));

            if (status === 419) {
                window.setTimeout(() => window.location.reload(), 1500);
            }
        });

        const offNetwork = router.on('networkError', (event) => {
            event.preventDefault();

            // A form that saves an offline draft says so itself.
            if (draftableVisitPending()) {
                return;
            }

            toast.error(
                navigator.onLine
                    ? 'No connection to the server. Check your internet and try again.'
                    : 'You’re offline, and this page isn’t saved on this device yet. Sell, Rent, Add item, Scan and the main lists work offline.',
            );
        });

        return () => {
            offHttp();
            offNetwork();
        };
    }, []);
}
