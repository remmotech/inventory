package com.remmotech.inventory;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.annotation.NonNull;

import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/**
 * Push messages. End-to-end chat messages arrive locked; this phone unlocks them with its
 * Keystore key and shows the text. Secure chats never come here with text. Everything else
 * (and anything while the app is open) goes to the push plugin as before.
 */
public class ChatMessagingService extends MessagingService {
    private static final String CHANNEL = "chat";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> data = message.getData();
        String type = data.get("type");

        // Calls: ring (the app rings itself when it's open), or stop ringing.
        if ("call".equals(type)) {
            if (!Updater.appVisible && !CallNativePlugin.isInCall()) {
                long expires = 0;

                try {
                    expires = Long.parseLong(data.get("expires")) * 1000L;
                } catch (Exception ignored) {
                    expires = System.currentTimeMillis() + 40000;
                }

                CallNotifications.showIncoming(this, data.get("call_id"), data.get("name") != null ? data.get("name") : "Someone",
                        "video".equals(data.get("media")), expires);
            }

            return;
        }

        if ("call-end".equals(type)) {
            CallNotifications.cancel(this, data.get("call_id"));
            return;
        }

        if (!"e2e-chat".equals(type) || Updater.appVisible) {
            // The app shows its own note when it's open.
            super.onMessageReceived(message);
            return;
        }

        String text;

        try {
            text = ChatCrypto.decrypt(data.get("from_key"), data.get("k"), data.get("kiv"),
                    data.get("ct"), data.get("iv"));
        } catch (Exception e) {
            text = "New message. Open the app to read it.";
        }

        show(this, message.getMessageId(), data.get("title"), text, data.get("url"), data.get("conversation"));
    }

    private static void show(Context context, String messageId, String title, String text, String url, String conversation) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Chat messages",
                    NotificationManager.IMPORTANCE_HIGH));
        }

        // Tapping it opens the chat, the same way other alerts open (the push plugin reads these).
        Intent open = new Intent(context, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra("google.message_id", messageId != null ? messageId : "chat-" + System.currentTimeMillis())
                .putExtra("url", url != null ? url : "/chat");
        int id = conversation != null ? ("chat-" + conversation).hashCode() : 7301;
        PendingIntent tap = PendingIntent.getActivity(context, id, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, CHANNEL)
                : new Notification.Builder(context);
        b.setSmallIcon(R.drawable.ic_stat_notify)
                .setContentTitle(title != null ? title : "New message")
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setAutoCancel(true)
                .setContentIntent(tap);

        // Lock screen: just "New message" unless the phone is unlocked.
        Notification.Builder hidden = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, CHANNEL)
                : new Notification.Builder(context);
        hidden.setSmallIcon(R.drawable.ic_stat_notify).setContentTitle("Remmo Inventory").setContentText("New message");
        b.setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(hidden.build());

        nm.notify(id, b.build());
    }
}
