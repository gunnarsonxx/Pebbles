package app.pebbles.money;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONException;

/** The app's side of the car reminder: pick your car, turn it on, and open the log when the reminder is tapped. */
@CapacitorPlugin(
    name = "PebblesCar",
    permissions = {
        @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_CONNECT }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }),
    }
)
@android.annotation.SuppressLint("MissingPermission")
public class CarReminderPlugin extends Plugin {
    private String pending = null;

    @Override
    public void load() {
        takeFrom(getActivity() != null ? getActivity().getIntent() : null);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        takeFrom(intent);
        if (pending != null) {
            JSObject o = new JSObject();
            o.put("action", pending);
            notifyListeners("action", o, true);
        }
    }

    private void takeFrom(Intent intent) {
        if (intent == null) return;
        String a = intent.getStringExtra(CarReminder.ACTION_EXTRA);
        if (a != null) {
            pending = a;
            intent.removeExtra(CarReminder.ACTION_EXTRA);
        }
    }

    /** The reminder that opened the app, once. */
    @PluginMethod
    public void takeAction(PluginCall call) {
        JSObject o = new JSObject();
        o.put("action", pending);
        pending = null;
        call.resolve(o);
    }

    private boolean bluetoothOk() {
        return Build.VERSION.SDK_INT < 31 || getContext().checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean notificationsOk() {
        return Build.VERSION.SDK_INT < 33 || getContext().checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean listenerOn() {
        String flat = Settings.Secure.getString(getContext().getContentResolver(), "enabled_notification_listeners");
        ComponentName me = new ComponentName(getContext(), CarAutoListener.class);
        return flat != null && flat.contains(me.flattenToString());
    }

    @PluginMethod
    public void status(PluginCall call) {
        SharedPreferences p = CarReminder.prefs(getContext());
        JSObject o = new JSObject();
        o.put("enabled", p.getBoolean("enabled", false));
        o.put("auto", p.getBoolean("auto", false));
        o.put("devices", new JSArray(new ArrayList<>(CarReminder.devices(getContext()))));
        o.put("bluetooth", bluetoothOk());
        o.put("notifications", notificationsOk());
        o.put("autoAccess", listenerOn());
        o.put("canShow", CarReminder.canShow(getContext()));
        o.put("lastEvent", p.getString("lastEvent", null));
        o.put("lastEventAt", p.getLong("lastEventAt", 0));
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        o.put("unrestricted", Build.VERSION.SDK_INT < 23 || (pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName())));
        call.resolve(o);
    }

    @PluginMethod
    public void askPermissions(PluginCall call) {
        List<String> need = new ArrayList<>();
        if (!bluetoothOk()) need.add("bluetooth");
        if (!notificationsOk()) need.add("notifications");
        if (need.isEmpty()) {
            status(call);
            return;
        }
        requestPermissionForAliases(need.toArray(new String[0]), call, "afterPermissions");
    }

    @PermissionCallback
    private void afterPermissions(PluginCall call) {
        status(call);
    }

    /** Bluetooth devices this phone is paired with (your car is one of them). */
    @PluginMethod
    public void pairedDevices(PluginCall call) {
        if (!bluetoothOk()) {
            call.reject("Pebbles needs the Nearby devices permission to see your car");
            return;
        }
        JSArray list = new JSArray();
        try {
            BluetoothManager bm = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter ad = bm != null ? bm.getAdapter() : null;
            if (ad != null) {
                for (BluetoothDevice d : ad.getBondedDevices()) {
                    JSObject o = new JSObject();
                    o.put("address", d.getAddress());
                    o.put("name", d.getName() != null ? d.getName() : d.getAddress());
                    list.put(o);
                }
            }
        } catch (SecurityException e) {
            call.reject("Pebbles needs the Nearby devices permission to see your car");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("devices", list);
        call.resolve(ret);
    }

    @PluginMethod
    public void configure(PluginCall call) {
        SharedPreferences.Editor e = CarReminder.prefs(getContext()).edit();
        if (call.hasOption("enabled")) e.putBoolean("enabled", Boolean.TRUE.equals(call.getBoolean("enabled")));
        if (call.hasOption("auto")) e.putBoolean("auto", Boolean.TRUE.equals(call.getBoolean("auto")));
        if (call.hasOption("devices")) {
            Set<String> set = new HashSet<>();
            JSArray arr = call.getArray("devices");
            try {
                if (arr != null) for (Object x : arr.toList()) if (x != null) set.add(String.valueOf(x));
            } catch (JSONException ex) {
                call.reject("Bad device list");
                return;
            }
            e.putStringSet("devices", set);
        }
        if (call.hasOption("loggedAt")) {
            Double at = call.getDouble("loggedAt");
            e.putLong("loggedAt", at != null ? at.longValue() : 0);
        }
        e.apply();
        call.resolve();
    }

    /** Where you turn on Notification Access for Pebbles (needed to notice Android Auto starting). */
    @PluginMethod
    public void openAutoAccess(PluginCall call) {
        Intent i;
        if (Build.VERSION.SDK_INT >= 30) {
            i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS);
            i.putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, new ComponentName(getContext(), CarAutoListener.class).flattenToString());
        } else {
            i = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(i);
        } catch (Exception ex) {
            Intent all = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
            all.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(all);
        }
        call.resolve();
    }

    /** Android's page for Pebbles, where Battery can be set to Unrestricted and notifications turned on. */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.fromParts("package", getContext().getPackageName(), null));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    /** Send the reminder now, to see what it looks like. */
    @PluginMethod
    public void test(PluginCall call) {
        JSObject o = new JSObject();
        o.put("sent", CarReminder.post(getContext()));
        call.resolve(o);
    }
}
