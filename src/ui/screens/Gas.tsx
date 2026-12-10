import { useEffect, useRef, useState } from 'react';
import { store } from '../../data/store';
import { units } from '../../core/canada';
import { EyeOff, Fuel, House, ImageUp, LocateFixed, MapPin, Pencil, RefreshCw } from 'lucide-react';
import type { AppData } from '../../data/useData';
import type { GoTo } from '../App';
import { Field, NumberInput, Segmented, Sheet, TextInput, useToast, ShowMore } from '../components';
import { currentGasPrice } from '../../core/food';
import { knownPrice, priceStations, pricesFromScreenshot, worthTheDrive, type PricedStation, type Station, type Point } from '../../core/gas';
import { fmtShort, today } from '../../core/dates';
import { linesFromFile } from '../ocr';
import { usd } from '../../core/money';
import { desktop, platformKind } from '../../platform';
import { Browser } from '@capacitor/browser';
import { DrivingCard } from '../DrivingCard';
import { saveSettings } from '../../data/actions';
import { currentPosition, loadStations, logGasPrice, setHomeAddress, type StationCache } from '../../data/pantryActions';

const friendly = (e: unknown) => {
  const m = (e as Error)?.message ?? '';
  return /fetch|network|timed? ?out|load failed/i.test(m) ? 'Couldn’t reach the map service. Check your internet connection and try again.' : m || 'Something went wrong.';
};

/** Google Maps shows posted prices even though its data service doesn't share them with apps. */
function openMaps(s: Station | null, near?: Point) {
  const url = s
    ? s.id.startsWith('g:')
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name} ${s.address ?? ''}`)}&query_place_id=${s.id.slice(2)}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name} ${s.lat},${s.lon}`)}`
    : `https://www.google.com/maps/search/gas+station/@${near?.lat},${near?.lon},14z`;
  if (desktop) void desktop.openExternal(url);
  else if (platformKind === 'android') void Browser.open({ url });
  else window.open(url, '_blank');
}

const ppg = (v: number) => `$${v.toFixed(3).replace(/0$/, '')}`;

