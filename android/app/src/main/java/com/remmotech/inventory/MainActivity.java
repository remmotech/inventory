package com.remmotech.inventory;

import android.app.PictureInPictureParams;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.util.Rational;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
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
        super.onCreate(savedInstanceState);
        // A friendly page when the website doesn't load (instead of a dead end).
        getBridge().setWebViewClient(new ShellWebViewClient(getBridge()));
        // Tools shown inside the app (Remmo Clock) stay signed in: allow their cookies.
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(getBridge().getWebView(), true);
        handleCall(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleCall(intent);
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
}
