package app.pebbles.money;

import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/**
 * Android Auto shows a notification while it runs; this only looks at which app posted a notification (nothing
 * else is read), then asks Android Auto itself. Optional: a faster way to notice than CarCheckJob, for phones that
 * already gave Notification Access.
 */
public class CarAutoListener extends NotificationListenerService {
    static final String ANDROID_AUTO = "com.google.android.projection.gearhead";

    /** Android Auto may already be running when this starts listening. */
    @Override
    public void onListenerConnected() {
        if (CarCheckJob.inAndroidAuto(getApplicationContext())) CarReminder.onAndroidAuto(getApplicationContext());
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn != null && ANDROID_AUTO.equals(sbn.getPackageName()) && CarCheckJob.inAndroidAuto(getApplicationContext())) CarReminder.onAndroidAuto(getApplicationContext());
    }
}
