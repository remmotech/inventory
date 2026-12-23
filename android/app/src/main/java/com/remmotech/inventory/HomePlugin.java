package com.remmotech.inventory;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The home screen: the widget's numbers (the web app sends them while it's open, so the
 * widget needs no sign-in of its own) and long-press shortcuts (Scan, New rental, Team clock).
 */
@CapacitorPlugin(name = "Home")
public class HomePlugin extends Plugin {
    static final String PREFS = "remmo_widget";
    private static String pendingPath = null;
    private static HomePlugin instance = null;

    @Override
    public void load() {
        instance = this;
    }

    /** A shortcut was tapped: the app opens this page. */
    static void openPath(String path) {
        if (path == null || !path.startsWith("/")) {
            return;
        }

        if (instance != null && instance.getBridge() != null) {
            JSObject data = new JSObject();
            data.put("path", path);
            instance.notifyListeners("shortcut", data, true);
        } else {
            pendingPath = path;
        }
    }

    /** On start: a shortcut that opened the app. */
    @PluginMethod
    public void getShortcut(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("path", pendingPath);
        pendingPath = null;
        call.resolve(ret);
    }

    @PluginMethod
    public void updateWidget(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences.Editor e = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        e.putString("percent", call.getString("percent", ""));
        e.putString("level", call.getString("level", ""));
        e.putString("hours", call.getString("hours", ""));
        e.putString("remmies", call.getString("remmies", ""));
        e.putString("name", call.getString("name", ""));
        e.putBoolean("clock", Boolean.TRUE.equals(call.getBoolean("clock", false)));
        e.putLong("at", System.currentTimeMillis());
        e.apply();
        RemmoWidget.refreshAll(ctx);
        call.resolve();
    }

    /** Signed out: the widget forgets the numbers. */
    @PluginMethod
    public void clearWidget(PluginCall call) {
        Context ctx = getContext();
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply();
        RemmoWidget.refreshAll(ctx);
        call.resolve();
    }
}
