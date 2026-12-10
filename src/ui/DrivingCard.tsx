import { useEffect, useState } from 'react';
import { Bell, Car, Gauge, Plus, Trash2 } from 'lucide-react';
import { carSupported } from '../platform/car';
import { CarReminderSheet } from './sheets/CarReminderSheet';
import { Field, NumberInput, Sheet, ToggleRow, useConfirm, useToast } from './components';
import { fillupMpg, monthlyFuelCost, trustworthy, MISSED_GAP } from '../core/driving';
import { units, type Units } from '../core/canada';
import { fmtShort, today, addDays } from '../core/dates';
import { uid, usd } from '../core/money';
import { store } from '../data/store';
import { updateTransaction } from '../data/actions';
import type { AppData } from '../data/useData';
import type { DriveEntry } from '../core/types';

// miles or kilometres, gallons or litres: set from where you live each time the card renders (its sheets render under it)
let U: Units = units('CO');
const mi = (n: number) => `${Math.round(n).toLocaleString()} ${U.dist}`;

// tapping the car reminder opens the log, even when this card wasn't on screen yet
let wantLog = false;
export function openCarLog() {
  wantLog = true;
  window.dispatchEvent(new Event('pebbles:log-car'));
}

/** Your car: odometer readings → how much you drive, your real mpg, and what gas costs a month. */
export function DrivingCard({ data }: { data: AppData }) {
  U = units(data.settings.stateTax.state);
  const [logging, setLogging] = useState(false);
  const [history, setHistory] = useState(false);
  const [reminder, setReminder] = useState(false);
  useEffect(() => {
    const open = () => {
      if (!wantLog) return;
      wantLog = false;
      setLogging(true);
    };
    open();
    window.addEventListener('pebbles:log-car', open);
    return () => window.removeEventListener('pebbles:log-car', open);
  }, []);
  const s = data.driving;
  // what you last paid: a fill-up you logged, a gas receipt or price you entered, else the Colorado average
  const price = data.drives.find((d) => d.perGallon)?.perGallon ?? data.gasPrices.find((g) => g.source !== 'google')?.perGallon ?? data.market?.gas?.price ?? null;
  const used = Boolean(trustworthy(s));
  const mpg = s?.mpg ?? data.settings.household.vehicleMpg;
  const cost = s && s.milesPerMonth && mpg && price ? monthlyFuelCost(s.milesPerMonth, mpg, price) : null;
  const max = Math.max(1, ...(s?.byWeekday.map((d) => d.miles) ?? [1]));

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <div className="eyebrow row gap-s">
            <Car size={14} /> Your Driving
          </div>
          <div className="small muted">Log the odometer whenever you think of it. Missed trips are fine: the miles still add up.</div>
        </div>
        <div className="row gap-s">
          {carSupported && (
            <button className="icon-btn" aria-label="Car reminder" title="Remind me in the car" onClick={() => setReminder(true)}>
              <Bell size={18} />
            </button>
          )}
          <button className="btn primary small" onClick={() => setLogging(true)}>
            <Gauge /> Log
          </button>
        </div>
      </div>

      {!s || s.readings < 2 ? (
        <p className="small ink2" style={{ margin: 0 }}>
          {s ? `Last reading: ${mi(s.lastOdometer ?? 0)} on ${fmtShort(s.lastDate!)}. ` : ''}
          After a few readings Pebbles shows how far you drive, your real {U.canada ? 'fuel use' : 'mpg'}, and what gas costs you a month. After two weeks it replaces the guess in your budget.
        </p>
      ) : (
        <>
          <div className="grid three">
            <div>
              <div className="small muted">Gas a month</div>
              <div className="big-number">{cost != null ? usd(cost, true) : '—'}</div>
              <div className="tiny muted">{price ? `at ${usd(price)}/${U.fuel}` : 'needs a gas price'}</div>
            </div>
            <div>
              <div className="small muted">You drive</div>
              <div className="big-number">{mi(s.milesPerMonth)}</div>
              <div className="tiny muted">a month · {s.milesPerDay.toFixed(1)} a day</div>
            </div>
            <div>
              <div className="small muted">Mileage</div>
              <div className="big-number">{U.effText(mpg)}</div>
              <div className="tiny muted">
                {s.mpgFrom === 'dash'
                  ? `from your dash, ${s.dashReadings} drive${s.dashReadings === 1 ? '' : 's'}${s.fillupMpg ? ` · fill-ups say ${s.fillupMpg}` : ''}`
                  : s.mpgFrom === 'fillups'
                    ? `from ${s.fillups} fill-up${s.fillups === 1 ? '' : 's'}`
                    : `from Settings until you log your dash ${U.canada ? 'reading' : 'mpg'}`}
              </div>
            </div>
          </div>
          {(s.work || s.off) && (
            <div className="row wrap small ink2 mt-s" style={{ gap: 14 }}>
              {s.work && <span>Work days: about {mi(s.work.perDay)}</span>}
              {s.off && <span>Days off: about {mi(s.off.perDay)}</span>}
            </div>
          )}
          <div className="drive-week mt-s" aria-label="Average miles by day of the week">
            {s.byWeekday.map((d) => (
              <div key={d.day} className="drive-day">
                <div className="drive-bar" style={{ height: `${Math.max(3, (d.miles / max) * 46)}px` }} title={`${d.day}: ${Math.round(d.miles)} ${U.dist}`} />
                <span className="tiny muted">{d.day[0]}</span>
              </div>
            ))}
          </div>
          {s.skipped.length > 0 && (
            <p className="tiny warn" style={{ margin: '8px 0 0' }}>
              Left out of your mpg: {s.skipped.map((k) => `${fmtShort(k.from)} – ${fmtShort(k.to)} (${U.effText(k.mpg)} can’t be right; probably a fill-up that wasn’t logged)`).join('; ')}. The miles
              still count.
            </p>
          )}
          <p className="tiny muted" style={{ margin: '8px 0 0' }}>
            {used
              ? 'Your budget’s gas money now comes from this log.'
              : `Your budget switches to this log after two weeks and three readings (${s.days} day${s.days === 1 ? '' : 's'}, ${s.readings} readings so far).`}
          </p>
        </>
      )}
      {data.drives.length > 0 && (
        <button className="link-btn small mt-s" onClick={() => setHistory(!history)}>
          {history ? 'Hide Readings' : `Show ${data.drives.length} Reading${data.drives.length === 1 ? '' : 's'}`}
        </button>
      )}
      {history && <DriveHistory data={data} />}
      {logging && <DriveSheet data={data} onClose={() => setLogging(false)} />}
      {reminder && <CarReminderSheet onClose={() => setReminder(false)} />}
    </div>
  );
}

