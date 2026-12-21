package com.remmotech.inventory;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.webkit.CookieManager;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;

/**
 * Decline (from the ringing notification) or Hang up (from the ongoing call notification)
 * without opening the app: tells the server, signed in as the app is (its own cookies).
 */
public class CallActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        final String action = intent.getStringExtra(CallNativePlugin.EXTRA_ACTION);
        final String callId = intent.getStringExtra(CallNativePlugin.EXTRA_CALL);

        if (callId == null || !callId.matches("\\d{1,12}")) {
            return;
        }

        CallNotifications.cancel(context, callId);

        if ("hangup".equals(action)) {
            // The app (if it's running) hangs up right away; the server is told either way.
            CallNativePlugin.emitAction("hangup", callId);
            CallService.stop(context);
        }

        final String path = "decline".equals(action) ? "/calls/" + callId + "/decline" : "/calls/" + callId + "/end";
        final PendingResult pending = goAsync();

        new Thread(() -> {
            try {
                post(context, path);
            } catch (Exception ignored) {
                // The server ends calls that went quiet by itself.
            } finally {
                pending.finish();
            }
        }).start();
    }

    private static void post(Context context, String path) throws Exception {
        String server = Updater.prefs(context).getString("serverUrl", null);

        if (server == null || !server.startsWith("https://")) {
            return;
        }

        Uri base = Uri.parse(server);
        String origin = base.getScheme() + "://" + base.getAuthority();
        String cookies = CookieManager.getInstance().getCookie(origin);

        if (cookies == null) {
            return;
        }

        String xsrf = null;

        for (String part : cookies.split(";")) {
            String p = part.trim();

            if (p.startsWith("XSRF-TOKEN=")) {
                xsrf = URLDecoder.decode(p.substring("XSRF-TOKEN=".length()), "UTF-8");
            }
        }

        HttpURLConnection con = (HttpURLConnection) new URL(origin + path).openConnection();
        con.setRequestMethod("POST");
        con.setConnectTimeout(10000);
        con.setReadTimeout(10000);
        con.setDoOutput(true);
        con.setRequestProperty("Cookie", cookies);
        con.setRequestProperty("Accept", "application/json");
        con.setRequestProperty("Content-Type", "application/json");
        con.setRequestProperty("X-Requested-With", "XMLHttpRequest");

        if (xsrf != null) {
            con.setRequestProperty("X-XSRF-TOKEN", xsrf);
        }

        try (OutputStream out = con.getOutputStream()) {
            out.write("{}".getBytes("UTF-8"));
        }

        con.getResponseCode();
        con.disconnect();
    }
}
