import { useEffect, useState } from 'react';
import { Bell, Car } from 'lucide-react';
import { Sheet, ToggleRow, useToast } from '../components';
import { car, type CarStatus, type PairedDevice } from '../../platform/car';

/** Set up "In the car? Log your odometer": pick your car and whether Android Auto starting counts too. */
export function CarReminderSheet({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [st, setSt] = useState<CarStatus | null>(null);
  const [paired, setPaired] = useState<PairedDevice[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const s = await car.status();
      setSt(s);
      if (s.bluetooth) setPaired((await car.pairedDevices()).devices);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Couldn’t reach the car reminder.');
    }
  };
  useEffect(() => {
    void refresh();
    // coming back from Android's settings (Notification Access): check again
    const back = () => document.visibilityState === 'visible' && void refresh();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);

  const save = async (o: Partial<Pick<CarStatus, 'enabled' | 'auto' | 'devices'>>) => {
    await car.configure(o);
    setSt((s) => (s ? { ...s, ...o } : s));
  };
  const askPerms = async () => {
    try {
      setSt(await car.askPermissions());
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Permission wasn’t given.');
    }
  };

  const perms = st && st.bluetooth && st.notifications;
  return (
    <Sheet title="Car Reminder" onClose={onClose}>
      <div className="col gap-l">
        <p className="small ink2" style={{ margin: 0 }}>
          When you get in the car, Pebbles sends “In the car? Log your odometer.” Tap it to open the log. It comes each time you get in, at most once an hour.
        </p>
        {err && <p className="small warn">{err}</p>}
        {st && !perms && (
          <div className="card tint" style={{ padding: 12 }}>
            <p className="small" style={{ margin: '0 0 8px' }}>
              Pebbles needs two permissions: <b>Nearby devices</b>, to know when your phone connects to your car, and <b>Notifications</b>, to send the reminder.
            </p>
            <button className="btn primary small" onClick={askPerms}>
              Allow
            </button>
          </div>
        )}
        {st && perms && (
          <>
            <ToggleRow title="Remind Me in the Car" on={st.enabled} onChange={(v) => void save({ enabled: v })} />
            <div>
              <div className="strong small" style={{ marginBottom: 6 }}>
                Your Car’s Bluetooth
              </div>
              {paired && paired.length === 0 && <p className="small muted">No paired devices. Pair your phone with your car first.</p>}
              <div className="col" style={{ gap: 4 }}>
                {paired?.map((d) => {
                  const on = st.devices.includes(d.address);
                  return (
                    <label key={d.address} className="row gap-s small" style={{ padding: '6px 0' }}>
                      <input type="checkbox" checked={on} onChange={() => void save({ devices: on ? st.devices.filter((x) => x !== d.address) : [...st.devices, d.address] })} />
                      <Car size={16} /> {d.name}
                    </label>
                  );
                })}
              </div>
            </div>
            <ToggleRow title="Also When Android Auto Starts" hint="Can take up to a minute or two after you plug in or connect" on={st.auto} onChange={(v) => void save({ auto: v })} />
            {!st.canShow && (
              <p className="small warn" style={{ margin: 0 }}>
                Notifications are blocked for Pebbles, so the reminder can’t show. Tap App Settings → Notifications to turn them on.
              </p>
            )}
            {!st.unrestricted && (
              <p className="small ink2" style={{ margin: 0 }}>
                Samsung and some other phones put apps to sleep, which can stop the reminder. In App Settings → Battery, choose <b>Unrestricted</b>.
              </p>
            )}
            <div className="small muted">
              {st.lastEventAt
                ? `Last seen ${new Date(st.lastEventAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}: ${st.lastEvent}`
                : 'Your car hasn’t been seen yet.'}
            </div>
            {st.enabled && !st.devices.length && !st.auto && <p className="small warn">Pick your car above (or turn on Android Auto) so Pebbles knows when you’re in it.</p>}
            <div className="row wrap" style={{ gap: 8 }}>
              <button
                className="btn small"
                onClick={() =>
                  void car
                    .test()
                    .then((r) => toast(r.sent ? 'Sent. It should pop up now.' : 'Notifications are blocked for Pebbles.'))
                    .catch(() => {})
                }
              >
                <Bell /> Send a Test
              </button>
              <button className="btn small" onClick={() => void car.openAppSettings()}>
                App Settings
              </button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
