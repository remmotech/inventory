package com.remmotech.inventory;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * The self-update steps shared by the in-app updater (AppUpdaterPlugin) and the background
 * job that runs while the app is closed (UpdateCheckWorker): download from our own server only,
 * check the SHA-256 fingerprint, and install with Android's PackageInstaller.
 */
final class Updater {
    static final String PREFS = "app-updater";

    /** One download at a time, whether the app or the background job started it. */
    static final AtomicBoolean DOWNLOADING = new AtomicBoolean(false);

    /** True while the app is on screen (MainActivity), so the background job leaves it alone. */
    static volatile boolean appVisible = false;

    interface Progress {
        void percent(int percent, long bytes, long total);
    }

    private Updater() {
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static File apkFile(Context c) {
        return new File(c.getCacheDir(), "update.apk");
    }

    static boolean allowedToInstall(Context c) {
        return Build.VERSION.SDK_INT < 26 || c.getPackageManager().canRequestPackageInstalls();
    }

    static long installedBuild(Context c) {
        try {
            PackageInfo info = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
        } catch (Exception e) {
            return Long.MAX_VALUE; // unknown: never update
        }
    }

    /** Null if fine; otherwise why not. Only https from the server this app opens. */
    static String checkSource(String serverUrl, String url, String sha256) {
        if (url == null || sha256 == null || !sha256.matches("[0-9a-fA-F]{64}")) {
            return "Missing download address or fingerprint.";
        }
        Uri target = Uri.parse(url);
        Uri own = serverUrl != null ? Uri.parse(serverUrl) : null;
        if (own == null || !"https".equals(target.getScheme()) || own.getHost() == null
                || !own.getHost().equalsIgnoreCase(target.getHost())) {
            return "Updates only come from the app's own server.";
        }
        return null;
    }

    /** True if the checked download for this fingerprint is already waiting. */
    static boolean isReady(Context c, String sha256) {
        return sha256 != null && sha256.equalsIgnoreCase(prefs(c).getString("readySha256", ""))
                && apkFile(c).exists();
    }

    /** Download and check; on success the file waits in the cache as "ready". */
    static void download(Context c, String url, String sha256, String version, Progress progress) throws Exception {
        if (isReady(c, sha256)) {
            return;
        }
        if (!DOWNLOADING.compareAndSet(false, true)) {
            throw new Exception("already downloading");
        }
        try {
            prefs(c).edit().remove("lastError").remove("readySha256").apply();
            File apk = apkFile(c);
            String got = fetch(url, apk, progress);
            if (!got.equalsIgnoreCase(sha256)) {
                apk.delete();
                throw new Exception("the downloaded update didn't match its fingerprint; not installed");
            }
            prefs(c).edit().putString("readySha256", got.toLowerCase()).putString("readyVersion", version).apply();
        } finally {
            DOWNLOADING.set(false);
        }
    }

    /** Install the waiting download (checked once more first). */
    static void installReady(Context c) throws Exception {
        File apk = apkFile(c);
        String ready = prefs(c).getString("readySha256", null);
        if (ready == null || !apk.exists()) {
            throw new Exception("no downloaded update");
        }
        if (!ready.equalsIgnoreCase(sha256Of(apk))) {
            apk.delete();
            prefs(c).edit().remove("readySha256").apply();
            throw new Exception("the downloaded update changed; download it again");
        }
        installApk(c, apk);
    }

    static String fetchText(String url) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setConnectTimeout(20000);
        conn.setReadTimeout(30000);
        conn.setInstanceFollowRedirects(false);
        conn.setRequestProperty("Accept", "application/json");
        try {
            if (conn.getResponseCode() != 200) {
                throw new Exception("server answered " + conn.getResponseCode());
            }
            try (InputStream in = conn.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0 && out.size() < 64 * 1024) {
                    out.write(buf, 0, n);
                }
                return out.toString("UTF-8");
            }
        } finally {
            conn.disconnect();
        }
    }

    static String fetch(String url, File to, Progress progress) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setConnectTimeout(20000);
        conn.setReadTimeout(60000);
        conn.setInstanceFollowRedirects(false);
        if (conn.getResponseCode() != 200) {
            throw new Exception("server answered " + conn.getResponseCode());
        }
        long total = conn.getContentLengthLong();
        long done = 0;
        int last = -1;
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(to)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                md.update(buf, 0, n);
                out.write(buf, 0, n);
                done += n;
                if (progress != null && total > 0) {
                    int p = (int) (done * 100 / total);
                    if (p != last) {
                        last = p;
                        progress.percent(p, done, total);
                    }
                }
            }
        } finally {
            conn.disconnect();
        }
        return hex(md.digest());
    }

    static String sha256Of(File f) throws Exception {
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

    static void installApk(Context ctx, File apk) throws Exception {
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
