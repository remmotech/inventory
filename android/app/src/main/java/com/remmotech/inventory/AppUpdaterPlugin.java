package com.remmotech.inventory;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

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
 * The app updates itself: downloads the new APK from our own server, checks its SHA-256
 * fingerprint, and installs it with Android's PackageInstaller. On Android 12+ an app may
 * update itself without the "Update / Open" prompts (UPDATE_PACKAGES_WITHOUT_USER_ACTION);
 * if Android still wants a confirmation, it shows one "Update" tap.
 *
 * The person has to allow "Install unknown apps" for this app once (openSettings()).
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    static final String PREFS = "app-updater";

    @PluginMethod
    public void canInstall(PluginCall call) {
        boolean allowed = Build.VERSION.SDK_INT < 26
                || getContext().getPackageManager().canRequestPackageInstalls();
        JSObject r = new JSObject();
        r.put("allowed", allowed);
        // Android 12+: updates can install without any tap.
        r.put("silent", Build.VERSION.SDK_INT >= 31);
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        r.put("lastError", prefs.getString("lastError", null));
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

    @PluginMethod
    public void install(PluginCall call) {
        final String url = call.getString("url");
        final String sha256 = call.getString("sha256");

        if (url == null || sha256 == null || !sha256.matches("[0-9a-fA-F]{64}")) {
            call.reject("Missing download address or fingerprint.");
            return;
        }

        // Only ever download from the server this app opens.
        String server = getBridge().getConfig().getServerUrl();
        Uri target = Uri.parse(url);
        Uri own = server != null ? Uri.parse(server) : null;
        if (own == null || !"https".equals(target.getScheme()) || own.getHost() == null
                || !own.getHost().equalsIgnoreCase(target.getHost())) {
            call.reject("Updates only come from the app's own server.");
            return;
        }

        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove("lastError").apply();

        new Thread(() -> {
            try {
                File apk = new File(getContext().getCacheDir(), "update.apk");
                String got = download(url, apk);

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

    private String download(String url, File to) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setInstanceFollowRedirects(false);
        if (c.getResponseCode() != 200) {
            throw new Exception("server answered " + c.getResponseCode());
        }
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(to)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                md.update(buf, 0, n);
                out.write(buf, 0, n);
            }
        } finally {
            c.disconnect();
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : md.digest()) {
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
