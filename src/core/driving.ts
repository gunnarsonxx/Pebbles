// Your car, from odometer readings: how far you drive, when, how many miles a gallon,
// and what that costs a month.
import { addDays, diffDays } from './dates';
import { round2 } from './money';
import type { DriveEntry, ISODate } from './types';

export interface DrivingStats {
  readings: number;
  days: number; // span of the readings used
  milesPerDay: number;
  milesPerMonth: number;
  mpg: number | null;
  mpgFrom: 'fillups' | 'dash' | null;
  fillups: number;
  dashReadings: number;
  fillupMpg: number | null; // what your fill-ups work out to, shown next to the dash number
  skipped: SkippedStretch[]; // stretches left out of mpg (a missed fill-up)
  byWeekday: { day: string; miles: number }[]; // average miles on each weekday
  work: { perDay: number; days: number } | null; // average on days you worked
  off: { perDay: number; days: number } | null; // average on days off
  lastOdometer: number | null;
  lastDate: ISODate | null;
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Miles per day, spread evenly over the days between two readings. */
function dailyMiles(entries: DriveEntry[]): Map<ISODate, number> {
  const out = new Map<ISODate, number>();
  for (let i = 1; i < entries.length; i++) {
    const a = entries[i - 1];
    const b = entries[i];
    const miles = b.odometer - a.odometer;
    const span = Math.max(1, diffDays(b.date, a.date));
    if (miles < 0 || miles > 2000 * span) continue; // a typo, not a road trip
    // a reading taken the same day as the last one adds to that day
    if (b.date === a.date) {
      out.set(b.date, (out.get(b.date) ?? 0) + miles);
      continue;
    }
    for (let k = 1; k <= span; k++) {
      const d = addDays(a.date, k);
      out.set(d, (out.get(d) ?? 0) + miles / span);
    }
  }
  return out;
}

export interface SkippedStretch {
  from: ISODate;
  to: ISODate;
  miles: number;
  mpg: number | null; // what it would have worked out to
  reason: 'too-high';
}

/**
 * MPG between full fill-ups: miles driven ÷ gallons that refilled them. A stretch is left out when you said you missed
 * logging a fill-up in it, or when its mpg is far above your usual (more than 1.5×), which is what an unlogged
 * fill-up looks like: the miles count but its gallons don't.
 */
export function fillupMpg(entries: DriveEntry[], usualMpg: number | null = null): { mpg: number; fillups: number; skipped: SkippedStretch[] } | null {
  const r = mpgStretches(entries, usualMpg);
  return r.mpg != null ? { mpg: r.mpg, fillups: r.fillups, skipped: r.skipped } : null;
}

export function mpgStretches(entries: DriveEntry[], usualMpg: number | null = null): { mpg: number | null; fillups: number; skipped: SkippedStretch[] } {
  const full = entries.filter((e) => e.gallons && e.gallons > 0 && e.full !== false);
  const stretches: { from: DriveEntry; to: DriveEntry; miles: number; gallons: number }[] = [];
  for (let i = 1; i < full.length; i++) {
    const m = full[i].odometer - full[i - 1].odometer;
    if (m <= 0 || m > 1200) continue;
    // gallons of every fill-up after the last full one, up to and including this one
    const between = entries.filter((e) => e.odometer > full[i - 1].odometer && e.odometer <= full[i].odometer);
    stretches.push({
      from: full[i - 1],
      to: full[i],
      miles: m,
      gallons: between.reduce((s, e) => s + (e.gallons ?? 0), 0),
    });
  }
  const skipped: SkippedStretch[] = [];
  const ok = stretches.filter((x) => {
    return x.gallons > 0;
  });
  // what "usual" is: the middle of your own stretches once there are a few, else your dash or Settings number
  const mpgs = ok.map((x) => x.miles / x.gallons).sort((a, b) => a - b);
  const median = mpgs.length >= 3 ? mpgs[Math.floor(mpgs.length / 2)] : null;
  const usual = median ?? usualMpg ?? (mpgs.length === 2 ? mpgs[0] : null);
  const kept = ok.filter((x) => {
    const m = x.miles / x.gallons;
    if (usual && m > usual * 1.5) {
      skipped.push({ from: x.from.date, to: x.to.date, miles: x.miles, mpg: round2(m), reason: 'too-high' });
      return false;
    }
    return true;
  });
  const miles = kept.reduce((s, x) => s + x.miles, 0);
  const gallons = kept.reduce((s, x) => s + x.gallons, 0);
  return { mpg: kept.length && gallons > 0 ? round2(miles / gallons) : null, fillups: kept.length, skipped };
}

/**
 * Your car's own mpg readings, weighted by how far each drive went (a 60-mile drive counts more than a 3-mile one).
 * A reading's drive is the miles since your previous log; when you missed logging a trip before it, those miles
 * include trips the reading doesn't cover, so it counts as a typical drive instead.
 */
/** Trips went unlogged before this one: you said so, or it started past where your last log ended. */
export const MISSED_GAP = 5; // a few miles between logs (parking, a quick stop) isn't a missed trip

export function missedBefore(e: DriveEntry, prev: DriveEntry | null): boolean {
  // what you said wins: switched off means no trips were missed, whatever the numbers look like
  if (e.missedTrip != null) return e.missedTrip;
  return prev != null && e.startOdometer != null && e.startOdometer > prev.odometer + MISSED_GAP;
}

export function dashMpg(entries: DriveEntry[], today: ISODate, windowDays = 120): { mpg: number; readings: number } | null {
  const sorted = [...entries].sort((a, b) => a.odometer - b.odometer || a.at - b.at);
  const rows: { mpg: number; miles: number | null }[] = [];
  sorted.forEach((e, i) => {
    if (!e.dashMpg || e.dashMpg <= 1 || e.dashMpg >= 80 || diffDays(today, e.date) > windowDays) return;
    const prev = i > 0 ? sorted[i - 1] : null;
    const m = prev ? e.odometer - prev.odometer : null;
    // the trip's own miles when you gave where it started; else the miles since your last log (unless trips were missed)
    const trip = e.startOdometer != null && e.odometer > e.startOdometer ? e.odometer - e.startOdometer : null;
    rows.push({ mpg: e.dashMpg, miles: trip != null && trip < 1000 ? trip : !missedBefore(e, prev) && m != null && m > 0 && m < 1000 ? m : null });
  });
  if (!rows.length) return null;
  const known = rows
    .map((r) => r.miles)
    .filter((m): m is number => m != null)
    .sort((a, b) => a - b);
  const typical = known.length ? known[Math.floor(known.length / 2)] : 1;
  let w = 0;
  let sum = 0;
  for (const r of rows) {
    const weight = r.miles ?? typical;
    w += weight;
    sum += weight * r.mpg;
  }
  return { mpg: round2(sum / w), readings: rows.length };
}

export function drivingStats(all: DriveEntry[], today: ISODate, workDates: Set<ISODate> = new Set(), windowDays = 120, settingsMpg: number | null = null): DrivingStats | null {
  const entries = [...all].filter((e) => e.odometer > 0).sort((a, b) => a.odometer - b.odometer || a.at - b.at);
  if (!entries.length) return null;
  const last = entries[entries.length - 1];
  const recent = entries.filter((e) => diffDays(today, e.date) <= windowDays);
  const use = recent.length >= 2 ? recent : entries;
  const days = Math.max(1, diffDays(use[use.length - 1].date, use[0].date));
  const miles = use[use.length - 1].odometer - use[0].odometer;
  const perDay = use.length >= 2 && miles >= 0 ? miles / days : 0;

  // your dash readings come first; fill-ups are the backup (and a cross-check)
  const dash = dashMpg(entries, today, windowDays) ?? dashMpg(entries, today, 100000);
  const dashAvg = dash?.mpg ?? null;
  const fu = fillupMpg(entries, dashAvg ?? settingsMpg);
  const mpg = dashAvg ?? fu?.mpg ?? null;

  const daily = dailyMiles(use);
  const wd = DOW.map(() => ({ miles: 0, n: 0 }));
  let work = { miles: 0, n: 0 };
  let off = { miles: 0, n: 0 };
  for (const [d, m] of daily) {
    const i = new Date(`${d}T12:00:00`).getDay();
    wd[i].miles += m;
    wd[i].n++;
    if (workDates.size) {
      if (workDates.has(d)) work = { miles: work.miles + m, n: work.n + 1 };
      else off = { miles: off.miles + m, n: off.n + 1 };
    }
  }
  return {
    readings: entries.length,
    days,
    milesPerDay: round2(perDay),
    milesPerMonth: Math.round(perDay * 30.4),
    mpg,
    mpgFrom: dashAvg != null ? 'dash' : fu ? 'fillups' : null,
    dashReadings: dash?.readings ?? 0,
    fillups: fu?.fillups ?? 0,
    fillupMpg: fu?.mpg ?? null,
    skipped: mpgStretches(entries, dashAvg ?? settingsMpg).skipped,
    byWeekday: wd.map((x, i) => ({ day: DOW[i], miles: x.n ? round2(x.miles / x.n) : 0 })),
    work: work.n ? { perDay: round2(work.miles / work.n), days: work.n } : null,
    off: off.n ? { perDay: round2(off.miles / off.n), days: off.n } : null,
    lastOdometer: last.odometer,
    lastDate: last.date,
  };
}

/** Enough to trust over the numbers you typed in Settings: two weeks and a few readings. */
export const trustworthy = (s: DrivingStats | null): s is DrivingStats => !!s && s.readings >= 3 && s.days >= 14 && s.milesPerMonth > 0;

export function monthlyFuelCost(milesPerMonth: number, mpg: number, perGallon: number): number {
  return round2((milesPerMonth / mpg) * perGallon);
}
