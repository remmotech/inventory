package com.remmotech.inventory;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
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
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * The app updates itself (1.3.0+):
 *
 *  1. download()       fetches the new APK from our own server in the background while the
 *                      person keeps working, reporting "downloadProgress", and checks its SHA-256.
 *  2. installWhenIdle() installs it once the app has been in the background for a minute, so
 *                      the person never sees it close; the next time they open it, it's new.
 *  3. installNow()     "Restart now": installs straight away and reopens the app afterwards
 *                      (UpdatedReceiver), or posts a tap-to-open notification if Android won't
 *                      let it reopen by itself.
 *
 * On Android 12+ no "Update / Open" prompts (UPDATE_PACKAGES_WITHOUT_USER_ACTION). The person
 * allows "Install unknown apps" for this app once (openSettings()).
 *
 * install() is the 1.2.x one-step method, kept so older web code keeps working.
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    static final String PREFS = "app-updater";
    private static final long IDLE_INSTALL_MS = 60_000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable idleInstall = this::installFromIdle;
    private boolean installWhenIdle = false;
    private volatile boolean downloading = false;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private File apkFile() {
        return new File(getContext().getCacheDir(), "update.apk");
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        boolean allowed = Build.VERSION.SDK_INT < 26
                || getContext().getPackageManager().canRequestPackageInstalls();
        JSObject r = new JSObject();
        r.put("allowed", allowed);
        // Android 12+: updates can install without any tap.
        r.put("silent", Build.VERSION.SDK_INT >= 31);
        r.put("lastError", prefs().getString("lastError", null));
        // What this app's updater can do, so the web side knows which flow to use.
        JSArray features = new JSArray();
        features.put("background");
        r.put("features", features);
        // A finished, checked download waiting to be installed (its fingerprint), if any.
        String ready = prefs().getString("readySha256", null);
        r.put("readySha256", ready != null && apkFile().exists() ? ready : null);
        r.put("downloading", downloading);
        call.resolve(r);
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
        String problem = checkSource(url, sha256);
        if (problem != null) {
            call.reject(problem);
            return;
        }

        // Already downloaded and checked.
        if (sha256.equalsIgnoreCase(prefs().getString("readySha256", "")) && apkFile().exists()) {
            JSObject r = new JSObject();
            r.put("ready", true);
            call.resolve(r);
            return;
        }

        if (downloading) {
            call.reject("Already downloading.");
            return;
        }

        downloading = true;
        prefs().edit().remove("lastError").remove("readySha256").apply();

        new Thread(() -> {
            try {
                File apk = apkFile();
                String got = fetch(url, apk, true);

                if (!got.equalsIgnoreCase(sha256)) {
                    apk.delete();
                    call.reject("The downloaded update didn't match its fingerprint; not installed.");
                    return;
                }

                prefs().edit().putString("readySha256", got.toLowerCase())
                        .putString("readyVersion", version).apply();
                JSObject r = new JSObject();
                r.put("ready", true);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Download failed: " + e.getMessage());
            } finally {
                downloading = false;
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
        prefs().edit().putBoolean("reopen", true).apply();
        new Thread(() -> {
            try {
                installReady();
                call.resolve();
            } catch (Exception e) {
                prefs().edit().putBoolean("reopen", false).apply();
                call.reject("Update failed: " + e.getMessage());
            }
        }).start();
    }

    /** 1.2.x: download, check and install in one go (the app closes; open it again). */
    @PluginMethod
    public void install(PluginCall call) {
        final String url = call.getString("url");
        final String sha256 = call.getString("sha256");
        String problem = checkSource(url, sha256);
        if (problem != null) {
            call.reject(problem);
            return;
        }

        prefs().edit().remove("lastError").apply();

        new Thread(() -> {
            try {
                File apk = apkFile();
                String got = fetch(url, apk, false);

                if (!got.equalsIgnoreCase(sha256)) {
                    apk.delete();
                    call.reject("The downloaded update didn't match its fingerprint; not installed.");
                    return;
                }

                installApk(apk);
                JSObject r = new JSObject();
                r.put("started", true);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Update failed: " + e.getMessage());
            }
        }).start();
    }

    // The app went to the background: after a minute away, install quietly.
    // (Coming back sooner — e.g. from the camera or a file picker — cancels it.)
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
        prefs().edit().putBoolean("reopen", false).apply();
        new Thread(() -> {
            try {
                installReady();
            } catch (Exception e) {
                prefs().edit().putString("lastError", "Update failed: " + e.getMessage()).apply();
            }
        }).start();
    }

    private void installReady() throws Exception {
        File apk = apkFile();
        String ready = prefs().getString("readySha256", null);
        if (ready == null || !apk.exists()) {
            throw new Exception("no downloaded update");
        }
        // Check the file again: it sat in the cache since it was downloaded.
        if (!ready.equalsIgnoreCase(sha256Of(apk))) {
            apk.delete();
            prefs().edit().remove("readySha256").apply();
            throw new Exception("the downloaded update changed; download it again");
        }
        installApk(apk);
    }

    /** Only https from the server this app opens, with a proper SHA-256 fingerprint. */
    private String checkSource(String url, String sha256) {
        if (url == null || sha256 == null || !sha256.matches("[0-9a-fA-F]{64}")) {
            return "Missing download address or fingerprint.";
        }
        String server = getBridge().getConfig().getServerUrl();
        Uri target = Uri.parse(url);
        Uri own = server != null ? Uri.parse(server) : null;
        if (own == null || !"https".equals(target.getScheme()) || own.getHost() == null
                || !own.getHost().equalsIgnoreCase(target.getHost())) {
            return "Updates only come from the app's own server.";
        }
        return null;
    }

    private String fetch(String url, File to, boolean report) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setInstanceFollowRedirects(false);
        if (c.getResponseCode() != 200) {
            throw new Exception("server answered " + c.getResponseCode());
        }
        long total = c.getContentLengthLong();
        long done = 0;
        int lastPercent = -1;
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(to)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                md.update(buf, 0, n);
                out.write(buf, 0, n);
                done += n;
                if (report && total > 0) {
                    int percent = (int) (done * 100 / total);
                    if (percent != lastPercent) {
                        lastPercent = percent;
                        JSObject p = new JSObject();
                        p.put("percent", percent);
                        p.put("bytes", done);
                        p.put("total", total);
                        notifyListeners("downloadProgress", p);
                    }
                }
            }
        } finally {
            c.disconnect();
        }
        return hex(md.digest());
    }

    private static String sha256Of(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                md.update(buf, 0, n);
            }
        }
        return hex(md.digest());
    }

    private static String hex(byte[] bytes) {
        StringBuilder hex = new StringBuilder();
        for (byte b : bytes) {
            hex.append(String.format("%02x", b));
        }
        return hex.toString();
    }

    private void installApk(File apk) throws Exception {
        Context ctx = getContext();
        PackageInstaller installer = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(ctx.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        }

        int id = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(apk);
                 OutputStream out = session.openWrite("base.apk", 0, apk.length())) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                }
                session.fsync(out);
            }

            Intent done = new Intent(ctx, UpdateStatusReceiver.class);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT
                    | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent pending = PendingIntent.getBroadcast(ctx, id, done, flags);
            session.commit(pending.getIntentSender());
        }
    }
}
