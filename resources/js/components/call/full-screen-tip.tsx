import { PhoneCall, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { callNative } from '@/lib/call-native';

const KEY = 'calls.full-screen-tip-dismissed';

/**
 * Android 14+: calls ring full screen (over the lock screen) only once you allow it. Without
 * it they still ring, as a notification. Shown once in Chat until allowed or dismissed.
 */
export function FullScreenCallsTip() {
    const [show, setShow] = useState(false);

    useEffect(() => {
        let gone = false;

        const check = () =>
            void callNative().then(async (api) => {
                if (!api || gone) {
                    return;
                }

                let dismissed = false;

                try {
                    dismissed = localStorage.getItem(KEY) === '1';
                } catch {
                    // no storage: show it
                }

                const { allowed } = await api.fullScreenAllowed();
                setShow(!allowed && !dismissed);
            });

        check();
        const onVisible = () =>
            document.visibilityState === 'visible' && check();
        document.addEventListener('visibilitychange', onVisible);

        return () => {
            gone = true;
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, []);

    if (!show) {
        return null;
    }

    return (
        <div className="flex items-start gap-3 border-b bg-emerald-50 p-3 text-sm text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100">
            <PhoneCall className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0 flex-1">
                <p className="font-medium">Let calls ring full screen</p>
                <p className="text-xs opacity-80">
                    So calls show over the lock screen, like a phone call.
                </p>
                <Button
                    size="sm"
                    className="mt-2"
                    onClick={() =>
                        void callNative().then((api) =>
                            api?.openFullScreenSettings(),
                        )
                    }
                >
                    Allow
                </Button>
            </div>
            <button
                type="button"
                aria-label="Not now"
                className="opacity-60"
                onClick={() => {
                    try {
                        localStorage.setItem(KEY, '1');
                    } catch {
                        // fine
                    }

                    setShow(false);
                }}
            >
                <X className="size-4" />
            </button>
        </div>
    );
}
