package com.remmotech.inventory;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

/**
 * Runs in the new version right after an update (MY_PACKAGE_REPLACED). After "Restart now" it
 * reopens the app; Android may not allow that from the background, so a tap-to-open
 * notification is posted as well (MainActivity clears it as soon as the app is open).
 */
public class UpdatedReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (!Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
            return;
        }

        SharedPreferences prefs = context.getSharedPreferences(Updater.PREFS, Context.MODE_PRIVATE);
        boolean reopen = prefs.getBoolean("reopen", false);
        boolean fromBackground = prefs.getBoolean("fromBackground", false);
        String version = prefs.getString("readyVersion", "");
        prefs.edit().putBoolean("reopen", false).putBoolean("fromBackground", false)
                .remove("readySha256").remove("lastError").apply();

        // Keep checking in the background on the new version too.
        try {
            UpdateCheckWorker.schedule(context);
        } catch (Exception e) {
            // ignore
        }
        new java.io.File(context.getCacheDir(), "update.apk").delete();

        // Any "finish updating" note from before is done with.
        UpdateNotifications.clear(context);

        if (!reopen) {
            // Updated quietly; it's new the next time it's opened. If it happened while the app
            // was closed and the person asked for app-update notifications, say so.
            if (fromBackground && prefs.getBoolean("notifyUpdated", false)) {
                Intent open = new Intent(context, MainActivity.class)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                UpdateNotifications.show(context,
                        "Remmo Inventory updated" + (version.isEmpty() ? "" : " to " + version),
                        "Updated in the background. Tap to open.", open);
            }
            return;
        }

        Intent open = new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        UpdateNotifications.show(context, "Remmo Inventory is updated", "Tap to open it.", open);
        try {
            context.startActivity(open);
        } catch (Exception e) {
            // Blocked from the background: the notification stays.
        }
    }
}
