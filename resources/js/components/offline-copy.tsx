import { usePage } from '@inertiajs/react';
import { useEffect } from 'react';
import { warmOfflineCopy } from '@/lib/offline';

/** Keeps the offline copy of the main pages fresh while online (see lib/offline.ts). */
export function OfflineCopy() {
    const page = usePage<{ auth?: { user?: { id: number } } }>();
    const userId = page.props.auth?.user?.id;
    const version = page.version ?? '';

    useEffect(() => {
        if (!userId) {
            return;
        }

        // A little after the page settles, and whenever the connection comes back.
        const run = () => void warmOfflineCopy(userId, version);
        const t = window.setTimeout(run, 4000);
        window.addEventListener('online', run);

        return () => {
            window.clearTimeout(t);
            window.removeEventListener('online', run);
        };
    }, [userId, version]);

    return null;
}
