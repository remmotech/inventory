package com.remmotech.inventory;

import android.app.PictureInPictureParams;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.util.Rational;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** A page to open (from a long-press shortcut or the widget). */
    public static final String EXTRA_OPEN_PATH = "open_path";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own plugin: self-updates.
        registerPlugin(AppUpdaterPlugin.class);
        // App lock: fingerprint / face unlock.
        registerPlugin(AppLockPlugin.class);
        // End-to-end chat notifications: this phone's Keystore key.
        registerPlugin(ChatPushKeyPlugin.class);
        // Voice and video calls.
        registerPlugin(CallNativePlugin.class);
        // Saving files (chat attachments) to Downloads.
        registerPlugin(FileSaverPlugin.class);
        // Home screen: widget numbers and long-press shortcuts.
        registerPlugin(HomePlugin.class);
        super.onCreate(savedInstanceState);
        // Normal downloads (CSV reports, statements…): hand them to Android's download manager,
        // signed in with the app's cookies, into Downloads.
        getBridge().getWebView().setDownloadListener((url, userAgent, disposition, mime, length) -> download(url, userAgent, disposition, mime));
        // A friendly page when the website doesn't load (instead of a dead end).
        getBridge().setWebViewClient(new ShellWebViewClient(getBridge()));
        // Tools shown inside the app (Remmo Clock) stay signed in: allow their cookies.
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(getBridge().getWebView(), true);
        handleCall(getIntent());
        handleOpenPath(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleCall(intent);
        handleOpenPath(intent);
    }

    /** A shortcut or the widget: open that page in the app. */
    private void handleOpenPath(Intent intent) {
        if (intent == null) {
            return;
        }

        String path = intent.getStringExtra(EXTRA_OPEN_PATH);

        if (path != null) {
            intent.removeExtra(EXTRA_OPEN_PATH);
            HomePlugin.openPath(path);
        }
    }

    /** Opened from a ringing call: show it over the lock screen and tell the app. */
    private void handleCall(Intent intent) {
        if (intent == null) {
            return;
        }

        String action = intent.getStringExtra(CallNativePlugin.EXTRA_ACTION);
        String callId = intent.getStringExtra(CallNativePlugin.EXTRA_CALL);

        if (action == null || callId == null) {
            return;
        }

        intent.removeExtra(CallNativePlugin.EXTRA_ACTION);

        if ("show".equals(action)) {
            CallNativePlugin.setPending(action, callId);
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }

        // The app rings (or answers) from here on.
        CallNotifications.cancel(this, callId);
        CallNativePlugin.setPending(action, callId);
    }

    /** Leaving the app during a video call: keep it going in a small window. */
    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();

        if (CallNativePlugin.pipAllowed && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            try {
                enterPictureInPictureMode(new PictureInPictureParams.Builder().setAspectRatio(new Rational(9, 16)).build());
            } catch (Exception ignored) {
                // Not supported on this phone.
            }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, Configuration newConfig) {
        super.onPictureInPictureModeChanged(inPip, newConfig);
        CallNativePlugin.emitPip(inPip);
    }

    @Override
    public void onResume() {
        super.onResume();
        Updater.appVisible = true;
        // The app is open: the "updated, tap to open" note isn't needed any more.
        UpdateNotifications.clear(this);
    }

    @Override
    public void onPause() {
        Updater.appVisible = false;
        super.onPause();
    }

    private void download(String url, String userAgent, String disposition, String mime) {
        if (url == null || url.startsWith("blob:") || url.startsWith("data:")) {
            return; // made in the page: the web app saves those through FileSaver
        }

        try {
            String name = android.webkit.URLUtil.guessFileName(url, disposition, mime);
            android.app.DownloadManager.Request request = new android.app.DownloadManager.Request(android.net.Uri.parse(url));
            request.addRequestHeader("Cookie", android.webkit.CookieManager.getInstance().getCookie(url));
            request.addRequestHeader("User-Agent", userAgent);
            request.setTitle(name);
            request.setMimeType(mime);
            request.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                request.setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, "Remmo/" + name);
            } else {
                request.setDestinationInExternalFilesDir(this, android.os.Environment.DIRECTORY_DOWNLOADS, name);
            }

            ((android.app.DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(request);
            android.widget.Toast.makeText(this, "Downloading " + name + "…", android.widget.Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            android.widget.Toast.makeText(this, "Couldn't download: " + e.getMessage(), android.widget.Toast.LENGTH_LONG).show();
        }
    }
}
