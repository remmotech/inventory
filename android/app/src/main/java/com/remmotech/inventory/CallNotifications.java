package com.remmotech.inventory;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Person;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

/** The ringing "incoming call" notification (full screen when the phone allows it). */
final class CallNotifications {
    static final String RING_CHANNEL = "calls-ringing";
    static final String ONGOING_CHANNEL = "calls-ongoing";

    private CallNotifications() {}

    static int idFor(String callId) {
        return ("call-" + callId).hashCode();
    }

    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }

        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ring = new NotificationChannel(RING_CHANNEL, "Incoming calls", NotificationManager.IMPORTANCE_HIGH);
        ring.setDescription("Rings when someone calls you in the app");
        Uri tone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        ring.setSound(tone, new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
        ring.enableVibration(true);
        ring.setVibrationPattern(new long[]{0, 800, 600, 800, 600});
        ring.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ring);

        NotificationChannel ongoing = new NotificationChannel(ONGOING_CHANNEL, "Ongoing calls", NotificationManager.IMPORTANCE_LOW);
        ongoing.setDescription("Shows while you're on a call");
        ongoing.setSound(null, null);
        nm.createNotificationChannel(ongoing);
    }

    /** Opens the app for this call: "answer" picks up, "open" shows the incoming call screen. */
    static PendingIntent activityIntent(Context c, String action, String callId, int requestCode) {
        Intent i = new Intent(c, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(CallNativePlugin.EXTRA_ACTION, action)
                .putExtra(CallNativePlugin.EXTRA_CALL, callId);

        return PendingIntent.getActivity(c, requestCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static PendingIntent broadcastIntent(Context c, String action, String callId, int requestCode) {
        Intent i = new Intent(c, CallActionReceiver.class)
                .setAction("com.remmotech.inventory.CALL_" + action.toUpperCase())
                .putExtra(CallNativePlugin.EXTRA_ACTION, action)
                .putExtra(CallNativePlugin.EXTRA_CALL, callId);

        return PendingIntent.getBroadcast(c, requestCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void showIncoming(Context c, String callId, String name, boolean video, long expiresAtMs) {
        long left = expiresAtMs - System.currentTimeMillis();

        if (left < 3000) {
            return; // it already stopped ringing
        }

        channels(c);
        int id = idFor(callId);
        String what = video ? "Incoming video call" : "Incoming voice call";
        PendingIntent full = activityIntent(c, "open", callId, id);
        PendingIntent answer = activityIntent(c, "answer", callId, id + 1);
        PendingIntent decline = broadcastIntent(c, "decline", callId, id + 2);

        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(c, RING_CHANNEL)
                : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_notify)
                .setContentTitle(name)
                .setContentText(what)
                .setCategory(Notification.CATEGORY_CALL)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setAutoCancel(false)
                .setContentIntent(full)
                .setFullScreenIntent(full, true);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            b.setTimeoutAfter(left);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Person caller = new Person.Builder().setName(name).setImportant(true).build();
            b.setStyle(Notification.CallStyle.forIncomingCall(caller, decline, answer));
        } else {
            b.setPriority(Notification.PRIORITY_MAX)
                    .addAction(new Notification.Action.Builder(null, "Decline", decline).build())
                    .addAction(new Notification.Action.Builder(null, "Answer", answer).build());
        }

        Notification n = b.build();
        n.flags |= Notification.FLAG_INSISTENT; // keep ringing until answered/declined/timed out
        c.getSystemService(NotificationManager.class).notify(id, n);
    }

    static void cancel(Context c, String callId) {
        if (callId != null) {
            c.getSystemService(NotificationManager.class).cancel(idFor(callId));
        }
    }
}
