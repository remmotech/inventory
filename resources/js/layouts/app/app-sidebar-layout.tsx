import { usePage } from '@inertiajs/react';
import { AppContent } from '@/components/app-content';
import { AppShell } from '@/components/app-shell';
import { AppSidebar } from '@/components/app-sidebar';
import { AppSidebarHeader } from '@/components/app-sidebar-header';
import { AppLockScreen } from '@/components/app-lock-screen';
import { CallLive } from '@/components/call/call-live';
import { CallReturnBar } from '@/components/call/call-screen';
import { ChatLive } from '@/components/chat/chat-live';
import { DraftsTray } from '@/components/inventory/drafts-tray';
import { ScanFab } from '@/components/inventory/scan-fab';
import { NativeAppBridge } from '@/components/native-app';
import { OfflineCopy } from '@/components/offline-copy';
import { isSettingsUrl } from '@/components/settings-nav';
import { setDeviceOwner } from '@/lib/e2e';
import { PointsCelebration } from '@/components/points/celebration';
import type { AppLayoutProps } from '@/types';

export default function AppSidebarLayout({
    children,
    breadcrumbs = [],
}: AppLayoutProps) {
    // Same page with other filters, or a background refresh, keeps the page as it is.
    const page = usePage<{ auth?: { user?: { id: number } } }>();
    const path = page.url.split(/[?#]/)[0];
    // Encryption keys belong to the signed-in account on this browser (set before any page uses them).
    setDeviceOwner(page.props.auth?.user?.id ?? null);

    return (
        <AppShell variant="sidebar">
            <AppSidebar />
            <AppContent variant="sidebar" className="min-w-0 overflow-x-clip">
                <AppSidebarHeader breadcrumbs={breadcrumbs} />
                <CallReturnBar />
                {/* A new page fades in (see "Page transitions" in app.css). Settings animates
                    only its own content, so its title and tabs stay still. */}
                <div
                    key={isSettingsUrl(path) ? 'settings' : path}
                    className="page-enter flex min-w-0 flex-1 flex-col"
                >
                    {children}
                </div>
                <ScanFab />
                <NativeAppBridge />
                <DraftsTray />
                <ChatLive />
                <PointsCelebration />
                <CallLive />
                <OfflineCopy />
                <AppLockScreen />
            </AppContent>
        </AppShell>
    );
}
