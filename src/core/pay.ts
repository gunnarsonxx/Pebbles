// Pay periods, the default schedule, and gross pay with overtime.
//
// Gross pay is presented the way you think about it: "base pay" for a normal
// two weeks (e.g. 80 h x base rate), then adjustments for days that differ
// (different rate, missed day, extra day, PTO...) and any overtime premium.
//
// Overtime follows the FLSA "regular rate" method by default: all hours are
// paid at their own rate (straight time) and each overtime hour adds a 0.5x
// premium of the week's weighted-average rate. Colorado also requires overtime
// for hours over 12 in a workday, which is the default daily threshold.
import { addDays, dayOfWeek, diffDays, fmtDay, fmtTime, rangeDays } from './dates';
import { BASE_RATE_ID } from './defaults';
import { round2 } from './money';
import type { DayStatus, ISODate, PayRate, PaySettings, WorkDay, WorkSegment, RateBefore } from './types';
import { holidayOn, type HolidayDef } from './holidays';

export interface Period {
  index: number;
  start: ISODate;
  end: ISODate;
  payday: ISODate;
}

export function periodByIndex(pay: PaySettings, index: number): Period {
  const start = addDays(pay.periodAnchor, index * 14);
  const end = addDays(start, 13);
  return { index, start, end, payday: addDays(end, pay.paydayOffset) };
}

/** The pay period whose work dates include `date`. */
export function periodContaining(pay: PaySettings, date: ISODate): Period {
  const idx = Math.floor(diffDays(date, pay.periodAnchor) / 14);
  return periodByIndex(pay, idx);
}

/** The next period that has not been paid yet as of `date` (payday >= date). */
export function upcomingPayPeriod(pay: PaySettings, date: ISODate): Period {
  let p = periodContaining(pay, date);
  // walk back while the previous period's payday is still upcoming
  for (let i = 0; i < 4; i++) {
    const prev = periodByIndex(pay, p.index - 1);
    if (prev.payday >= date) p = prev;
    else break;
  }
  while (p.payday < date) p = periodByIndex(pay, p.index + 1);
  return p;
}

/**
 * The next paycheck you haven't been paid yet. On (or a few days before) payday it's that day's check until
 * the deposit shows up; once it has, or once payday is over at midnight, it's the following one.
 */
export function nextUnpaidPeriod(pay: PaySettings, date: ISODate, received: (periodStart: ISODate) => boolean): Period {
  const p = upcomingPayPeriod(pay, date);
  return received(p.start) && diffDays(p.payday, date) <= 4 ? periodByIndex(pay, p.index + 1) : p;
}

export function paydaysBetween(pay: PaySettings, from: ISODate, to: ISODate): Period[] {
  const out: Period[] = [];
  let p = upcomingPayPeriod(pay, from);
  while (p.payday <= to) {
    out.push(p);
    p = periodByIndex(pay, p.index + 1);
  }
  return out;
}

type Rated = { rate: number; rateBefore?: RateBefore[] };

/** The rate for hours worked on a date: a raise starts at midnight on its date, and older days keep the old rate. */
export function rateOn(r: Rated, date: ISODate): number {
  const old = (r.rateBefore ?? []).filter((x) => date < x.before).sort((a, b) => a.before.localeCompare(b.before))[0];
  return old ? old.rate : r.rate;
}
export const baseRateOn = (pay: PaySettings, date: ISODate) => rateOn({ rate: pay.baseRate, rateBefore: pay.rateBefore }, date);

/** A raise from a date on: everything before it keeps `was`, and a later raise stays as it is. */
export function withRaise(r: Rated, from: ISODate, was: number, now: number): Required<Rated> {
  const all = [...(r.rateBefore ?? [])].sort((a, b) => a.before.localeCompare(b.before));
  const later = all.filter((x) => x.before > from);
  return {
    rate: later.length ? r.rate : now,
    rateBefore: [...all.filter((x) => x.before < from), { before: from, rate: was }, ...later.map((x, i) => (i === 0 ? { ...x, rate: now } : x))],
  };
}

