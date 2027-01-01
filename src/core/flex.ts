// Ways to get by without a top-up (or without pulling from savings or DailyPay): let a bill that can wait go out on
// payday instead of just before it, or move a bill's due date.
import { billDueDates, canWait, cashDates, daysLate, yourAmount } from './budget';
import { billPaid } from './coverage';
import { addDays, diffDays, parts } from './dates';
import type { Bill, ISODate, Transaction } from './types';

/** What the Bills account is missing with these bills, and the day it runs lowest. */
export interface Need {
  gap: number; // in all, including what's short before payday
  short: number; // due before the next payday and not covered by what's there
  worst: ISODate | null;
  perCheck: number;
  topUp: { perCheck: number; checks: number } | null;
}

export interface WayOut {
  kind: 'wait' | 'move';
  bill: Bill; // the bill with the change made
  name: string;
  amount: number;
  waits: { due: ISODate; to: ISODate }[]; // these payments go out on payday instead
  day: { from: number; to: number } | null; // a new due date, every month
  after: Need;
  clears: boolean; // nothing extra needed any more
}

const DONE = 0.5;
const MOST_WAITS = 14;

/** A bill with a later due day, keeping what's already settled: this month's payment isn't asked for twice. */
export function withDueDay(b: Bill, day: number, txns: Transaction[], bills: Bill[], today: ISODate): Bill {
  const at = (d: ISODate) => `${d.slice(0, 8)}${String(day).padStart(2, '0')}`;
  const month = `${today.slice(0, 8)}01`;
  const old = billDueDates(b, month, addDays(month, 31)).find((d) => d.slice(0, 7) === today.slice(0, 7));
  const settled = old && (old < today || billPaid(b, old, txns, today, bills)) && b.notPaidFor !== old ? at(old) : null;
  const through = [b.paidThrough ? at(b.paidThrough) : null, settled].filter((d): d is ISODate => !!d).sort();
  return {
    ...b,
    dueDay: day,
    sendMoves: undefined,
    paidThrough: through[through.length - 1] ?? null,
    notPaidFor: b.notPaidFor ? at(b.notPaidFor) : b.notPaidFor,
    oneOff: b.oneOff ? { ...b.oneOff, due: at(b.oneOff.due) } : b.oneOff,
    pastOff: b.pastOff?.map((x) => ({ ...x, due: at(x.due) })),
  };
}

export function waysOut(opts: { bills: Bill[]; need: (bills: Bill[]) => Need | null; paydays: ISODate[]; txns: Transaction[]; today: ISODate }): WayOut[] {
  const { bills, need, paydays, txns, today } = opts;
  const now = need(bills);
  if (!now || now.gap < DONE) return [];
  const swap = (b: Bill) => bills.map((x) => (x.id === b.id ? b : x));
  const out: WayOut[] = [];
  const active = bills.filter((b) => b.active);

  // bills that can wait: only the payments that really need it, each just until the next payday
  for (const b of active.filter((x) => canWait(x) > 0)) {
    let cur = b;
    let n = now;
    const moved: { due: ISODate; days: number }[] = [];
    // `by`: the day the money is missing. Payments up to then that can reach the payday after it are let go a bit later
    const wait = (by: ISODate, better: (a: Need, was: Need) => boolean) => {
      const payday = paydays.find((p) => p > by);
      const due = cashDates(cur, addDays(by, -canWait(b)), addDays(by, 1))
        .reverse()
        .find((x) => x.date >= today && !moved.some((m) => m.due === x.due) && !billPaid(b, x.due, txns, today, bills) && payday && diffDays(payday, x.due) <= canWait(b))?.due;
      if (!payday || !due) return false;
      const next = { due, days: diffDays(payday, due) };
      const tryBill = { ...b, sendMoves: [...(b.sendMoves ?? []).filter((m) => m.due !== due && !moved.some((x) => x.due === m.due)), ...moved, next] };
      const after = need(swap(tryBill));
      if (!after || !better(after, n)) return false;
      moved.push(next);
      cur = tryBill;
      n = after;
      return true;
    };
    // what's short before the next payday first, then the months further out that need a top-up
    while (n.short >= DONE && moved.length < MOST_WAITS && wait(addDays(paydays[0], -1), (a, was) => a.short < was.short - 0.005));
    while (n.gap >= DONE && n.worst && moved.length < MOST_WAITS && wait(n.worst, (a, was) => a.gap < was.gap - 0.005));
    if (!moved.length) continue;
    moved.sort((x, y) => x.due.localeCompare(y.due));
    cur = { ...cur, sendMoves: [...(cur.sendMoves ?? [])].sort((x, y) => x.due.localeCompare(y.due)) };
    out.push({
      kind: 'wait',
      bill: cur,
      name: b.name,
      amount: yourAmount(b),
      waits: moved.map((m) => ({ due: m.due, to: addDays(m.due, daysLate(cur, m.due)) })),
      day: null,
      after: n,
      clears: n.gap < DONE,
    });
  }

  // otherwise, a bill whose company could move its due date: the smallest move that settles it
  const movable = active
    .filter((b) => b.frequency === 'monthly' && !b.installments && !b.toRoommate && canWait(b) === 0 && yourAmount(b) >= now.gap / 2)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 4);
  for (const b of movable) {
    for (const k of [2, 4, 7, 10, 14]) {
      if (b.dueDay + k > 28) break;
      const moved = withDueDay(b, b.dueDay + k, txns, bills, today);
      const after = need(swap(moved));
      if (!after || after.gap >= DONE) continue;
      out.push({
        kind: 'move',
        bill: moved,
        name: b.name,
        amount: yourAmount(b),
        waits: [],
        day: { from: b.dueDay, to: parts(addDays(`2027-01-${String(b.dueDay).padStart(2, '0')}`, k)).d },
        after,
        clears: true,
      });
      break;
    }
  }
  return out.sort((a, b) => Number(b.clears) - Number(a.clears) || (a.kind === b.kind ? a.after.gap - b.after.gap : a.kind === 'wait' ? -1 : 1)).slice(0, 4);
}
