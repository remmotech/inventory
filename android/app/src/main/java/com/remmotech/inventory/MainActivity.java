package com.remmotech.inventory;

import android.os.Bundle;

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
        super.onCreate(savedInstanceState);
        // A friendly page when the website doesn't load (instead of a dead end).
        getBridge().setWebViewClient(new ShellWebViewClient(getBridge()));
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
