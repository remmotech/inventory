package com.remmotech.inventory;

import android.app.Activity;
import android.app.NotificationManager;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Rational;
import android.view.WindowManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.lang.ref.WeakReference;

/**
 * Calls on the phone: the ongoing-call notification, speaker or earpiece, screen off near
 * your ear, picture-in-picture for video calls, and Answer/Decline from the ringing screen.
 */
@CapacitorPlugin(name = "CallNative")
public class CallNativePlugin extends Plugin {
    static final String EXTRA_ACTION = "remmo.call.action";
    static final String EXTRA_CALL = "remmo.call.id";

    private static WeakReference<CallNativePlugin> instance = new WeakReference<>(null);
    private static String pendingAction;
    private static String pendingCall;
    static volatile String currentCall;
    static volatile boolean pipAllowed = false;

    private PowerManager.WakeLock proximity;

    @Override
    public void load() {
        instance = new WeakReference<>(this);
        CallNotifications.channels(getContext());
    }

    /** From the ringing notification (Answer, or the full-screen call screen). */
    static void setPending(String action, String callId) {
        pendingAction = action;
        pendingCall = callId;
        emitAction(action, callId);
    }

    static void emitAction(String action, String callId) {
        CallNativePlugin p = instance.get();

        if (p != null) {
            JSObject data = new JSObject();
            data.put("action", action);
            data.put("callId", callId);
            p.notifyListeners("callAction", data, true);
        }
    }

    static void emitPip(boolean inPip) {
        CallNativePlugin p = instance.get();

        if (p != null) {
            JSObject data = new JSObject();
            data.put("pip", inPip);
            p.notifyListeners("pip", data);
        }
    }

    @PluginMethod
    public void takePendingAction(PluginCall call) {
        JSObject r = new JSObject();
        r.put("action", pendingAction);
        r.put("callId", pendingCall);
        pendingAction = null;
        pendingCall = null;
        call.resolve(r);
    }

    /** The call started or was answered: ongoing notification, call audio, stop the ringing. */
    @PluginMethod
    public void callStarted(PluginCall call) {
        String id = call.getString("callId");
        String name = call.getString("name", "Call");
        boolean video = Boolean.TRUE.equals(call.getBoolean("video", false));
        currentCall = id;
        CallNotifications.cancel(getContext(), id);
        CallService.start(getContext(), id, name, video);

        AudioManager am = getContext().getSystemService(AudioManager.class);
        am.setMode(AudioManager.MODE_IN_COMMUNICATION);
        call.resolve();
    }

    /** Camera turned on/off mid-call: the ongoing notification follows. */
    @PluginMethod
    public void callUpdated(PluginCall call) {
        if (currentCall != null) {
            CallService.start(getContext(), currentCall, call.getString("name", "Call"),
                    Boolean.TRUE.equals(call.getBoolean("video", false)));
        }

        call.resolve();
    }

    @PluginMethod
    public void callEnded(PluginCall call) {
        String id = call.getString("callId", currentCall);
        CallNotifications.cancel(getContext(), id);
        currentCall = null;
        pipAllowed = false;
        CallService.stop(getContext());
        releaseProximity();
        setSpeakerOn(false);

        AudioManager am = getContext().getSystemService(AudioManager.class);
        am.setMode(AudioManager.MODE_NORMAL);

        Activity a = getActivity();

        if (a != null) {
            a.runOnUiThread(() -> {
                a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                    a.setShowWhenLocked(false);
                    a.setTurnScreenOn(false);
                }
            });
        }

        call.resolve();
    }

    /** Stop ringing for a call (answered here or elsewhere, or over). */
    @PluginMethod
    public void cancelIncoming(PluginCall call) {
        CallNotifications.cancel(getContext(), call.getString("callId"));
        call.resolve();
    }

    @PluginMethod
    public void setSpeaker(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        setSpeakerOn(on);
        JSObject r = new JSObject();
        r.put("on", on);
        r.put("headset", headsetConnected());
        call.resolve(r);
    }

    @PluginMethod
    public void audioState(PluginCall call) {
        JSObject r = new JSObject();
        r.put("headset", headsetConnected());
        call.resolve(r);
    }

    /** Voice calls on the earpiece: the screen turns off near your ear. */
    @PluginMethod
    public void setProximity(PluginCall call) {
        if (Boolean.TRUE.equals(call.getBoolean("on", false))) {
            PowerManager pm = getContext().getSystemService(PowerManager.class);

            if (proximity == null && pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {
                proximity = pm.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "remmo:call-proximity");
                proximity.acquire(4 * 60 * 60 * 1000L);
            }
        } else {
            releaseProximity();
        }

        call.resolve();
    }

    /** Video calls: keep the screen on, and shrink to a small window when you leave the app. */
    @PluginMethod
    public void setVideoMode(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        pipAllowed = on && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O;
        Activity a = getActivity();

        if (a != null) {
            a.runOnUiThread(() -> {
                if (on) {
                    a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    a.setPictureInPictureParams(new PictureInPictureParams.Builder()
                            .setAspectRatio(new Rational(9, 16))
                            .setAutoEnterEnabled(pipAllowed)
                            .build());
                }
            });
        }

        call.resolve();
    }

    /** Android 14+: may calls ring full screen (over the lock screen)? */
    @PluginMethod
    public void fullScreenAllowed(PluginCall call) {
        JSObject r = new JSObject();
        boolean ok = true;

        if (Build.VERSION.SDK_INT >= 34) {
            ok = getContext().getSystemService(NotificationManager.class).canUseFullScreenIntent();
        }

        r.put("allowed", ok);
        call.resolve(r);
    }

    @PluginMethod
    public void openFullScreenSettings(PluginCall call) {
        Intent i = Build.VERSION.SDK_INT >= 34
                ? new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getContext().getPackageName()))
                : new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

        try {
            getContext().startActivity(i);
        } catch (Exception e) {
            getContext().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getContext().getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }

        call.resolve();
    }

    private void releaseProximity() {
        if (proximity != null) {
            if (proximity.isHeld()) {
                proximity.release();
            }

            proximity = null;
        }
    }

    private void setSpeakerOn(boolean on) {
        AudioManager am = getContext().getSystemService(AudioManager.class);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (on) {
                for (AudioDeviceInfo d : am.getAvailableCommunicationDevices()) {
                    if (d.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                        am.setCommunicationDevice(d);
                        return;
                    }
                }
            } else {
                am.clearCommunicationDevice();
            }
        } else {
            am.setSpeakerphoneOn(on);
        }
    }

    private boolean headsetConnected() {
        AudioManager am = getContext().getSystemService(AudioManager.class);

        for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            int t = d.getType();

            if (t == AudioDeviceInfo.TYPE_WIRED_HEADSET || t == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
                    || t == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || t == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                    || t == AudioDeviceInfo.TYPE_USB_HEADSET || (Build.VERSION.SDK_INT >= 31 && t == AudioDeviceInfo.TYPE_BLE_HEADSET)) {
                return true;
            }
        }

        return false;
    }

    static boolean isInCall() {
        return currentCall != null;
    }
}
