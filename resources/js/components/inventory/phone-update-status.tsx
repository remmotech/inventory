import { RefreshCw, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    CHECK_UPDATE_EVENT,
    isNativeApp,
    phoneUpdateStatus,
} from '@/components/native-app';
import { friendlyUpdateError } from '@/components/native-app';
import type { PhoneUpdateStatus } from '@/components/native-app';

/** Settings → Android app: what this phone sees, and why an update would or wouldn't show. */
export function PhoneUpdateStatusPanel() {
    const [status, setStatus] = useState<PhoneUpdateStatus | null>(null);
    const [busy, setBusy] = useState(false);
    const native = typeof window !== 'undefined' && isNativeApp();

    const load = useCallback(async () => {
        setBusy(true);

        try {
            setStatus(await phoneUpdateStatus());
        } finally {
            setBusy(false);
        }
    }, []);

    useEffect(() => {
        if (native) {
            void load();
        }
    }, [native, load]);

    if (!native) {
        return (
            <div className="rounded-xl border p-4 text-sm text-muted-foreground">
                <p className="flex items-center gap-2 font-medium text-foreground">
                    <Smartphone className="size-4" /> This phone
                </p>
                Open this page inside the Android app to see the phone’s version
                and check for updates.
            </div>
        );
    }

    const verdict = (() => {
        if (!status) {
            return 'Checking…';
        }

        if (status.problem) {
            return status.problem;
        }

        if (!status.serverBuild) {
            return 'No app version is published on the server.';
        }

        if (status.serverBuild <= status.installedBuild) {
            return 'This phone is up to date.';
        }

        if (!status.updater) {
            return 'An update is available. This app version is too old to install it by itself, so the banner offers a download.';
        }

        if (status.allowed === false) {
            return 'An update is available. The banner will ask you to Allow installing updates once.';
        }

        if (status.lastError) {
            return `An update is available. The last try failed: ${friendlyUpdateError(status.lastError)}`;
        }

        return 'An update is available and will install by itself.';
    })();

    const rows: [string, string][] = status
        ? [
              [
                  'On this phone',
                  `${status.installedName} (build ${status.installedBuild})`,
              ],
              [
                  'On the server',
                  status.serverBuild
                      ? `${status.serverName} (build ${status.serverBuild})`
                      : 'nothing published',
              ],
              [
                  'Updates itself',
                  status.updater
                      ? status.allowed
                          ? 'Yes, allowed'
                          : 'Yes, needs Allow once'
                      : 'No (1.1.0 or older)',
              ],
              ...(status.skippedBuild
                  ? ([['Skipped', `build ${status.skippedBuild}`]] as [
                        string,
                        string,
                    ][])
                  : []),
          ]
        : [];

    return (
        <div className="space-y-3 rounded-xl border p-4">
            <p className="flex items-center gap-2 font-medium">
                <Smartphone className="size-4" /> This phone
            </p>
            {rows.length > 0 && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                    {rows.map(([k, v]) => (
                        <div key={k} className="contents">
                            <dt className="text-muted-foreground">{k}</dt>
                            <dd>{v}</dd>
                        </div>
                    ))}
                </dl>
            )}
            <p className="text-sm">{verdict}</p>
            <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                    window.dispatchEvent(new Event(CHECK_UPDATE_EVENT));
                    void load();
                }}
            >
                <RefreshCw className={busy ? 'animate-spin' : ''} /> Check for
                updates now
            </Button>
        </div>
    );
}