/** Take a raise back: the rate before it carries on. */
export function withoutRaise(r: Rated, from: ISODate): Required<Rated> {
  const was = (r.rateBefore ?? []).find((x) => x.before === from);
  if (!was) return { rate: r.rate, rateBefore: r.rateBefore ?? [] };
  const next = withRaise(r, from, was.rate, was.rate);
  return { rate: next.rate, rateBefore: next.rateBefore.filter((x) => x.before !== from) };
}

/** A base rate on a pay stub that Pebbles doesn't have for those days: a raise from that period's start. */
export function stubRaise(
  pay: PaySettings,
  stub: { hours: { label: string; rate: number | null }[]; periodStart: ISODate | null; payDate: ISODate | null },
  hasOlderChecks: boolean,
): { rate: number; from: ISODate | null; was: number } | null {
  const reg = [...new Set(stub.hours.filter((h) => /reg/i.test(h.label) && h.rate).map((h) => h.rate as number))];
  if (reg.length !== 1) return null; // two rates: the raise came mid-period, and a stub doesn't say which day
  const ref = stub.periodStart ?? (stub.payDate ? addDays(stub.payDate, -pay.paydayOffset - 13) : null);
  const p = ref ? periodContaining(pay, ref) : null;
  const on = p ? rangeDays(addDays(p.start, -1), p.end).map((d) => baseRateOn(pay, d)) : [pay.baseRate];
  if (on.some((x) => Math.abs(x - reg[0]) < 0.006)) return null;
  const was = on[on.length - 1];
  if (Math.abs(was - pay.baseRate) > 0.005) return null; // an old stub, from before a raise Pebbles knows about
  return { rate: reg[0], from: p && hasOlderChecks ? p.start : null, was };
}

export function allRates(pay: Pick<PaySettings, 'baseRate' | 'rateBefore'>, rates: PayRate[]): PayRate[] {
  const base: PayRate = { id: BASE_RATE_ID, name: 'Base', rate: pay.baseRate, rateBefore: pay.rateBefore, gem: 'quartz', isBase: true };
  return [base, ...rates.filter((r) => r.id !== BASE_RATE_ID)];
}

export interface ResolvedSegment {
  hours: number;
  rate: number;
  rateName: string;
  rateId: string | null;
}

export interface ResolvedDay {
  date: ISODate;
  scheduled: boolean; // part of the normal schedule
  edited: boolean; // has an override
  status: DayStatus | 'off';
  segments: ResolvedSegment[];
  workedHours: number;
  paidLeaveHours: number;
  straightPay: number; // hours x rates (no overtime)
  leavePay: number;
  holidayPremium: number;
  defaultPay: number; // what this day contributes to "base pay"
  note: string;
  preShare?: number; // share of this shift's hours before midnight, when the shift has its own times
  times?: { start: string; end: string }; // the shift's own start and end, when set
  holiday?: HolidayDef | null; // a paid holiday falls on this calendar day
  countedHours?: number; // hours counted on this calendar day (overnight shifts)
  /** a raise starts at midnight during this shift: the whole shift at the rates before it, and after it */
  raise?: { pre: DayPay; post: DayPay };
}
type DayPay = Pick<ResolvedDay, 'straightPay' | 'leavePay' | 'holidayPremium' | 'defaultPay' | 'segments'>;

function resolveSegments(segments: WorkSegment[], rates: PayRate[], baseRate: number): ResolvedSegment[] {
  return segments
    .filter((s) => s.hours > 0)
    .map((s) => {
      const preset = s.rateId ? rates.find((r) => r.id === s.rateId) : null;
      const rate = preset ? preset.rate : (s.rate ?? baseRate);
      return { hours: s.hours, rate, rateName: preset ? preset.name : 'Custom', rateId: preset ? preset.id : null };
    });
}

