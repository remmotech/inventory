package com.remmotech.inventory;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;

/**
 * The app updates itself:
 *
 *  1. download()        fetches the new APK from our own server in the background while the
 *                       person keeps working, reporting "downloadProgress", and checks its SHA-256.
 *  2. installWhenIdle() installs it once the app has been in the background for a minute, so
 *                       the person never sees it close; the next time they open it, it's new.
 *  3. installNow()      "Restart now": installs straight away and reopens the app afterwards
 *                       (UpdatedReceiver), or posts a tap-to-open notification if Android won't
 *                       let it reopen by itself.
 *  4. 1.2.4+: UpdateCheckWorker does the same every few hours while the app is closed.
 *
 * On Android 12+ no "Update / Open" prompts (UPDATE_PACKAGES_WITHOUT_USER_ACTION). The person
 * allows "Install unknown apps" for this app once (openSettings()).
 *
 * install() is the 1.2.0 one-step method, kept so older web code keeps working.
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    static final String PREFS = Updater.PREFS;
    private static final long IDLE_INSTALL_MS = 60_000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable idleInstall = this::installFromIdle;
    private boolean installWhenIdle = false;

    @Override
    public void load() {
        // Remember which server the background job asks, and keep it scheduled.
        String server = getBridge().getConfig().getServerUrl();
        if (server != null) {
            Updater.prefs(getContext()).edit().putString("serverUrl", server).apply();
        }
        try {
            UpdateCheckWorker.schedule(getContext());
        } catch (Exception e) {
            // Never stop the app over the background check.
        }
    }

    private SharedPreferences prefs() {
        return Updater.prefs(getContext());
    }

    private String server() {
        return getBridge().getConfig().getServerUrl();
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        r.put("allowed", Updater.allowedToInstall(getContext()));
        // Android 12+: updates can install without any tap.
        r.put("silent", Build.VERSION.SDK_INT >= 31);
        r.put("lastError", prefs().getString("lastError", null));
        // What this app's updater can do, so the web side knows which flow to use.
        JSArray features = new JSArray();
        features.put("background");
        features.put("closed");
        r.put("features", features);
        // A finished, checked download waiting to be installed (its fingerprint), if any.
        String ready = prefs().getString("readySha256", null);
        r.put("readySha256", ready != null && Updater.apkFile(getContext()).exists() ? ready : null);
        r.put("downloading", Updater.DOWNLOADING.get());
        call.resolve(r);
    }

    /** Whether to show "Updated to version …" after a quiet update while the app was closed. */
    @PluginMethod
    public void setOptions(PluginCall call) {
        Boolean notify = call.getBoolean("notifyUpdated");
        if (notify != null) {
            prefs().edit().putBoolean("notifyUpdated", notify).apply();
        }
        call.resolve();
    }

    /** Opens Android's "Install unknown apps" switch for this app (needed once). */
    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    /** Download in the background, reporting progress; resolves once the file is checked. */
    @PluginMethod
    public void download(PluginCall call) {
        final String url = call.getString("url");
        final String sha256 = call.getString("sha256");
        final String version = call.getString("version", "");
        String problem = Updater.checkSource(server(), url, sha256);
        if (problem != null) {
            call.reject(problem);
            return;
        }

        new Thread(() -> {
            try {
                // The background job may be downloading the same file right now: wait for it.
                while (Updater.DOWNLOADING.get()) {
                    Thread.sleep(500);
                }
                Updater.download(getContext(), url, sha256, version, (percent, bytes, total) -> {
                    JSObject p = new JSObject();
                    p.put("percent", percent);
                    p.put("bytes", bytes);
                    p.put("total", total);
                    notifyListeners("downloadProgress", p);
                });
                JSObject r = new JSObject();
                r.put("ready", true);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Download failed: " + e.getMessage());
            }
        }).start();
    }

    /** Install the downloaded update once the app has been in the background for a minute. */
    @PluginMethod
    public void installWhenIdle(PluginCall call) {
        main.post(() -> installWhenIdle = true);
        call.resolve();
    }

    /** "Restart now": install straight away; the app reopens itself afterwards. */
    @PluginMethod
    public void installNow(PluginCall call) {
        main.removeCallbacks(idleInstall);
        prefs().edit().putBoolean("reopen", true).putBoolean("fromBackground", false).apply();
        new Thread(() -> {
            try {
                Updater.installReady(getContext());
                call.resolve();
            } catch (Exception e) {
                prefs().edit().putBoolean("reopen", false).apply();
                call.reject("Update failed: " + e.getMessage());
            }
        }).start();
    }

    /** 1.2.0: download, check and install in one go (the app closes; open it again). */
    @PluginMethod
    public void install(PluginCall call) {
        final String url = call.getString("url");
        final String sha256 = call.getString("sha256");
        String problem = Updater.checkSource(server(), url, sha256);
        if (problem != null) {
            call.reject(problem);
            return;
        }

        new Thread(() -> {
            try {
                Updater.download(getContext(), url, sha256, "", null);
                Updater.installReady(getContext());
                JSObject r = new JSObject();
                r.put("started", true);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Update failed: " + e.getMessage());
            }
        }).start();
    }

    // The app went to the background: after a minute away, install quietly.
    // (Coming back sooner, e.g. from the camera or a file picker, cancels it.)
    @Override
    protected void handleOnStop() {
        super.handleOnStop();
        if (installWhenIdle) {
            main.removeCallbacks(idleInstall);
            main.postDelayed(idleInstall, IDLE_INSTALL_MS);
        }
    }

    @Override
    protected void handleOnStart() {
        super.handleOnStart();
        main.removeCallbacks(idleInstall);
    }

    private void installFromIdle() {
        installWhenIdle = false;
        prefs().edit().putBoolean("reopen", false).putBoolean("fromBackground", false).apply();
        new Thread(() -> {
            try {
                Updater.installReady(getContext());
            } catch (Exception e) {
                prefs().edit().putString("lastError", "Update failed: " + e.getMessage()).apply();
            }
        }).start();
    }
}
