import { Link, usePage } from '@inertiajs/react';
import { ScanLine } from 'lucide-react';

/**
 * Big round "Scan" button in the bottom-right corner on phones.
 * Hidden on the scan page itself, in chat (it would cover the message box) and on forms.
 */
export function ScanFab() {
    const { url } = usePage();
    const path = url.split('?')[0];

    if (
        path === '/scan' ||
        path.startsWith('/chat') ||
        // Settings and admin pages: nothing to scan, and it would cover the last rows.
        /^\/(settings|admin|locations|categories|points|tools)(\/|$)/.test(
            path,
        ) ||
        /\/(create|edit)$/.test(path)
    ) {
        return null;
    }

    return (
        <Link
            href="/scan"
            aria-label="Scan a barcode or QR code"
            className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 flex size-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-background transition active:scale-95 lg:hidden"
        >
            <ScanLine className="size-7" />
        </Link>
    );
}