export function GasView({ data, go }: { data: AppData; go: GoTo }) {
  const toast = useToast();
  const i = data.settings.integrations;
  const areaAvg = data.market?.gas?.price ?? null;
  const pricesRef = useRef(data.gasPrices);
  pricesRef.current = data.gasPrices;
  const shotRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const hasHome = i.homeLat != null && i.homeLon != null;
  const [where, setWhere] = useState<'home' | 'here'>('home');
  const [cache, setCache] = useState<StationCache | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [address, setAddress] = useState(i.homeAddress);
  const [editHome, setEditHome] = useState(!hasHome);
  const [pricing, setPricing] = useState<{ station: Station; fromMaps: boolean } | null>(null);
  // after looking a station up in Google Maps, coming back opens its price box ready to type
  const lookingUp = useRef<{ station: Station; at: number } | null>(null);
  useEffect(() => {
    const back = () => {
      const l = lookingUp.current;
      if (!l || document.visibilityState !== 'visible' || Date.now() - l.at < 1500) return;
      lookingUp.current = null;
      if (knownPrice(l.station, pricesRef.current, today(), 3)) return; // already have a recent real price
      setPricing({ station: l.station, fromMaps: true });
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
    };
  }, []);
  const lookUp = (st: Station) => {
    lookingUp.current = { station: st, at: Date.now() };
    openMaps(st);
  };

  const load = async (force = false) => {
    setErr('');
    setBusy(true);
    try {
      let point: Point;
      if (where === 'home') {
        if (i.homeLat == null || i.homeLon == null) return;
        point = { lat: i.homeLat, lon: i.homeLon };
      } else point = await currentPosition();
      const started = Date.now();
      const res = await loadStations(where, point, force);
      // let the refresh be seen even when the answer comes from the saved copy
      if (force) await new Promise((r) => setTimeout(r, Math.max(0, 700 - (Date.now() - started))));
      setCache(res);
      if (force) {
        const withPrice = priceStations(res.stations, data.gasPrices, data.today, areaAvg).filter((x) => x.price != null).length;
        toast(res.googleError ? 'Couldn’t get live prices. See the note below.' : res.note ? 'Showing the latest prices' : `Updated · ${res.stations.length} stations, ${withPrice} with prices`);
      }
    } catch (e) {
      setErr(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    setCache(null);
    if (where === 'home' ? hasHome : false) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [where, i.homeLat, i.homeLon]);

  // stations you've said are closed or have no pumps stay off the list
  const hidden = i.hiddenStations ?? [];
  const hiddenIds = new Set(hidden.map((h) => h.id));
  const stations: PricedStation[] = cache
    ? priceStations(
        cache.stations.filter((x) => !hiddenIds.has(x.id)),
        data.gasPrices,
        data.today,
        areaAvg,
      )
    : [];
  const priced = stations.filter((s) => s.price != null).sort((a, b) => (a.price as number) - (b.price as number));
  const nearest = stations[0] ?? null;
  const cheapest = priced[0] ?? null;
  const u = units(data.settings.stateTax.state);
  // a fill-up's worth of fuel, and distances in your units (stations are found in miles)
  const tank = u.canada ? 50 : 12;
  const mpg = data.settings.household.vehicleMpg ?? (u.canada ? 10.6 : 25);
  const inUnits = (st: typeof cheapest) => (st && u.canada ? { ...st, miles: Math.round(st.miles * 1.609344 * 10) / 10 } : st);
  const gain = cheapest && nearest && cheapest.id !== nearest.id && nearest.price != null ? worthTheDrive(inUnits(cheapest)!, inUnits(nearest)!, tank, mpg) : null;
  const dist = (m: number) => `${u.canada ? Math.round(m * 1.609344 * 10) / 10 : m} ${u.dist}`;
  const avg = currentGasPrice(data.market);
  // what you last paid: a fill-up you logged (gas stations rarely give receipts), or a price you entered or scanned
  const lastFill = data.drives.find((d) => d.perGallon);
  const lastPrice = data.gasPrices.find((g) => g.source !== 'google');
  const lastPaid = lastFill && (!lastPrice || lastFill.date >= lastPrice.date) ? { perGallon: lastFill.perGallon as number, station: 'Your fill-up', date: lastFill.date } : lastPrice;

  return (
    <div className="col" style={{ gap: 14 }}>
      <DrivingCard data={data} />
      <div className="card">
        <div className="grid two" style={{ gap: 12 }}>
          <div>
            <div className="eyebrow">You Last Paid</div>
            <div className="big-number">{lastPaid ? ppg(lastPaid.perGallon) : '—'}</div>
            <div className="tiny muted">{lastPaid ? `${lastPaid.station} · ${fmtShort(lastPaid.date)}` : 'Log a fill-up under Your Driving, or tap a price below'}</div>
          </div>
          <div>
            <div className="eyebrow">{data.market?.gas?.region ? data.market.gas.region.replace(/ avg$/, ' Average') : 'Average Price'}</div>
            <div className="big-number">{data.market?.gas ? ppg(data.market.gas.price) : avg ? ppg(avg.price) : '—'}</div>
            <div className="tiny muted">{data.market?.gas ? `Regular, week of ${fmtShort(data.market.gas.asOf)}` : 'Loads when you’re online'}</div>
          </div>
        </div>
        <div className="divider" />
        <div className="row between small">
          <span className="ink2">Gas in your budget</span>
          <span className="strong num">{usd(data.essentials.gasMonthly, true)}/month</span>
        </div>
        <div className="tiny muted">{data.essentials.gasReason}</div>
      </div>

      <Segmented
        value={where}
        options={[
          { value: 'home', label: 'Near Home' },
          { value: 'here', label: 'Near Me Now' },
        ]}
        onChange={setWhere}
      />

      {where === 'home' && (editHome || !hasHome) && (
        <div className="card">
          <Field label="Your Home Address" hint="Used only to find stations near home. The U.S. Census map service turns it into a map position.">
            <TextInput value={address} onChange={setAddress} placeholder="Street, city, ZIP" />
          </Field>
          <div className="row mt">
            <button
              className="btn primary"
              disabled={!address.trim() || busy}
              onClick={async () => {
                setBusy(true);
                setErr('');
                try {
                  const m = await setHomeAddress(address);
                  toast(`Found ${m}`);
                  setEditHome(false);
                } catch (e) {
                  setErr(friendly(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <House /> {busy ? 'Finding…' : 'Save Home'}
            </button>
            {hasHome && (
              <button className="btn" onClick={() => setEditHome(false)}>
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {where === 'here' && !cache && (
        <div className="card center">
          <p className="small ink2" style={{ marginTop: 0 }}>
            See the stations around wherever you are right now.
          </p>
          <button className="btn primary" disabled={busy} onClick={() => void load()}>
            <LocateFixed /> {busy ? 'Finding You…' : 'Use My Location'}
          </button>
        </div>
      )}

      {err && (
        <div className="badge bad" style={{ whiteSpace: 'normal' }}>
          {err}
        </div>
      )}

      {cache && (
        <div className="card">
          <div className="card-head">
            <div>
              <div className="eyebrow">{where === 'home' ? 'Stations Near Home' : 'Stations Near You'}</div>
              <div className="tiny muted">
                {stations.length} within 5 miles · {cache.source === 'google' ? 'live prices from Google Maps' : 'prices you’ve paid and tapped in'}
              </div>
              <div className="tiny muted">{busy ? 'Refreshing…' : `Updated ${new Date(cache.googleAt ?? cache.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}</div>
            </div>
            <div className="row gap-s">
              {where === 'home' && (
                <button className="icon-btn" onClick={() => setEditHome(true)} aria-label="Change home address">
                  <Pencil size={16} />
                </button>
              )}
              <button className={`icon-btn${busy ? ' spinning' : ''}`} disabled={busy} onClick={() => void load(true)} aria-label="Refresh stations">
                <RefreshCw size={16} />
              </button>
            </div>
          </div>
          {cache.googleError && (
            <div className="card tint" style={{ padding: 12, marginBottom: 10, borderLeft: '4px solid var(--warn)' }}>
              <div className="strong small">Live Prices Didn’t Load</div>
              <div className="tiny ink2">{cache.googleError}</div>
            </div>
          )}
          {cache.note && (
            <div className="tiny muted" style={{ marginBottom: 8 }}>
              {cache.note}
            </div>
          )}
          <div className="card tint" style={{ padding: 12, marginBottom: 10 }}>
            <div className="strong small">Update Many Prices at Once</div>
            <div className="tiny ink2" style={{ marginBottom: 8 }}>
              Open Google Maps’ gas list, take a screenshot, and let Pebbles read it. Every station it recognizes gets today’s price. Prices marked “est.” follow this week’s average for your area
              until then.
            </div>
            <div className="row wrap" style={{ gap: 8 }}>
              <button className="btn small" onClick={() => openMaps(null, cache.where)}>
                <MapPin /> Open Gas List
              </button>
              <button className="btn small primary" disabled={reading} onClick={() => shotRef.current?.click()}>
                <ImageUp className={reading ? 'spin' : ''} /> {reading ? 'Reading…' : 'Read a Screenshot'}
              </button>
            </div>
            <input
              ref={shotRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                setReading(true);
                try {
                  const { lines } = await linesFromFile(f);
                  const found = pricesFromScreenshot(
                    lines.map((l) => l.text),
                    cache.stations,
                  );
                  for (const x of found) await logGasPrice(x.station, x.perGallon, 'Regular', 'screenshot');
                  toast(
                    found.length
                      ? `Saved ${found.length} price${found.length === 1 ? '' : 's'} from your screenshot`
                      : 'Couldn’t match any stations in that screenshot. Try the list view in Google Maps.',
                  );
                } catch (err) {
                  toast((err as Error).message || 'Couldn’t read that screenshot.');
                } finally {
                  setReading(false);
                }
              }}
            />
          </div>
          {cheapest && (
            <div className="card tint" style={{ padding: 12, marginBottom: 10 }}>
              <div className="strong small">
                Cheapest{cheapest.priceSource === 'estimate' ? ' (estimated)' : ''}: {cheapest.name} {cheapest.priceSource === 'estimate' ? '~' : ''}
                {ppg(cheapest.price as number)} · {dist(cheapest.miles)}
              </div>
              {gain != null && (
                <div className="tiny ink2">
                  {gain > 0.5
                    ? `Worth the drive: about ${usd(gain)} less on a ${tank}-${u.fuelWord} fill-up than ${nearest!.name}, after the gas to get there.`
                    : `Not worth a detour from ${nearest!.name}: the drive costs about what you’d save.`}
                </div>
              )}
            </div>
          )}
          <div className={`list${busy ? ' refreshing' : ''}`}>
            <ShowMore
              items={stations.slice(0, 15)}
              first={3}
              more="more stations"
              render={(s) => (
                <div key={s.id} className="list-item">
                  <button className="icon-btn" onClick={() => lookUp(s)} aria-label={`Open ${s.name} in Google Maps`} title="See it in Google Maps">
                    <MapPin size={18} />
                  </button>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="strong small ellipsis">{s.name}</div>
                    <div className="tiny muted ellipsis">
                      {dist(s.miles)}
                      {s.address ? ` · ${s.address}` : ''}
                      {s.priceDate
                        ? ` · ${s.priceSource === 'receipt' ? 'your receipt' : s.priceSource === 'manual' ? 'you logged' : s.priceSource === 'screenshot' ? 'from screenshot' : 'posted'} ${fmtShort(s.priceDate)}`
                        : s.priceSource === 'estimate'
                          ? ` · est. from ${s.estimateBasis === 'station' ? 'its past prices' : s.estimateBasis === 'brand' ? `other ${s.name.split(/\s|\|/)[0]} prices` : 'brand average'}`
                          : ''}
                    </div>
                  </div>
                  {s.price != null ? (
                    <button className={`btn ghost small num${s.priceSource === 'estimate' ? ' est-price' : ''}`} onClick={() => setPricing({ station: s, fromMaps: false })}>
                      {s.priceSource === 'estimate' ? '~' : ''}
                      {ppg(s.price)}
                      {s.priceSource === 'estimate' && <span className="tiny"> est.</span>}
                    </button>
                  ) : (
                    <button className="btn small" onClick={() => setPricing({ station: s, fromMaps: false })}>
                      <Fuel /> Price
                    </button>
                  )}
                </div>
              )}
            />
          </div>
          {!stations.length && <p className="small muted">No stations found nearby.</p>}
          {hidden.length > 0 && (
            <p className="tiny muted mt-s">
              {hidden.length} station{hidden.length === 1 ? '' : 's'} hidden.{' '}
              <button className="link-btn tiny" onClick={() => void saveSettings((x) => ({ ...x, integrations: { ...x.integrations, hiddenStations: [] } }))}>
                Show Them Again
              </button>
            </p>
          )}
          {cache.source !== 'google' && !i.googlePlacesKey && (
            <p className="tiny muted mt">
              Station prices aren’t public for free. Pebbles uses the prices from your fill-ups and the ones you tap in. For live posted prices,{' '}
              <button className="link-btn" onClick={() => go('settings', 'connections')}>
                Add a Google Maps Key
              </button>
              .
            </p>
          )}
        </div>
      )}

      {pricing && <PriceSheet station={pricing.station} fromMaps={pricing.fromMaps} current={stations.find((x) => x.id === pricing.station.id)?.price ?? null} onClose={() => setPricing(null)} />}
    </div>
  );
}

function PriceSheet({ station, fromMaps, current, onClose }: { station: Station; fromMaps: boolean; current: number | null; onClose: () => void }) {
  const [v, setV] = useState<number | null>(fromMaps ? null : current);
  return (
    <Sheet
      title={station.name}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {fromMaps ? 'Skip' : 'Cancel'}
          </button>
          <button
            className="btn primary"
            disabled={!v || v < 1 || v > 9}
            onClick={async () => {
              await logGasPrice(station, v!);
              onClose();
            }}
          >
            Save Price
          </button>
        </>
      }
    >
      <Field
        label={`Regular, per ${units(getSettingsRegion()).canada ? 'Liter' : 'Gallon'}`}
        hint={fromMaps ? 'Type the price Google Maps showed. It’s saved for this station and used in your gas budget.' : 'What the sign says today'}
      >
        <NumberInput value={v} onChange={setV} prefix="$" allowEmpty autoFocus placeholder={current ? current.toFixed(3) : '3.299'} />
      </Field>
      <button
        className="btn ghost small mt"
        onClick={async () => {
          await saveSettings((x) => ({
            ...x,
            integrations: { ...x.integrations, hiddenStations: [...(x.integrations.hiddenStations ?? []).filter((h) => h.id !== station.id), { id: station.id, name: station.name }] },
          }));
          onClose();
        }}
      >
        <EyeOff /> Closed or No Gas Pumps? Hide It
      </button>
    </Sheet>
  );
}

/** Where you live, for units in sheets that don't get the app's data. */
function getSettingsRegion(): string {
  return store.get('settings', 'settings')?.stateTax.state ?? 'CO';
}
