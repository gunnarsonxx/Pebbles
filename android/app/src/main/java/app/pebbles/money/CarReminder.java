package app.pebbles.money;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * "In the car? Log your odometer." Sent when the phone connects to a car you picked, or when Android Auto starts.
 * At most once a day, and not on a day you've already logged. Settings live here (the app writes them) so this works
 * with Pebbles closed.
 */
final class CarReminder {
    static final String PREFS = "pebbles_car";
    static final String CHANNEL = "car_reminder";
    static final String ACTION_EXTRA = "pebblesAction";
    static final String LOG_CAR = "log-car";
    private static final int NOTIFICATION_ID = 4242;

    private CarReminder() {}

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    static Set<String> devices(Context ctx) {
        return new HashSet<>(prefs(ctx).getStringSet("devices", new HashSet<>()));
    }

    /** A car Bluetooth device connected. */
    static void onBluetooth(Context ctx, String address) {
        SharedPreferences p = prefs(ctx);
        if (!p.getBoolean("enabled", false) || address == null) return;
        if (!devices(ctx).contains(address)) return;
        maybeRemind(ctx);
    }

    /** Android Auto started. */
    static void onAndroidAuto(Context ctx) {
        SharedPreferences p = prefs(ctx);
        if (!p.getBoolean("enabled", false) || !p.getBoolean("auto", false)) return;
        maybeRemind(ctx);
    }

    static void maybeRemind(Context ctx) {
        SharedPreferences p = prefs(ctx);
        String day = today();
        if (day.equals(p.getString("loggedDay", "")) || day.equals(p.getString("lastDay", ""))) return;
        p.edit().putString("lastDay", day).apply();
        post(ctx);
    }

    static void post(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Car reminders", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("A reminder to log your odometer when you get in the car");
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(ctx, MainActivity.class);
        open.setAction("app.pebbles.LOG_CAR");
        open.putExtra(ACTION_EXTRA, LOG_CAR);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(ctx, NOTIFICATION_ID, open, flags);
        String note = prefs(ctx).getString("note", "");
        String text = note == null || note.isEmpty() ? "Tap to log your odometer before you drive." : note;
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(ctx, CHANNEL) : new Notification.Builder(ctx);
        b.setSmallIcon(R.drawable.ic_stat_car)
            .setContentTitle("In the car? Log your odometer")
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setContentIntent(pi)
            .setAutoCancel(true);
        try {
            nm.notify(NOTIFICATION_ID, b.build());
        } catch (SecurityException e) {
            // notifications turned off for Pebbles
        }
    }
}
