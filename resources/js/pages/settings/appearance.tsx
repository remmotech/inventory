import { Head } from '@inertiajs/react';
import { Gauge } from 'lucide-react';
import AppearanceTabs from '@/components/appearance-tabs';
import Heading from '@/components/heading';
import { setShowCallQuality, useShowCallQuality } from '@/lib/call-quality';
import { cn } from '@/lib/utils';
import { edit as editAppearance } from '@/routes/appearance';

export default function Appearance() {
    const showQuality = useShowCallQuality();

    return (
        <>
            <Head title="Appearance settings" />

            <h1 className="sr-only">Appearance settings</h1>

            <div className="space-y-6">
                <Heading
                    variant="small"
                    title="Appearance settings"
                    description="Update the appearance settings for your account"
                />
                <AppearanceTabs />
            </div>

            <div className="mt-10 space-y-4 border-t pt-8">
                <Heading
                    variant="small"
                    title="Calls"
                    description="What shows on the screen during a call (on this device)."
                />
                <button
                    type="button"
                    role="switch"
                    aria-checked={showQuality}
                    onClick={() => setShowCallQuality(!showQuality)}
                    className="flex w-full items-center gap-3 rounded-xl border bg-card p-4 text-left transition hover:bg-muted/50"
                >
                    <Gauge className="size-5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">
                            Show call quality
                        </span>
                        <span className="block text-xs text-muted-foreground">
                            The video resolution (e.g. 1280×720 HD), frame rate,
                            speed and delay, in the corner of a call. You can
                            also tap the gauge button during a call.
                        </span>
                    </span>
                    <span
                        className={cn(
                            'relative h-6 w-11 shrink-0 rounded-full transition',
                            showQuality
                                ? 'bg-[#F07569]'
                                : 'bg-muted-foreground/30',
                        )}
                    >
                        <span
                            className={cn(
                                'absolute top-0.5 size-5 rounded-full bg-white shadow transition-all',
                                showQuality ? 'left-[1.375rem]' : 'left-0.5',
                            )}
                        />
                    </span>
                </button>
            </div>
        </>
    );
}

Appearance.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings' },
        {
            title: 'Appearance',
            href: editAppearance(),
        },
    ],
};
