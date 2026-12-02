package app.pebbles.money;

import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/**
 * Android Auto shows a notification while it runs; this only looks at which app posted a notification (nothing
 * else is read) so Pebbles can tell when Android Auto starts. Needs Notification Access, which you turn on yourself.
 */
public class CarAutoListener extends NotificationListenerService {
    static final String ANDROID_AUTO = "com.google.android.projection.gearhead";

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn != null && ANDROID_AUTO.equals(sbn.getPackageName())) CarReminder.onAndroidAuto(getApplicationContext());
    }
}
