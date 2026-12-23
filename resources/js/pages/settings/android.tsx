import { Head, usePage } from '@inertiajs/react';
import { Download, Smartphone } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import Heading from '@/components/heading';
import { AppInstalls } from '@/components/inventory/app-installs';
import type { InstallsData } from '@/components/inventory/app-installs';
import { PhoneUpdateStatusPanel } from '@/components/inventory/phone-update-status';
import { Button } from '@/components/ui/button';

type Latest = {
    version_code: number;
    version_name: string;
    size: number;
    sha256: string;
    test: boolean;
    published_at: string;
    release: string | null;
} | null;

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export default function AndroidSettings({
    latest,
    downloadUrl,
    serverUrl,
    repo,
    installs,
}: {
    latest: Latest;
    downloadUrl: string;
    serverUrl: string;
    repo: string;
    installs: InstallsData | null;
}) {
    // How to build a new version: only admins need that.
    const isAdmin =
        usePage<{ auth: { user: { is_admin?: boolean } | null } }>().props.auth
            .user?.is_admin === true;

    return (
        <>
            <Head title="Android app" />
            <div className="space-y-6">
                <Heading
                    variant="small"
                    title="Android app"
                    description="The app opens this server, so changes here show up in the app right away. Only the app shell itself needs the occasional update."
                />

                <PhoneUpdateStatusPanel />

                {latest ? (
                    <div className="flex flex-wrap items-center gap-5 rounded-lg border p-4">
                        <div className="rounded-lg bg-white p-2">
                            <QRCodeSVG value={downloadUrl} size={132} />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1 text-sm">
                            <p className="text-base font-medium">
                                Version {latest.version_name}{' '}
                                <span className="text-muted-foreground">
                                    (build {latest.version_code})
                                </span>
                            </p>
                            {latest.test && (
                                <p className="text-amber-700 dark:text-amber-400">
                                    Test build: made without the permanent
                                    signing key, so the next version won’t
                                    install over it.
                                </p>
                            )}
                            <p className="text-muted-foreground">
                                {mb(latest.size)} · published{' '}
                                {new Date(latest.published_at).toLocaleString()}
                            </p>
                            <p className="text-muted-foreground">
                                Scan the code with an Android phone to download
                                it.
                            </p>
                            <Button asChild className="mt-2">
                                <a href={downloadUrl}>
                                    <Download /> Download APK
                                </a>
                            </Button>
                        </div>
                    </div>
                ) : (
                    <p className="flex items-start gap-2 rounded-lg bg-muted p-4 text-sm">
                        <Smartphone className="mt-0.5 size-4 shrink-0" />
                        No Android app has been published on this server yet.
                        See below.
                    </p>
                )}

                <div className="space-y-3 text-sm">
                    <h3 className="font-medium">Installing on a phone</h3>
                    <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                        <li>
                            Open the download link (or scan the code) on the
                            phone and download the APK.
                        </li>
                        <li>
                            Tap the file. Android asks to allow installing apps
                            from this browser — allow it once.
                        </li>
                        <li>
                            Open{' '}
                            <b className="text-foreground">Remmo Inventory</b>{' '}
                            and log in. Allow the camera when you first scan.
                        </li>
                    </ol>
                    <p className="text-muted-foreground">
                        When a newer version is published here, the app shows
                        “App update available” with a Download button.
                    </p>
                </div>

                {isAdmin && (
                    <div className="space-y-3 text-sm">
                        <h3 className="font-medium">Building a new version</h3>
                        <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                            <li>
                                Change the version in{' '}
                                <code className="rounded bg-muted px-1">
                                    android/version
                                </code>{' '}
                                (e.g. 1.0.1) and push. GitHub ({repo}) builds
                                the APK; it opens{' '}
                                <code className="rounded bg-muted px-1">
                                    {serverUrl}
                                </code>
                                .
                            </li>
                            <li>
                                When it finishes, publish it here from the
                                server’s terminal:{' '}
                                <code className="rounded bg-muted px-1">
                                    php artisan android:publish
                                </code>
                            </li>
                        </ol>
                        {!serverUrl.startsWith('https://') && (
                            <p className="text-amber-700 dark:text-amber-400">
                                This server’s address (APP_URL) isn’t https. The
                                app needs an https address — set APP_URL in .env
                                to the address phones use.
                            </p>
                        )}
                    </div>
                )}
            </div>

            {installs && (
                <div className="mt-10 border-t pt-8">
                    <AppInstalls {...installs} />
                </div>
            )}
        </>
    );
}

AndroidSettings.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings' },
        { title: 'Android app', href: '/settings/android' },
    ],
};