/** A shift, with each hour at the rate for the day it's worked (`rates` from allRates). */
export function resolveDay(date: ISODate, pay: PaySettings, rates: PayRate[], override: WorkDay | undefined): ResolvedDay {
  const at = (d: ISODate) =>
    resolveAt(
      date,
      { ...pay, baseRate: baseRateOn(pay, d) },
      rates.map((r) => ({ ...r, rate: rateOn(r, d) })),
      override,
    );
  const pre = at(date);
  const next = addDays(date, 1);
  if (!shiftSplit(pay).overnight && (pre.preShare ?? 1) >= 1) return pre;
  if (![pay, ...rates].some((r) => r.rateBefore?.some((x) => x.before === next))) return pre;
  const post = at(next);
  const f = pre.preShare ?? preMidnightShare(pre.workedHours || pre.paidLeaveHours, pay);
  const sp = shiftSplit(pay);
  const usual = pre.preShare ?? (sp.overnight ? sp.pre / (sp.pre + sp.post) : 1);
  const mix = (k: 'straightPay' | 'leavePay' | 'holidayPremium' | 'defaultPay', share: number) => pre[k] * share + post[k] * (1 - share);
  return { ...pre, straightPay: mix('straightPay', f), leavePay: mix('leavePay', f), holidayPremium: mix('holidayPremium', f), defaultPay: mix('defaultPay', usual), raise: { pre, post } };
}

function resolveAt(date: ISODate, pay: PaySettings, rates: PayRate[], override: WorkDay | undefined): ResolvedDay {
  const scheduled = pay.workDays.includes(dayOfWeek(date));
  const defaultPay = scheduled ? pay.hoursPerDay * pay.baseRate : 0;
  const base = { date, scheduled, defaultPay, holidayPremium: 0, note: override?.note ?? '' };
  if (!override) {
    if (!scheduled) return { ...base, edited: false, status: 'off', segments: [], workedHours: 0, paidLeaveHours: 0, straightPay: 0, leavePay: 0 };
    const segs = [{ hours: pay.hoursPerDay, rate: pay.baseRate, rateName: 'Base', rateId: BASE_RATE_ID }];
    return {
      ...base,
      edited: false,
      status: 'worked',
      segments: segs,
      workedHours: pay.hoursPerDay,
      paidLeaveHours: 0,
      straightPay: pay.hoursPerDay * pay.baseRate,
      leavePay: 0,
    };
  }
  if (override.status === 'worked') {
    const segs = resolveSegments(override.segments, rates, pay.baseRate);
    const hours = segs.reduce((s, x) => s + x.hours, 0);
    const straight = segs.reduce((s, x) => s + x.hours * x.rate, 0);
    const holidayPremium = override.workedHoliday ? straight * Math.max(0, pay.holidayMultiplier - 1) : 0;
    const own = override.start && override.end ? splitTimes(override.start, override.end, pay) : null;
    return {
      ...base,
      preShare: own ? (own.overnight ? (hours > 0 ? Math.min(hours, own.pre) / hours : 1) : 1) : undefined,
      times: own ? { start: override.start!, end: override.end! } : undefined,
      edited: true,
      status: hours > 0 ? 'worked' : 'off',
      segments: segs,
      workedHours: hours,
      paidLeaveHours: 0,
      straightPay: straight,
      leavePay: 0,
      holidayPremium,
    };
  }
  if (override.status === 'missed') {
    return { ...base, edited: true, status: 'missed', segments: [], workedHours: 0, paidLeaveHours: 0, straightPay: 0, leavePay: 0 };
  }
  const paid = override.paidHours ?? pay.hoursPerDay;
  return {
    ...base,
    edited: true,
    status: override.status,
    segments: [],
    workedHours: 0,
    paidLeaveHours: paid,
    straightPay: 0,
    leavePay: paid * pay.baseRate,
  };
}

export interface Adjustment {
  date: ISODate | null;
  label: string;
  detail: string;
  amount: number;
  kind: 'rate' | 'missed' | 'extra' | 'short' | 'leave' | 'holiday' | 'overtime';
}

export interface WeekOvertime {
  weekStart: ISODate;
  hours: number;
  otHours: number;
  regularRate: number;
  premium: number;
}

