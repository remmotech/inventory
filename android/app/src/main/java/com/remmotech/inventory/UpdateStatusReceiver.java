package com.remmotech.inventory;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/**
 * Android reports back on an update here. If it wants the person to confirm, it opens
 * Android's own "Update" screen; a failure is remembered so the app can say what happened.
 * On success Android restarts nothing itself: the app closes and opens on the new version.
 */
public class UpdateStatusReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);

        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(confirm);
            }
            return;
        }

        if (status != PackageInstaller.STATUS_SUCCESS) {
            String message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            context.getSharedPreferences(AppUpdaterPlugin.PREFS, Context.MODE_PRIVATE).edit()
                    .putString("lastError", message != null ? message : "Android didn't install the update (" + status + ").")
                    .apply();
        }
    }
}
