import { Head } from '@inertiajs/react';
import { ExternalLink, Loader2, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

/** The staff time tracker, shown inside the app. */
export const CLOCK_URL = 'https://clock.remmotech.com/clock';

export default function ToolsClock() {
    const frame = useRef<HTMLIFrameElement>(null);
    const [loading, setLoading] = useState(true);
    const [slow, setSlow] = useState(false);
    const [key, setKey] = useState(0);

    // Still nothing after a while: offer to open it on its own.
    useEffect(() => {
        setLoading(true);
        setSlow(false);
        const t = window.setTimeout(() => setSlow(true), 8000);

        return () => window.clearTimeout(t);
    }, [key]);

    return (
        <>
            <Head title="Remmo Clock" />
            <div className="flex h-[calc(100dvh-4rem-var(--call-bar,0px))] min-h-0 flex-col">
                <div className="flex items-center gap-2 border-b px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate font-medium">
                        Remmo Clock
                    </span>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setKey((k) => k + 1)}
                        aria-label="Reload"
                    >
                        <RotateCw /> Reload
                    </Button>
                    <Button variant="ghost" size="sm" asChild>
                        <a
                            href={CLOCK_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            <ExternalLink /> Open separately
                        </a>
                    </Button>
                </div>
                <div className="relative min-h-0 flex-1">
                    {loading && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
                            <Loader2 className="size-6 animate-spin" />
                            {slow && (
                                <p>
                                    Taking a while. If it doesn’t show, the
                                    clock site may not allow being shown inside
                                    another page: use{' '}
                                    <span className="font-medium">
                                        Open separately
                                    </span>{' '}
                                    above.
                                </p>
                            )}
                        </div>
                    )}
                    <iframe
                        key={key}
                        ref={frame}
                        src={CLOCK_URL}
                        title="Remmo Clock"
                        onLoad={() => setLoading(false)}
                        allow="geolocation; camera; clipboard-read; clipboard-write"
                        className="relative size-full border-0 bg-background"
                    />
                </div>
            </div>
        </>
    );
}

ToolsClock.layout = {
    breadcrumbs: [
        { title: 'Tools', href: '/tools' },
        { title: 'Remmo Clock', href: '/tools/clock' },
    ],
};
