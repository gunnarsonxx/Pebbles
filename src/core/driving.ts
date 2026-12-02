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
  reason: 'missed' | 'too-high';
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
  const stretches: { from: DriveEntry; to: DriveEntry; miles: number; gallons: number; missed: boolean }[] = [];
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
      missed: between.some((e) => e.missedBefore),
    });
  }
  const skipped: SkippedStretch[] = [];
  const ok = stretches.filter((x) => {
    if (x.missed || x.gallons <= 0) {
      skipped.push({ from: x.from.date, to: x.to.date, miles: x.miles, mpg: x.gallons > 0 ? round2(x.miles / x.gallons) : null, reason: 'missed' });
      return false;
    }
    return true;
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

export function drivingStats(all: DriveEntry[], today: ISODate, workDates: Set<ISODate> = new Set(), windowDays = 120, settingsMpg: number | null = null): DrivingStats | null {
  const entries = [...all].filter((e) => e.odometer > 0).sort((a, b) => a.odometer - b.odometer || a.at - b.at);
  if (!entries.length) return null;
  const last = entries[entries.length - 1];
  const recent = entries.filter((e) => diffDays(today, e.date) <= windowDays);
  const use = recent.length >= 2 ? recent : entries;
  const days = Math.max(1, diffDays(use[use.length - 1].date, use[0].date));
  const miles = use[use.length - 1].odometer - use[0].odometer;
  const perDay = use.length >= 2 && miles >= 0 ? miles / days : 0;

  const dash = entries.filter((e) => e.dashMpg && e.dashMpg > 5 && e.dashMpg < 80).slice(-5);
  const dashAvg = dash.length ? dash.reduce((s, e) => s + (e.dashMpg ?? 0), 0) / dash.length : null;
  const fu = fillupMpg(entries, dashAvg ?? settingsMpg);
  const mpg = fu ? fu.mpg : dashAvg ? round2(dashAvg) : null;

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
    mpgFrom: fu ? 'fillups' : mpg ? 'dash' : null,
    fillups: fu?.fillups ?? 0,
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