export interface GrossResult {
  period: Period;
  days: ResolvedDay[];
  scheduledHours: number;
  basePay: number;
  baseLines: { rate: number; hours: number; pay: number }[]; // base pay at each rate (two when a raise starts)
  adjustments: Adjustment[];
  weeks: WeekOvertime[];
  workedHours: number;
  leaveHours: number;
  otHours: number;
  otPremium: number;
  gross: number;
}

// ---------------- overnight shifts ----------------
// A shift belongs to the night it starts, but its hours count on the calendar day they
// are worked (that's how payroll splits them between days, weeks and pay periods).

function minutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** When a holiday's pay starts and ends: its own times, or the whole date (midnight to midnight). */
export function holidayWindow(id: string, pay: Pick<PaySettings, 'holidays'>): { start: string; end: string; nextDay: boolean } {
  return pay.holidays.windows?.[id] ?? { start: '00:00', end: '00:00', nextDay: true };
}

/**
 * The paid hours of a shift (from `start` to `end`, starting on `date`) that fall inside paid-holiday hours, split
 * into before midnight (on `date`) and after (the next day). Holidays next to each other (Christmas Eve from 3 PM,
 * then Christmas until 7 AM the day after) count as one stretch, never twice. An unpaid break comes off evenly.
 */
export function holidayHoursInShift(date: ISODate, start: string, end: string, paidHours: number, pay: Pick<PaySettings, 'holidays'>): { pre: number; post: number; names: string[] } {
  const none = { pre: 0, post: 0, names: [] as string[] };
  if (!pay.holidays.ids?.length || paidHours <= 0) return none;
  const s = minutes(start);
  let e = minutes(end);
  if (e <= s) e += 1440;
  const wins: { a: number; b: number; name: string }[] = [];
  for (let k = -1; k <= 2; k++) {
    const h = holidayOn(addDays(date, k), pay.holidays);
    if (!h) continue;
    const w = holidayWindow(h.id, pay);
    const a = k * 1440 + minutes(w.start);
    const b = (k + (w.nextDay ? 1 : 0)) * 1440 + minutes(w.end);
    if (b > a) wins.push({ a, b, name: h.name });
  }
  wins.sort((x, y) => x.a - y.a);
  // merge overlapping windows, then overlap with the shift
  const merged: { a: number; b: number }[] = [];
  for (const w of wins) {
    const last = merged[merged.length - 1];
    if (last && w.a <= last.b) last.b = Math.max(last.b, w.b);
    else merged.push({ a: w.a, b: w.b });
  }
  let pre = 0;
  let post = 0;
  for (const m of merged) {
    const a = Math.max(m.a, s);
    const b = Math.min(m.b, e);
    if (b <= a) continue;
    pre += Math.max(0, Math.min(b, 1440) - a);
    post += Math.max(0, b - Math.max(a, 1440));
  }
  if (pre + post <= 0) return none;
  const scale = paidHours / ((e - s) / 60);
  const names = [...new Set(wins.filter((w) => w.a < e && w.b > s).map((w) => w.name))];
  return { pre: round2((pre / 60) * scale), post: round2((post / 60) * scale), names };
}

/** Paid hours before and after midnight for a shift from `start` to `end` (break taken off one side). */
export function splitTimes(start: string, end: string, pay: Pick<PaySettings, 'breakMinutes' | 'breakAfterMidnight'>): { overnight: boolean; pre: number; post: number } {
  const s = minutes(start);
  const e = minutes(end);
  const b = (pay.breakMinutes || 0) / 60;
  if (e > s) return { overnight: false, pre: round2(Math.max(0, (e - s) / 60 - b)), post: 0 };
  // a break on the side of midnight that has no time at all comes off the other side
  let pre = (1440 - s) / 60;
  let post = e / 60;
  if (pay.breakAfterMidnight && post >= b) post -= b;
  else if (!pay.breakAfterMidnight && pre >= b) pre -= b;
  else if (post >= b) post -= b;
  else pre -= b;
  return { overnight: true, pre: round2(Math.max(0, pre)), post: round2(Math.max(0, post)) };
}

