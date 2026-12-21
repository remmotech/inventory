import { AppContent } from '@/components/app-content';
import { AppShell } from '@/components/app-shell';
import { AppSidebar } from '@/components/app-sidebar';
import { AppSidebarHeader } from '@/components/app-sidebar-header';
import { ScanFab } from '@/components/inventory/scan-fab';
import { NativeAppBridge } from '@/components/native-app';
import type { AppLayoutProps } from '@/types';

export default function AppSidebarLayout({
    children,
    breadcrumbs = [],
}: AppLayoutProps) {
    return (
        <AppShell variant="sidebar">
            <AppSidebar />
            <AppContent variant="sidebar" className="min-w-0 overflow-x-clip">
                <AppSidebarHeader breadcrumbs={breadcrumbs} />
                {/* Animated on page changes (see "Page transitions" in app.css). */}
                <div className="page-transition flex min-w-0 flex-1 flex-col">
                    {children}
                </div>
                <ScanFab />
                <NativeAppBridge />
            </AppContent>
        </AppShell>
    );
}
