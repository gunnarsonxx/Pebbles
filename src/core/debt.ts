// Paying off debt: cards, loans and collections. Each paycheck puts a set amount toward them (on top of any
// minimums already in Bills), one debt at a time, and this plays it forward to the day each one is gone.
import { billDueDates, planFinished, yourAmount } from './budget';
import { addDays } from './dates';
import { round2 } from './money';
import type { Account, Bill, Debt, DebtSettings, ISODate } from './types';

/** What's owed right now: the bank's balance when it's connected, else what you entered minus payments since. */
export function owedNow(d: Debt, accounts: Account[]): number {
  const a = d.accountId ? accounts.find((x) => x.id === d.accountId) : null;
  if (a?.balance != null) return Math.max(0, round2(a.balance));
  const start = d.settleFor != null && d.settleFor > 0 ? Math.min(d.settleFor, d.balance) : d.balance;
  return Math.max(0, round2(start - (d.payments ?? []).filter((p) => p.date >= d.balanceDate).reduce((s, p) => s + p.amount, 0)));
}

export interface DebtCheck {
  payday: ISODate;
  direct: number; // what the plan sets aside from this check (minimums already in Bills aren't in it)
  byDebt: { id: string; amount: number }[]; // where that goes
}

export interface DebtPlan {
  total: number;
  minimums: number; // per check, for debts whose minimum isn't a bill
  extra: number;
  order: string[]; // the order they're paid off in
  done: Map<string, ISODate | null>; // null: not within 30 years
  interest: number;
  freeDate: ISODate | null;
  checks: DebtCheck[];
}

/** Minimums paid through one of your bills come off a balance you typed in, on each due date since you typed it. */
export function withBillPayments(d: Debt, bills: Bill[], today: ISODate): Debt {
  const b = d.billId && !d.accountId ? bills.find((x) => x.id === d.billId) : null;
  if (!b) return d;
  const paid = billDueDates(b, addDays(d.balanceDate, 1), today)
    .filter((due) => due < today && b.notPaidFor !== due)
    .map((due) => ({ id: `${BILL_PAYMENT}${due}`, date: due, amount: yourAmount(b, due) }));
  return paid.length ? { ...d, payments: [...ownPayments(d), ...paid] } : d;
}
const BILL_PAYMENT = 'bill|';
/** The payments saved with the debt, without the ones worked out from its bill. */
export const ownPayments = (d: Debt) => (d.payments ?? []).filter((p) => !p.id.startsWith(BILL_PAYMENT));

/** A check that can't spare the whole amount: the extra (first in line) gives way, then the rest from the back. */
export function fitPayments(c: DebtCheck | undefined, order: string[], amount: number): DebtCheck['byDebt'] {
  if (!c) return [];
  let over = round2(c.direct - amount);
  const at = (id: string) => order.indexOf(id);
  const cut = [...c.byDebt].sort((a, b) => (at(a.id) === 0 ? -1 : at(b.id) === 0 ? 1 : at(b.id) - at(a.id)));
  const out = new Map(c.byDebt.map((x) => [x.id, x.amount]));
  for (const x of cut) {
    if (over <= 0.004) break;
    const less = Math.min(over, x.amount);
    out.set(x.id, round2(x.amount - less));
    over = round2(over - less);
  }
  return c.byDebt.map((x) => ({ id: x.id, amount: out.get(x.id)! })).filter((x) => x.amount > 0);
}

const perCheck = (monthly: number) => (monthly * 12) / 26;

export function debtPlan(debts: Debt[], accounts: Account[], opts: DebtSettings, firstPayday: ISODate, bills?: Bill[]): DebtPlan {
  // its bill pays the minimum, unless that bill was a temporary plan that has ended
  const byBill = (d: Debt) => !!d.billId && !bills?.some((b) => b.id === d.billId && planFinished(b, firstPayday));
  const live = debts.map((d) => ({ d, left: owedNow(d, accounts), linked: byBill(d), min: perCheck(d.minPayment || 0) })).filter((x) => x.left > 0.004);
  const total = round2(live.reduce((s, x) => s + x.left, 0));
  const order = [...live].sort((a, b) =>
    opts.order === 'rate' ? b.d.apr - a.d.apr || a.left - b.left || a.d.createdAt - b.d.createdAt : a.left - b.left || b.d.apr - a.d.apr || a.d.createdAt - b.d.createdAt,
  );
  const minimums = round2(live.filter((x) => !x.linked).reduce((s, x) => s + x.min, 0));
  const extra = Math.max(0, opts.extraPerCheck || 0);
  const pool = round2(minimums + extra);
  const done = new Map<string, ISODate | null>(live.map((x) => [x.d.id, null]));
  const checks: DebtCheck[] = [];
  let interest = 0;
  for (let k = 0; k < 26 * 30 && order.some((x) => x.left > 0.004); k++) {
    const payday = addDays(firstPayday, k * 14);
    let room = pool;
    const by = new Map<string, number>();
    const pay = (x: (typeof live)[number], amt: number, direct: boolean) => {
      const a = round2(Math.min(amt, x.left));
      if (a <= 0) return 0;
      x.left = round2(x.left - a);
      if (direct) by.set(x.d.id, round2((by.get(x.d.id) ?? 0) + a));
      if (x.left <= 0.004) done.set(x.d.id, payday);
      return a;
    };
    for (const x of order) {
      if (k > 0 && x.left > 0.004 && x.d.apr > 0) {
        const i = round2(x.left * (Math.pow(1 + x.d.apr / 100, 14 / 365) - 1));
        x.left = round2(x.left + i);
        interest = round2(interest + i);
      }
    }
    // every debt's minimum first, then everything left goes to the one at the front of the line
    for (const x of order) {
      if (x.linked) pay(x, x.min, false);
      else room = round2(room - pay(x, Math.min(x.min, room), true));
    }
    for (const x of order) if (room > 0.004) room = round2(room - pay(x, room, true));
    checks.push({ payday, direct: round2(pool - room), byDebt: [...by].map(([id, amount]) => ({ id, amount })) });
  }
  const dates = [...done.values()];
  return {
    total,
    minimums,
    extra,
    order: order.map((x) => x.d.id),
    done,
    interest,
    freeDate: !live.length || dates.some((x) => !x) ? null : (dates as ISODate[]).sort().at(-1)!,
    checks,
  };
}