/** Normal paid hours before and after midnight for one shift. */
export function shiftSplit(pay: PaySettings): { overnight: boolean; pre: number; post: number } {
  if (!pay.shiftStart || !pay.shiftEnd) return { overnight: false, pre: pay.hoursPerDay, post: 0 };
  const sp = splitTimes(pay.shiftStart, pay.shiftEnd, pay);
  if (!sp.overnight) return { overnight: false, pre: pay.hoursPerDay, post: 0 };
  return sp;
}

/** Hours for a shift with its own start/end times. */
export function hoursForTimes(start: string, end: string, pay: PaySettings): number {
  const sp = splitTimes(start, end, pay);
  return round2(sp.pre + sp.post);
}

/** Paid hours for one shift, normally. */
export function shiftHours(pay: PaySettings): number {
  const sp = shiftSplit(pay);
  return sp.overnight ? round2(sp.pre + sp.post) : pay.hoursPerDay;
}

/** How much of a shift of `hours` falls before midnight (leaving early trims the morning part). */
export function preMidnightShare(hours: number, pay: PaySettings): number {
  const sp = shiftSplit(pay);
  if (!sp.overnight || hours <= 0) return 1;
  return Math.min(hours, sp.pre) / hours;
}

export function computeGross(period: Period, pay: PaySettings, rateList: PayRate[], overrides: Map<ISODate, WorkDay> | Record<string, WorkDay>): GrossResult {
  const rates = allRates(pay, rateList);
  const get = (d: ISODate) => (overrides instanceof Map ? overrides.get(d) : overrides[d]);
  const sp = shiftSplit(pay);
  const normalShift = sp.overnight ? sp.pre + sp.post : pay.hoursPerDay;
  const normalPre = sp.overnight ? sp.pre / normalShift : 1;
  // include the shift that starts the night before the period: its morning hours count here
  const allShifts = rangeDays(addDays(period.start, -1), period.end).map((d) => resolveDay(d, { ...pay, hoursPerDay: normalShift }, rates, get(d)));
  const days = allShifts.slice(1);
  const inPeriod = (d: ISODate) => d >= period.start && d <= period.end;

  // hours and pay per calendar day
  const cal = new Map<ISODate, { hours: number; straight: number; leave: number; defaultHours: number; defaultPay: number }>();
  const add = (d: ISODate, k: 'hours' | 'straight' | 'leave' | 'defaultHours' | 'defaultPay', v: number) => {
    const c = cal.get(d) ?? { hours: 0, straight: 0, leave: 0, defaultHours: 0, defaultPay: 0 };
    c[k] += v;
    cal.set(d, c);
  };
  const actualPay = (x: DayPay) => x.straightPay + x.leavePay + x.holidayPremium;
  // a shift's pay at the rates before and after midnight (the same, unless a raise starts then)
  const P = (x: ResolvedDay): DayPay => x.raise?.pre ?? x;
  const Q = (x: ResolvedDay): DayPay => x.raise?.post ?? x;
  const fracOf = (x: ResolvedDay) => x.preShare ?? preMidnightShare(x.workedHours || x.paidLeaveHours, pay);
  const basePre = (x: ResolvedDay) => (x.edited && x.preShare != null ? x.preShare : normalPre);
  // paid holidays: Pebbles adds the premium itself, so a manual "worked a holiday" doesn't double it
  const hol = (d: ISODate) => (pay.holidays?.ids?.length ? holidayOn(d, pay.holidays) : null);
  const holidayMult = Math.max(0, pay.holidayMultiplier - 1);
  // a shift's own times, else the usual shift's (day shifts without times: null)
  const timesOf = (x: ResolvedDay) => x.times ?? (pay.shiftStart && pay.shiftEnd ? { start: pay.shiftStart, end: pay.shiftEnd } : null);
  const inHolidayHours = (x: ResolvedDay) => {
    const t = timesOf(x);
    if (!t) return hol(x.date) ? { pre: x.workedHours, post: 0, names: [hol(x.date)!.name] } : { pre: 0, post: 0, names: [] as string[] };
    return holidayHoursInShift(x.date, t.start, t.end, x.workedHours, pay);
  };
  for (const x of allShifts) {
    const touches =
      pay.holidays?.rule === 'hours'
        ? (() => {
            const r = inHolidayHours(x);
            return r.pre + r.post > 0;
          })()
        : pay.holidays?.rule === 'shiftStart'
          ? hol(x.date)
          : hol(x.date) || (fracOf(x) < 1 ? hol(addDays(x.date, 1)) : null);
    if (touches) for (const y of [x, P(x), Q(x)]) y.holidayPremium = 0;
  }
  for (const x of allShifts) {
    const next = addDays(x.date, 1);
    const f = fracOf(x);
    add(x.date, 'hours', x.workedHours * f);
    add(next, 'hours', x.workedHours * (1 - f));
    add(x.date, 'straight', P(x).straightPay * f);
    add(next, 'straight', Q(x).straightPay * (1 - f));
    add(x.date, 'leave', x.paidLeaveHours * f);
    add(next, 'leave', x.paidLeaveHours * (1 - f));
    if (x.scheduled) {
      // a shift with its own times counts its scheduled hours where it was actually worked
      const bp = basePre(x);
      add(x.date, 'defaultHours', normalShift * bp);
      add(next, 'defaultHours', normalShift * (1 - bp));
      add(x.date, 'defaultPay', P(x).defaultPay * bp);
      add(next, 'defaultPay', Q(x).defaultPay * (1 - bp));
    }
  }
  const periodDates = rangeDays(period.start, period.end);
  const sum = (k: 'hours' | 'straight' | 'leave' | 'defaultHours' | 'defaultPay', dates = periodDates) => dates.reduce((s, d) => s + (cal.get(d)?.[k] ?? 0), 0);
  const scheduledHours = round2(sum('defaultHours'));
  const basePay = round2(sum('defaultPay'));
  const baseLines: GrossResult['baseLines'] = [];
  for (const d of periodDates) {
    const c = cal.get(d);
    if (!c?.defaultHours) continue;
    const rate = baseRateOn(pay, d);
    const line = baseLines.find((l) => l.rate === rate);
    if (line) {
      line.hours += c.defaultHours;
      line.pay += c.defaultPay;
    } else baseLines.push({ rate, hours: c.defaultHours, pay: c.defaultPay });
  }
  for (const l of baseLines) {
    l.hours = round2(l.hours);
    l.pay = round2(l.pay);
  }
  for (const d of days) {
    d.countedHours = round2(cal.get(d.date)?.hours ?? 0);
    d.holiday = hol(d.date);
  }

  const unit = sp.overnight ? 'Shift' : 'Day';
  const adjustments: Adjustment[] = [];
  for (const d of allShifts) {
    if (!d.edited) continue;
    const next = addDays(d.date, 1);
    const fa = fracOf(d);
    const diffIn = round2(
      actualPay(P(d)) * fa * (inPeriod(d.date) ? 1 : 0) +
        actualPay(Q(d)) * (1 - fa) * (inPeriod(next) ? 1 : 0) -
        (P(d).defaultPay * basePre(d) * (inPeriod(d.date) ? 1 : 0) + Q(d).defaultPay * (1 - basePre(d)) * (inPeriod(next) ? 1 : 0)),
    );
    if (!inPeriod(d.date) && !inPeriod(next)) continue;
    const here = (f: number) => f * (inPeriod(d.date) ? 1 : 0) + (1 - f) * (inPeriod(next) ? 1 : 0);
    const hrs = d.workedHours || d.paidLeaveHours;
    const hoursHere = round2(hrs * here(fa));
    if (hrs > 0 && hoursHere <= 0.005 && Math.abs(diffIn) < 0.005) continue; // paid on the other check
    const other = inPeriod(d.date) ? 'next' : 'previous';
    const partial = hoursHere > 0.005 && hoursHere < hrs - 0.005;
    const when = d.times ? `${fmtDay(d.date)} ${fmtTime(d.times.start)}–${fmtTime(d.times.end)}` : sp.overnight ? `${fmtDay(d.date)} night` : fmtDay(d.date);
    const part = partial ? ` (${hoursHere} h on this check, the rest on the ${other} one)` : '';
    if (d.status === 'missed' || (d.status === 'off' && d.scheduled)) {
      const hrsHere = round2(normalShift * ((inPeriod(d.date) ? normalPre : 0) + (inPeriod(next) ? 1 - normalPre : 0)));
      const split = sp.overnight && (!inPeriod(d.date) || !inPeriod(next));
      const detail = split ? `${when} · ${hrsHere} h unpaid on this check (the rest is on the ${inPeriod(d.date) ? 'next' : 'previous'} one)` : `${when} · ${normalShift} h unpaid`;
      adjustments.push({ date: d.date, label: `Missed ${unit}`, detail, amount: diffIn, kind: 'missed' });
    } else if (d.status === 'pto' || d.status === 'sick' || d.status === 'holiday') {
      const name = d.status === 'pto' ? 'Paid Time Off' : d.status === 'sick' ? 'Sick Leave' : 'Paid Holiday';
      adjustments.push({ date: d.date, label: name, detail: `${when} · ${d.paidLeaveHours} h at base${part}`, amount: diffIn, kind: 'leave' });
    } else if (d.status === 'worked') {
      const rateDesc = d.segments.map((s) => `${s.hours} h ${s.rateName === 'Custom' ? `@ $${s.rate.toFixed(2)}` : s.rateName}`).join(' + ');
      let label = 'Different Pay';
      let kind: Adjustment['kind'] = 'rate';
      if (!d.scheduled) {
        label = `Extra ${unit}`;
        kind = 'extra';
      } else if (d.workedHours > normalShift) {
        label = d.segments.some((s) => s.rate !== baseRateOn(pay, d.date)) ? `Longer ${unit}, Different Pay` : 'Extra Hours';
        kind = 'extra';
      } else if (d.workedHours < normalShift) {
        label = `Shorter ${unit}`;
        kind = 'short';
      }
      if (d.holidayPremium > 0) {
        label = 'Worked Holiday';
        kind = 'holiday';
      }
      if (Math.abs(diffIn) >= 0.005 || label !== 'Different Pay') adjustments.push({ date: d.date, label, detail: `${when} · ${rateDesc}${part}`, amount: diffIn, kind });
    }
  }

  // Holiday pay: worked hours on a paid holiday earn the holiday multiplier
  if (holidayMult > 0 && pay.holidays?.ids?.length) {
    if (pay.holidays.rule === 'hours') {
      for (const x of allShifts) {
        if (x.workedHours <= 0) continue;
        const r = inHolidayHours(x);
        const hrs = round2((inPeriod(x.date) ? r.pre : 0) + (inPeriod(addDays(x.date, 1)) ? r.post : 0));
        if (hrs <= 0) continue;
        const earned = (inPeriod(x.date) ? r.pre * P(x).straightPay : 0) + (inPeriod(addDays(x.date, 1)) ? r.post * Q(x).straightPay : 0);
        const amount = round2((earned / x.workedHours) * holidayMult);
        const t = timesOf(x);
        const when = t ? `${fmtDay(x.date)} ${fmtTime(t.start)}–${fmtTime(t.end)}` : fmtDay(x.date);
        if (amount > 0)
          adjustments.push({ date: x.date, label: `Holiday Pay · ${r.names.join(' & ')}`, detail: `${when} · ${hrs} h in holiday hours × ${pay.holidayMultiplier}`, amount, kind: 'holiday' });
      }
    } else if (pay.holidays.rule === 'shiftStart') {
      for (const x of allShifts) {
        const h = hol(x.date);
        if (!h || x.workedHours <= 0) continue;
        const f = fracOf(x);
        const share = (inPeriod(x.date) ? f : 0) + (inPeriod(addDays(x.date, 1)) ? 1 - f : 0);
        const amount = round2(((inPeriod(x.date) ? f * P(x).straightPay : 0) + (inPeriod(addDays(x.date, 1)) ? (1 - f) * Q(x).straightPay : 0)) * holidayMult);
        if (amount > 0)
          adjustments.push({
            date: x.date,
            label: `Holiday Pay · ${h.name}`,
            detail: `${round2(x.workedHours * share)} h × ${pay.holidayMultiplier} for the shift starting ${fmtDay(x.date)}`,
            amount,
            kind: 'holiday',
          });
      }
    } else {
      for (const d of periodDates) {
        const h = hol(d);
        const c = cal.get(d);
        if (!h || !c || c.hours <= 0) continue;
        const amount = round2(c.straight * holidayMult);
        adjustments.push({ date: d, label: `Holiday Pay · ${h.name}`, detail: `${round2(c.hours)} h worked on ${fmtDay(d)} × ${pay.holidayMultiplier}`, amount, kind: 'holiday' });
      }
    }
  }

  // Overtime by workweek (weeks start on the period's first day), on hours as counted by day
  const weeks: WeekOvertime[] = [];
  for (let w = 0; w < 2; w++) {
    const wdates = periodDates.slice(w * 7, w * 7 + 7);
    const hours = sum('hours', wdates);
    const straight = sum('straight', wdates);
    // long shifts: hours past the daily limit, counted on the day the shift ends
    const daily = pay.overtime.dailyThreshold
      ? allShifts.reduce((s, x) => {
          const extra = Math.max(0, x.workedHours - (pay.overtime.dailyThreshold as number));
          const endDay = sp.overnight && fracOf(x) < 1 ? addDays(x.date, 1) : x.date;
          return s + (wdates.includes(endDay) ? extra : 0);
        }, 0)
      : 0;
    const weekly = Math.max(0, hours - daily - pay.overtime.weeklyThreshold);
    const otHours = round2(daily + weekly);
    const regularRate = hours > 0 ? straight / hours : baseRateOn(pay, wdates[6]);
    const rateForOt = pay.overtime.method === 'weighted' ? regularRate : baseRateOn(pay, wdates[6]);
    const premium = round2(otHours * rateForOt * (pay.overtime.multiplier - 1));
    weeks.push({ weekStart: wdates[0], hours: round2(hours), otHours, regularRate: round2(regularRate), premium });
    if (otHours > 0) {
      adjustments.push({
        date: null,
        label: `Overtime (${pay.overtime.multiplier}× pay)`,
        // the regular part of these hours is already in Base Pay, so this line is the extra on top
        detail: `Week of ${fmtDay(wdates[0])} · ${otHours} h paid at ${pay.overtime.multiplier}× ($${(rateForOt * pay.overtime.multiplier).toFixed(2)}/h). Their regular $${rateForOt.toFixed(2)}/h is already in Base Pay, so this adds the extra $${(rateForOt * (pay.overtime.multiplier - 1)).toFixed(2)}/h`,
        amount: premium,
        kind: 'overtime',
      });
    }
  }

  const workedHours = round2(sum('hours'));
  const leaveHours = round2(sum('leave'));
  const otHours = round2(weeks.reduce((s, w) => s + w.otHours, 0));
  const otPremium = round2(weeks.reduce((s, w) => s + w.premium, 0));
  const gross = round2(basePay + adjustments.reduce((s, a) => s + a.amount, 0));
  return { period, days, scheduledHours, basePay, baseLines, adjustments, weeks, workedHours, leaveHours, otHours, otPremium, gross };
}

export function newWorkDay(date: ISODate, status: DayStatus, pay: PaySettings): WorkDay {
  const h = shiftHours(pay);
  return {
    id: date,
    date,
    status,
    segments: status === 'worked' ? [{ hours: h, rateId: BASE_RATE_ID, rate: null }] : [],
    paidHours: status === 'missed' || status === 'worked' ? 0 : h,
    note: '',
  };
}