function DriveHistory({ data }: { data: AppData }) {
  const ask = useConfirm();
  const list = data.drives.slice(0, 30);
  return (
    <div className="list mt-s">
      {list.map((e, i) => {
        const prev = list[i + 1];
        return (
          <div key={e.id} className="list-item small">
            <div className="grow">
              <div className="strong">{mi(e.odometer)}</div>
              <div className="tiny muted">
                {fmtShort(e.date)}
                {prev ? ` · +${mi(e.odometer - prev.odometer)}` : ''}
                {e.gallons ? ` · filled ${e.gallons} ${U.fuel}${e.perGallon ? ` at ${usd(e.perGallon)}` : ''}` : ''}
                {e.startOdometer != null && e.odometer >= e.startOdometer ? ` · trip ${mi(e.odometer - e.startOdometer)}` : ''}
                {e.missedTrip ? ' · after a trip you didn’t log' : ''}
                {e.dashMpg ? ` · dash ${U.effText(e.dashMpg)}` : ''}
              </div>
            </div>
            {e.missedTrip && (
              <button className="btn ghost small" onClick={() => void store.put('drives', { ...e, missedTrip: false })}>
                Not Missed
              </button>
            )}
            <button
              className="icon-btn"
              aria-label="Delete reading"
              onClick={async () => {
                if (await ask({ title: 'Delete this reading?', confirm: 'Delete', danger: true })) await store.remove('drives', e.id);
              }}
            >
              <Trash2 size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function DriveSheet({ data, onClose }: { data: AppData; onClose: () => void }) {
  const toast = useToast();
  const last = data.drives[0] ?? null;
  // a gas receipt from today fills in the fill-up; gas stations rarely give one, so today's (or yesterday's) gas charge
  // from your bank fills in the total instead
  const todaysFuel = data.receipts.find((r) => r.date === data.today && r.fuel)?.fuel ?? null;
  // recent gas-station charges that aren't a logged fill-up yet: only suggestions, since a stop can be snacks, not gas
  const linked = new Set(data.drives.map((d) => d.txnId).filter(Boolean));
  const gasCharges = data.txns.filter((t) => t.amount < 0 && t.category === 'gas' && t.date >= addDays(data.today, -3) && !linked.has(t.id)).slice(0, 3);
  const [usedTxn, setUsedTxn] = useState<string | null>(null);
  const [odo, setOdo] = useState<number | null>(null);
  const [dash, setDash] = useState<number | null>(null);
  const [filled, setFilled] = useState(!!todaysFuel);
  const [gallons, setGallons] = useState<number | null>(todaysFuel?.gallons ?? null);
  const [ppg, setPpg] = useState<number | null>(todaysFuel?.perGallon ?? data.drives.find((d) => d.perGallon)?.perGallon ?? data.gasPrices.find((g) => g.source !== 'google')?.perGallon ?? null);
  // the pump shows the total and the price a gallon: gallons follow from those
  const [total, setTotal] = useState<number | null>(todaysFuel?.gallons && todaysFuel?.perGallon ? Math.round(todaysFuel.gallons * todaysFuel.perGallon * 100) / 100 : null);
  const gal = gallons ?? (total && ppg ? Math.round((total / ppg) * 1000) / 1000 : null);
  const [full, setFull] = useState(true);
  const [missed, setMissed] = useState<boolean | null>(null); // null: not touched, so the trip start decides
  const [start, setStart] = useState<number | null>(null);
  const usual = data.driving?.mpg ?? data.settings.household.vehicleMpg ?? null;
  const since = odo != null && last ? odo - last.odometer : null;
  const bad = odo != null && last != null && odo < last.odometer;
  // where this trip started: past your last log means miles went unlogged in between
  const gap = start != null && last ? Math.round(start - last.odometer) : null;
  const startLow = gap != null && gap < -1;
  const startHigh = start != null && odo != null && start > odo;
  const autoMissed = gap != null && gap > MISSED_GAP;
  const isMissed = missed ?? autoMissed;
  const tripMiles = start != null && odo != null && odo >= start ? odo - start : null;
  // mpg since your last full fill-up (readings in between are fine; partial fills in between add their gallons)
  const lastFull = data.drives.find((d) => d.gallons && d.full !== false) ?? null;
  const preview =
    filled && gal && full && lastFull && odo != null && odo > lastFull.odometer
      ? fillupMpg(
          [...data.drives.filter((d) => d.odometer >= lastFull.odometer), { id: 'x', date: data.today, at: Date.now(), odometer: odo, gallons: gal, full }].sort((a, b) => a.odometer - b.odometer),
        )
      : null;

  return (
    <Sheet
      title="Log Your Car"
      onClose={onClose}
      footer={
        <button
          className="btn primary"
          disabled={!odo || bad || startHigh}
          onClick={async () => {
            const e: DriveEntry = {
              id: uid('drv_'),
              date: today(),
              at: Date.now(),
              odometer: odo!,
              // typed as your dash shows it (mpg, or L/100 km in Canada); kept as distance per unit of fuel
              dashMpg: dash != null && dash > 0 ? U.fromEff(dash) : null,
              gallons: filled ? gal : null,
              perGallon: filled ? (ppg ?? (total && gallons ? Math.round((total / gallons) * 1000) / 1000 : null)) : null,
              full: filled ? full : undefined,
              missedTrip: missed != null ? missed : autoMissed ? true : undefined,
              startOdometer: start,
              txnId: filled ? usedTxn : null,
            };
            await store.put('drives', e);
            toast(since != null && since > 0 ? `Logged · ${mi(since)} since last time` : 'Logged');
            onClose();
          }}
        >
          <Plus /> Save
        </button>
      }
    >
      <div className="col gap-l">
        <Field label="Odometer" hint={last ? `Last time: ${mi(last.odometer)} on ${fmtShort(last.date)}` : `The total ${U.canada ? 'kilometres' : 'miles'} on your dash`}>
          <NumberInput value={odo} onChange={setOdo} allowEmpty suffix="mi" autoFocus ariaLabel="Odometer" />
        </Field>
        {since != null && since >= 0 && <div className="small ink2">{mi(since)} since your last reading.</div>}
        {bad && <div className="small bad">That’s lower than your last reading ({mi(last!.odometer)}). Check the number.</div>}
        <Field label="This Trip Started At (Optional)" hint="The odometer when you set off. Pebbles uses it to spot trips you didn’t log.">
          <NumberInput value={start} onChange={setStart} allowEmpty suffix="mi" ariaLabel="Trip start odometer" />
        </Field>
        {last && start == null && (
          <button className="link-btn small" style={{ alignSelf: 'flex-start', marginTop: -8 }} onClick={() => setStart(last.odometer)}>
            Same as Last Time ({mi(last.odometer)})
          </button>
        )}
        {tripMiles != null && !startHigh && <div className="small ink2">This trip: {mi(tripMiles)}.</div>}
        {startHigh && <div className="small bad">The start is higher than the odometer now. Check the numbers.</div>}
        {startLow && <div className="small warn">That’s lower than your last reading ({mi(last!.odometer)}). Check the number.</div>}
        {autoMissed && missed == null && (
          <div className="small warn">
            {mi(gap!)} between your last log and this trip’s start, so it looks like a trip you didn’t log. Pebbles turned the switch on below; turn it off if that’s not right. The miles count either
            way.
          </div>
        )}
        <ToggleRow
          title="I Missed Logging a Trip Before This"
          hint={`The ${U.canada ? 'kilometres' : 'miles'} still count. Your dash reading below counts as this drive’s only, not spread over the trips you didn’t log.`}
          on={isMissed}
          onChange={setMissed}
        />
        <Field label={`${U.canada ? 'L/100 km' : 'MPG'} on Your Dash (Optional)`} hint="For this drive. Leave it blank if you don’t have it.">
          <NumberInput value={dash} onChange={setDash} allowEmpty suffix={U.canada ? 'L/100' : 'mpg'} ariaLabel="Dash mpg" />
        </Field>
        {gasCharges.length > 0 && (
          <div className="coverage-math">
            <div className="small strong">Gas station charges from your bank</div>
            <div className="tiny muted" style={{ marginBottom: 4 }}>
              Was one of these a fill-up? Stops for snacks or drinks aren’t gas: mark those and they stop counting as gas.
            </div>
            {gasCharges.map((t) => (
              <div key={t.id} className="row between small" style={{ padding: '4px 0', gap: 8, flexWrap: 'wrap' }}>
                <span>
                  {t.merchant || t.description} · {fmtShort(t.date)} · <strong>{usd(-t.amount)}</strong>
                  {-t.amount < 15 && <span className="tiny muted"> · small, maybe snacks</span>}
                </span>
                <span className="row gap-s">
                  <button
                    className={`btn small${usedTxn === t.id ? ' primary' : ''}`}
                    onClick={() => {
                      setUsedTxn(t.id);
                      setFilled(true);
                      setTotal(-t.amount);
                      setGallons(null);
                    }}
                  >
                    {usedTxn === t.id ? 'This Fill-Up' : 'Use as This Fill-Up'}
                  </button>
                  <button
                    className="btn ghost small"
                    onClick={async () => {
                      await updateTransaction({ ...t, category: 'shopping', note: t.note || 'Gas station, not gas' });
                      if (usedTxn === t.id) setUsedTxn(null);
                      toast(`${usd(-t.amount)} at ${t.merchant || 'the gas station'} no longer counts as gas`);
                    }}
                  >
                    Not Gas
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}
        <ToggleRow title="I Filled Up" hint={`Two fill-ups in a row give your exact ${U.canada ? 'fuel use' : 'mpg'}`} on={filled} onChange={setFilled} />
        {filled && (
          <>
            <div className="small ink2">From the pump: any two of these and Pebbles works out the third.</div>
            <div className="form-grid two">
              <Field label="Total Paid" hint={usedTxn ? 'From your bank; change it to just the gas if you bought other things too' : undefined}>
                <NumberInput value={total} onChange={setTotal} allowEmpty prefix="$" money ariaLabel="Total paid" />
              </Field>
              <Field label={`Price per ${U.canada ? 'Litre' : 'Gallon'}`}>
                <NumberInput value={ppg} onChange={setPpg} allowEmpty prefix="$" ariaLabel="Price per gallon" />
              </Field>
              <Field label={U.canada ? 'Litres' : 'Gallons'} hint={gallons == null && gal ? `About ${gal} ${U.fuel}` : undefined}>
                <NumberInput value={gallons} onChange={setGallons} allowEmpty ariaLabel="Gallons" />
              </Field>
            </div>
            <ToggleRow title="Filled to Full" hint="Turn off if you only put in some" on={full} onChange={setFull} />
            {todaysFuel && <div className="tiny muted">Filled in from today’s gas receipt.</div>}
            {preview &&
              (usual && preview.mpg > usual * 1.5 ? (
                <div className="small warn">
                  That would be {U.effText(preview.mpg)}, far better than your usual {U.effText(usual)}, which usually means a fill-up in between wasn’t logged. Pebbles leaves this stretch out of your
                  fill-up numbers.
                </div>
              ) : (
                <div className="small good">That works out to {U.effText(preview.mpg)} since your last fill-up.</div>
              ))}
          </>
        )}
      </div>
    </Sheet>
  );
}
