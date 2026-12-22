import { Head } from '@inertiajs/react';
import { Clock, ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PageHeader, PageShell } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';

/** The staff time tracker. */
const CLOCK_URL = 'https://clock.remmotech.com/clock';

/**
 * Remmo Clock signs in with Google, and Google refuses its sign-in inside another page or an
 * app's web view (that's the 403). So: in the Android app it opens in the in-app browser
 * (a panel over the app, using the phone's Google account); on a computer, in a new tab.
 */
async function openClock(): Promise<'app' | 'tab'> {
    try {
        const { Capacitor } = await import('@capacitor/core');

        if (Capacitor.isNativePlatform()) {
            const { Browser } = await import('@capacitor/browser');
            await Browser.open({ url: CLOCK_URL, toolbarColor: '#F07569' });

            return 'app';
        }
    } catch {
        // fall through to a new tab
    }

    window.open(CLOCK_URL, '_blank', 'noopener');

    return 'tab';
}

export default function ToolsClock() {
    const [native, setNative] = useState(false);

    // In the app: open it right away.
    useEffect(() => {
        void import('@capacitor/core').then(({ Capacitor }) => {
            if (Capacitor.isNativePlatform()) {
                setNative(true);
                void openClock();
            }
        });
    }, []);

    return (
        <>
            <Head title="Remmo Clock" />
            <PageShell className="max-w-xl">
                <PageHeader
                    title="Remmo Clock"
                    description="Staff time tracker: clock in and out."
                />
                <div className="flex flex-col items-center gap-4 rounded-xl border bg-card p-8 text-center shadow-sm">
                    <span className="flex size-16 items-center justify-center rounded-2xl bg-[#F07569] text-white">
                        <Clock className="size-8" />
                    </span>
                    <p className="text-sm text-muted-foreground">
                        {native
                            ? 'Opens over the app. Close it with the X to come back here.'
                            : 'Opens in a new tab, where you can sign in with Google.'}
                    </p>
                    <Button size="lg" onClick={() => void openClock()}>
                        <ExternalLink /> Open Remmo Clock
                    </Button>
                </div>
            </PageShell>
        </>
    );
}

ToolsClock.layout = {
    breadcrumbs: [
        { title: 'Tools', href: '/tools' },
        { title: 'Remmo Clock', href: '/tools/clock' },
    ],
};
