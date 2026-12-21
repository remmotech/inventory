import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Android app = a thin shell that loads the inventory server.
 * Everything you change on the server shows up in the app right away;
 * only changes to this shell need a new APK.
 *
 * The server address is baked in when the APK is built:
 *   CAP_SERVER_URL=https://inventory.example.com npx cap sync android
 * (the GitHub Actions workflow passes it in).
 */
const serverUrl = (process.env.CAP_SERVER_URL ?? '').replace(/\/+$/, '');

let host: string | undefined;

try {
    host = serverUrl ? new URL(serverUrl).host : undefined;
} catch {
    host = undefined;
}

const config: CapacitorConfig = {
    appId: process.env.CAP_APP_ID ?? 'com.remmotech.inventory',
    appName: process.env.CAP_APP_NAME ?? 'Remmo Inventory',
    // Shown only if the server address is missing or unreachable.
    webDir: 'android-shell/www',
    server: serverUrl
        ? {
              url: serverUrl,
              cleartext: serverUrl.startsWith('http://'),
              allowNavigation: host ? [host] : [],
              // No errorPath: the app's own ShellWebViewClient shows offline.html, with the
              // reason, and only for real failures (not a 404 page).
          }
        : undefined,
    android: {
        // Allow the camera scanner (getUserMedia) and photo uploads in the WebView.
        allowMixedContent: false,
        captureInput: true,
        webContentsDebuggingEnabled: process.env.CAP_DEBUG === 'true',
        // Set by the build when it includes Firebase (google-services.json): tells the web app
        // that this APK can receive push notifications.
        appendUserAgent:
            process.env.CAP_PUSH === 'true' ? 'RemmoPush/1' : undefined,
    },
};

export default config;
