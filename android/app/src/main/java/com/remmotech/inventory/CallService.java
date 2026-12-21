package com.remmotech.inventory;

import android.app.Notification;
import android.app.Person;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/**
 * While you're on a call: keeps the microphone (and camera) working when you leave the app,
 * and shows "On a call with …" with a Hang up button.
 */
public class CallService extends Service {
    static final int NOTIFICATION_ID = 7710;

    static void start(Context c, String callId, String name, boolean video) {
        Intent i = new Intent(c, CallService.class)
                .putExtra(CallNativePlugin.EXTRA_CALL, callId)
                .putExtra("name", name)
                .putExtra("video", video);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            c.startForegroundService(i);
        } else {
            c.startService(i);
        }
    }

    static void stop(Context c) {
        c.stopService(new Intent(c, CallService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }

        String callId = intent.getStringExtra(CallNativePlugin.EXTRA_CALL);
        String name = intent.getStringExtra("name");
        boolean video = intent.getBooleanExtra("video", false);
        CallNotifications.channels(this);

        // Tapping it brings the call screen back (not just the app).
        Intent open = new Intent(this, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(CallNativePlugin.EXTRA_ACTION, "show")
                .putExtra(CallNativePlugin.EXTRA_CALL, callId);
        android.app.PendingIntent tap = android.app.PendingIntent.getActivity(this, 7711, open,
                android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_IMMUTABLE);
        android.app.PendingIntent hangup = CallNotifications.broadcastIntent(this, "hangup", callId, 7712);

        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CallNotifications.ONGOING_CHANNEL)
                : new Notification.Builder(this);
        b.setSmallIcon(R.drawable.ic_stat_notify)
                .setContentTitle(name != null ? name : "Call")
                .setContentText(video ? "Video call · tap to return" : "Voice call · tap to return")
                .setCategory(Notification.CATEGORY_CALL)
                .setOngoing(true)
                .setUsesChronometer(true)
                .setContentIntent(tap);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Person who = new Person.Builder().setName(name != null ? name : "Call").setImportant(true).build();
            b.setStyle(Notification.CallStyle.forOngoingCall(who, hangup));
        } else {
            b.addAction(new Notification.Action.Builder(null, "Hang up", hangup).build());
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                int types = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;

                if (video) {
                    types |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
                }

                startForeground(NOTIFICATION_ID, b.build(), types);
            } else {
                startForeground(NOTIFICATION_ID, b.build());
            }
        } catch (Exception e) {
            // Not allowed right now (e.g. permission missing): the call still works while the app is open.
            stopSelf();
        }

        return START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // The app was swiped away: the call can't go on without it.
        String callId = CallNativePlugin.currentCall;

        if (callId != null) {
            Intent end = new Intent(this, CallActionReceiver.class)
                    .putExtra(CallNativePlugin.EXTRA_ACTION, "hangup")
                    .putExtra(CallNativePlugin.EXTRA_CALL, callId);
            sendBroadcast(end.setPackage(getPackageName()));
        }

        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
