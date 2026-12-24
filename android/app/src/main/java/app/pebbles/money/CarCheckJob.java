package app.pebbles.money;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.PersistableBundle;

/**
 * Shortly after any Bluetooth device connects, asks Android Auto whether it's running in a car (the same question
 * Google's own CarConnection library asks). It needs no special access. Looks a few times over about two minutes,
 * since Android Auto can take a while to start.
 */
public class CarCheckJob extends JobService {
    private static final int JOB_ID = 4243;
    private static final long[] WAIT_MS = { 10_000, 20_000, 40_000, 60_000 };

    static void schedule(Context ctx, int attempt) {
        if (attempt >= WAIT_MS.length) return;
        JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        PersistableBundle extras = new PersistableBundle();
        extras.putInt("attempt", attempt);
        js.schedule(
            new JobInfo.Builder(JOB_ID, new ComponentName(ctx, CarCheckJob.class))
                .setMinimumLatency(WAIT_MS[attempt])
                .setOverrideDeadline(WAIT_MS[attempt] + 10_000)
                .setExtras(extras)
                .build()
        );
    }

    /** True when Android Auto is showing on a car's screen right now. */
    static boolean inAndroidAuto(Context ctx) {
        Uri uri = new Uri.Builder().scheme("content").authority("androidx.car.app.connection").build();
        try (Cursor c = ctx.getContentResolver().query(uri, new String[] { "CarConnectionState" }, null, null, null)) {
            if (c == null || !c.moveToNext()) return false;
            int col = c.getColumnIndex("CarConnectionState");
            return col >= 0 && c.getInt(col) == 2; // 2 = projecting to a car
        } catch (RuntimeException e) {
            return false; // Android Auto isn't on this phone
        }
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        final Context ctx = getApplicationContext();
        final int attempt = params.getExtras().getInt("attempt", 0);
        new Thread(() -> {
            boolean in = inAndroidAuto(ctx);
            if (in) CarReminder.onAndroidAuto(ctx);
            jobFinished(params, false);
            if (!in) schedule(ctx, attempt + 1);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return false;
    }
}
