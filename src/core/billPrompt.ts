// Bills whose amount changes every month (utilities): on a set day and time Pebbles asks for this
// month's amount. "Not posted" snoozes it 24 hours; saving the amount is done until next month.
import { addDays, diffDays, toISO } from './dates';
import { billDueDates, planFinished, setOnce } from './budget';
import { billPaid } from './coverage';
import { matchesBill } from './analytics';
import type { Bill, ISODate, Transaction } from './types';

export interface AmountReminder {
  day: number; // day of the month, e.g. 9
  time: string; // "10:00", local time
  doneMonth?: string | null; // "2026-11" once this month's amount is in
  snoozeUntil?: number | null; // ms timestamp
}

export const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** When this month's (or another month's) prompt is set for, in local time. */
export function promptAt(r: AmountReminder, year: number, month0: number): Date {
  const last = new Date(year, month0 + 1, 0).getDate();
  const [h, m] = (r.time || '10:00').split(':').map(Number);
  return new Date(year, month0, Math.min(Math.max(1, r.day), last), h || 0, m || 0, 0, 0);
}

/** Does this bill want its amount checked right now? */
export function promptDue(b: Bill, now: Date): boolean {
  const r = b.amountReminder;
  if (!r || !b.active || planFinished(b, toISO(now))) return false;
  if (r.doneMonth === ym(now)) return false;
  if (r.snoozeUntil && r.snoozeUntil > now.getTime()) return false;
  return now.getTime() >= promptAt(r, now.getFullYear(), now.getMonth()).getTime();
}

export function duePrompts(bills: Bill[], now: Date): Bill[] {
  return bills.filter((b) => promptDue(b, now));
}

/** The next time to notify (for a phone notification), or null. */
export function nextPromptTime(b: Bill, now: Date): Date | null {
  const r = b.amountReminder;
  if (!r || !b.active || planFinished(b, toISO(now))) return null;
  const thisMonth = promptAt(r, now.getFullYear(), now.getMonth());
  if (r.doneMonth !== ym(now)) {
    if (r.snoozeUntil && r.snoozeUntil > now.getTime()) return new Date(r.snoozeUntil);
    if (thisMonth.getTime() > now.getTime()) return thisMonth;
  }
  const nextMonth = promptAt(r, now.getFullYear(), now.getMonth() + 1);
  return planFinished(b, toISO(nextMonth)) ? null : nextMonth;
}

/** The bill as it posted, if the bank already shows it (last 15 days, so it's this bill and not last month's). */
export function postedAmount(b: Bill, txns: Transaction[], now: Date): { amount: number; date: string } | null {
  const since = toISO(new Date(now.getTime() - 15 * 86_400_000));
  const hit = txns.filter((t) => t.date >= since && !t.excluded && matchesBill(t, b)).sort((a, c) => c.date.localeCompare(a.date))[0];
  return hit ? { amount: Math.abs(hit.amount), date: hit.date } : null;
}

/** Which due date a newly entered amount is for: the one the bank's charge was for, or the next one not paid yet. */
export function amountDue(b: Bill, txns: Transaction[], bills: Bill[], today: ISODate, posted?: string | null): ISODate | null {
  if (posted) {
    const near = billDueDates(b, addDays(posted, -20), addDays(posted, 21));
    if (near.length) return near.reduce((x, d) => (Math.abs(diffDays(d, posted)) < Math.abs(diffDays(x, posted)) ? d : x));
  }
  const next = billDueDates(b, today, addDays(today, 400));
  return next.find((d) => !billPaid(b, d, txns, today, bills)) ?? null;
}

/** This month's amount: for one due date only, or (every = true) the usual amount from now on. */
export const saveAmount = (b: Bill, amount: number, now: Date, due: ISODate | null, every = false): Bill => ({
  ...(every || !due ? { ...(due ? setOnce(b, due, null) : b), amount } : setOnce(b, due, amount)),
  amountReminder: { ...b.amountReminder!, doneMonth: ym(now), snoozeUntil: null },
});

export const snooze = (b: Bill, now: Date, hours = 24): Bill => ({
  ...b,
  amountReminder: { ...b.amountReminder!, snoozeUntil: now.getTime() + hours * 3_600_000 },
});

/** Bills that look like utilities (their amount changes every month), by name. */
export const looksVariable = (b: Bill) => /utilit|electric|energy|water|sewer|xcel|natural gas|trash/i.test(b.name);
