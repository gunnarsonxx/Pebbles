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
          When you get in the car, Pebbles sends “In the car? Log your odometer.” Tap it to open the log. At most once a day, and not on days you’ve already logged.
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
            <ToggleRow
              title="Also When Android Auto Starts"
              hint="Android only tells other apps that Android Auto started through Notification Access. Pebbles only checks which app posted, nothing else."
              on={st.auto}
              onChange={(v) =>
                void save({ auto: v }).then(() => {
                  if (v && !st.autoAccess) void car.openAutoAccess();
                })
              }
            />
            {st.auto && !st.autoAccess && (
              <p className="small warn" style={{ margin: 0 }}>
                Turn on Notification Access for Pebbles, then come back.{' '}
                <button className="link-btn small" onClick={() => void car.openAutoAccess()}>
                  Open Settings
                </button>
              </p>
            )}
            {st.enabled && !st.devices.length && !st.auto && <p className="small warn">Pick your car above (or turn on Android Auto) so Pebbles knows when you’re in it.</p>}
            <button
              className="btn small"
              onClick={() =>
                void car
                  .test()
                  .then(() => toast('Sent. Check your notifications.'))
                  .catch(() => {})
              }
            >
              <Bell /> Send a Test
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
}
