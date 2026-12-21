package com.remmotech.inventory;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONObject;

import java.util.concurrent.TimeUnit;

/**
 * Checks for a new app version every few hours, even while the app is closed (Android
 * WorkManager; it survives restarts of the phone). A newer version is downloaded, checked and
 * installed quietly. If the app is on screen, it only downloads; the in-app banner installs it
 * when the person leaves the app, so their work is never cut off.
 */
public class UpdateCheckWorker extends Worker {
    private static final String NAME = "app-update-check";

    public UpdateCheckWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    /** Called whenever the app starts or updated; keeps one schedule. */
    static void schedule(Context context) {
        Constraints constraints = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .setRequiresBatteryNotLow(true)
                .build();
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(UpdateCheckWorker.class, 4, TimeUnit.HOURS)
                .setConstraints(constraints)
                .setInitialDelay(15, TimeUnit.MINUTES)
                .build();
        WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, request);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        SharedPreferences prefs = Updater.prefs(c);
        String server = prefs.getString("serverUrl", null);

        if (server == null || !Updater.allowedToInstall(c)) {
            return Result.success(); // Not set up yet: the in-app banner asks for "Allow".
        }

        try {
            String base = server.replaceAll("/+$", "");
            JSONObject latest = new JSONObject(Updater.fetchText(base + "/app/android/latest"));

            if (!latest.optBoolean("available") || latest.optLong("version_code") <= Updater.installedBuild(c)) {
                return Result.success();
            }

            String url = latest.optString("url", null);
            String sha256 = latest.optString("sha256", null);
            String version = latest.optString("version_name", "");
            String problem = Updater.checkSource(server, url, sha256);
            if (problem != null) {
                return Result.success();
            }

            Updater.download(c, url, sha256, version, null);

            if (Updater.appVisible) {
                return Result.success(); // On screen: the app installs it when it's left alone.
            }

            prefs.edit().putBoolean("reopen", false).putBoolean("fromBackground", true).apply();
            Updater.installReady(c);
            return Result.success();
        } catch (Exception e) {
            if ("already downloading".equals(e.getMessage())) {
                return Result.success();
            }
            prefs.edit().putBoolean("fromBackground", false).apply();
            return Result.retry();
        }
    }
}
