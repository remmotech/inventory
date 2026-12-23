import { createInertiaApp, router } from '@inertiajs/react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { initializeTheme } from '@/hooks/use-appearance';
import AppLayout from '@/layouts/app-layout';
import AuthLayout from '@/layouts/auth-layout';
import { registerOfflineCopy } from '@/lib/offline';
import SettingsLayout from '@/layouts/settings/layout';

const appName = import.meta.env.VITE_APP_NAME || 'Laravel';

void createInertiaApp({
    title: (title) => (title ? `${title} - ${appName}` : appName),
    layout: (name) => {
        switch (true) {
            case name === 'welcome' || name.startsWith('portal/'):
                return null;
            case name.startsWith('auth/'):
                return AuthLayout;
            case name.startsWith('settings/') ||
                name.startsWith('admin/') ||
                name.startsWith('categories/') ||
                name.startsWith('locations/'):
                return [AppLayout, SettingsLayout];
            default:
                return AppLayout;
        }
    },
    strictMode: true,
    withApp(app) {
        return (
            <TooltipProvider delayDuration={0}>
                {app}
                <Toaster />
            </TooltipProvider>
        );
    },
    progress: {
        color: '#4B5563',
    },
});

// This will set light / dark mode on load...
initializeTheme();

// Offline copy of the main pages (public/sw.js): the app keeps working without a connection.
registerOfflineCopy();

// After anything is changed (archive, restore, save, delete…), forget pages that were loaded
// ahead of time, so no page shows a list from before the change.
router.on('finish', (event) => {
    const visit = event.detail.visit;

    if (visit.method !== 'get' && visit.completed) {
        router.flushAll();
    }
});
