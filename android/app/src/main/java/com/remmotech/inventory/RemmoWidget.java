package com.remmotech.inventory;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.text.format.DateUtils;
import android.view.View;
import android.widget.RemoteViews;

/** Home screen widget: today's Team clock % and your Remmies. Tap to open the Team clock. */
public class RemmoWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context ctx, AppWidgetManager manager, int[] ids) {
        for (int id : ids) {
            manager.updateAppWidget(id, views(ctx));
        }
    }

    static void refreshAll(Context ctx) {
        AppWidgetManager manager = AppWidgetManager.getInstance(ctx);
        int[] ids = manager.getAppWidgetIds(new ComponentName(ctx, RemmoWidget.class));

        for (int id : ids) {
            manager.updateAppWidget(id, views(ctx));
        }
    }

    private static RemoteViews views(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(HomePlugin.PREFS, Context.MODE_PRIVATE);
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.remmo_widget);
        long at = p.getLong("at", 0);
        boolean clock = p.getBoolean("clock", false);
        String percent = p.getString("percent", "");
        String level = p.getString("level", "");

        if (at == 0) {
            v.setTextViewText(R.id.widget_percent, "–");
            v.setTextViewText(R.id.widget_label, "Open the app once");
            v.setTextViewText(R.id.widget_remmies, "");
            v.setTextViewText(R.id.widget_updated, "");
        } else {
            v.setTextViewText(R.id.widget_percent, clock && !percent.isEmpty() ? percent + "%" : "♥ " + p.getString("remmies", "0"));
            v.setTextViewText(R.id.widget_label, clock
                ? (level.isEmpty() ? "Team clock · " + p.getString("hours", "") : capital(level) + " day · " + p.getString("hours", ""))
                : "Remmies");
            v.setTextViewText(R.id.widget_remmies, clock ? "♥ " + p.getString("remmies", "0") + " Remmies" : "");
            v.setTextViewText(R.id.widget_updated, "Updated " + DateUtils.getRelativeTimeSpanString(at, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS));
            v.setTextColor(R.id.widget_percent, colorFor(level));
        }

        v.setViewVisibility(R.id.widget_remmies, clock ? View.VISIBLE : View.GONE);

        Intent open = new Intent(ctx, MainActivity.class);
        open.setAction(Intent.ACTION_VIEW);
        open.putExtra(MainActivity.EXTRA_OPEN_PATH, clock ? "/tools/team-clock" : "/points");
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        v.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(ctx, 41, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));

        return v;
    }

    private static int colorFor(String level) {
        switch (level) {
            case "diamond": return Color.parseColor("#0EA5E9");
            case "gold": return Color.parseColor("#D97706");
            case "silver": return Color.parseColor("#64748B");
            default: return Color.parseColor("#F07569");
        }
    }

    private static String capital(String s) {
        return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }
}
