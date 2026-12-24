package app.pebbles.money;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.util.HashSet;
import java.util.Set;

/**
 * "In the car? Log your odometer." Sent each time the phone connects to a car you picked, or Android Auto starts,
 * at most once an hour (a gas stop isn't a new trip). Settings live here (the app writes them) so this works with
 * Pebbles closed. The last thing that happened is kept too, so the app can show whether your car was seen.
 */
final class CarReminder {
    static final String PREFS = "pebbles_car";
    // a channel's importance can't be raised once it exists, so the pop-up version is a new one
    static final String CHANNEL = "car_reminder_popup";
    private static final String OLD_CHANNEL = "car_reminder";
    private static final long GAP_MS = 60 * 60_000L;
    static final String ACTION_EXTRA = "pebblesAction";
    static final String LOG_CAR = "log-car";
    private static final int NOTIFICATION_ID = 4242;

    private CarReminder() {}

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static Set<String> devices(Context ctx) {
        return new HashSet<>(prefs(ctx).getStringSet("devices", new HashSet<>()));
    }

    /** What happened last, for the "Last seen" line in the app. */
    static void note(Context ctx, String what) {
        prefs(ctx).edit().putString("lastEvent", what).putLong("lastEventAt", System.currentTimeMillis()).apply();
    }

    /** A Bluetooth device connected: your car, or maybe the car Android Auto is about to start in. */
    static void onBluetooth(Context ctx, String address) {
        SharedPreferences p = prefs(ctx);
        if (!p.getBoolean("enabled", false)) return;
        if (address != null && devices(ctx).contains(address)) {
            remind(ctx, "Your car connected");
        } else if (p.getBoolean("auto", false)) {
            // Android Auto takes a little while to start after the phone connects to the car: ask it shortly
            CarCheckJob.schedule(ctx, 0);
        }
    }

    /** Android Auto is running. */
    static void onAndroidAuto(Context ctx) {
        SharedPreferences p = prefs(ctx);
        if (!p.getBoolean("enabled", false) || !p.getBoolean("auto", false)) return;
        // it keeps posting while you drive: that isn't getting in the car again
        long now = System.currentTimeMillis();
        long seen = p.getLong("autoSeenAt", 0);
        p.edit().putLong("autoSeenAt", now).apply();
        if (now - seen < GAP_MS) return;
        remind(ctx, "Android Auto started");
    }

    static synchronized void remind(Context ctx, String why) {
        SharedPreferences p = prefs(ctx);
        long now = System.currentTimeMillis();
        if (now - p.getLong("lastAt", 0) < GAP_MS) {
            note(ctx, why + ": already reminded you within the hour");
            return;
        }
        if (now - p.getLong("loggedAt", 0) < GAP_MS) {
            note(ctx, why + ": you had just logged");
            return;
        }
        if (post(ctx)) {
            p.edit().putLong("lastAt", now).apply();
            note(ctx, why + ": reminder sent");
        } else {
            note(ctx, why + ", but notifications are turned off for Pebbles");
        }
    }

    /** Can a reminder actually show? */
    static boolean canShow(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return false;
        if (Build.VERSION.SDK_INT >= 24 && !nm.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel ch = nm.getNotificationChannel(CHANNEL);
        return ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static boolean post(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || !canShow(ctx)) return false;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Car reminders", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("A reminder to log your odometer when you get in the car");
            ch.enableVibration(true);
            nm.createNotificationChannel(ch);
            nm.deleteNotificationChannel(OLD_CHANNEL);
        }
        Intent open = new Intent(ctx, MainActivity.class);
        open.setAction("app.pebbles.LOG_CAR");
        open.putExtra(ACTION_EXTRA, LOG_CAR);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(ctx, NOTIFICATION_ID, open, flags);
        String text = "Tap to log your odometer before you drive.";
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(ctx, CHANNEL) : new Notification.Builder(ctx);
        b.setSmallIcon(R.drawable.ic_stat_car)
            .setContentTitle("In the car? Log your odometer")
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setContentIntent(pi)
            .setCategory(Notification.CATEGORY_REMINDER)
            .setPriority(Notification.PRIORITY_HIGH)
            .setDefaults(Notification.DEFAULT_ALL)
            .setAutoCancel(true);
        try {
            nm.notify(NOTIFICATION_ID, b.build());
            return true;
        } catch (SecurityException e) {
            return false; // notifications turned off for Pebbles
        }
    }
}
