// What really happened with a paycheck, read from your bank: what moved to the Bills account and to savings,
// and so what was left for you. Used to fill in (or correct) a past paycheck's plan.
import { addDays, diffDays } from './dates';
import { round2 } from './money';
import { findPaycheckDeposit } from './moves';
import type { ISODate, Transaction } from './types';

export interface ActualSplit {
  net: number | null; // the paycheck deposit, if found
  bills: number; // moved into the Bills account
  savings: number; // moved into savings (net of anything taken back out)
  you: number | null; // what stayed for groceries, gas, basics and fun
  found: { bills: Transaction[]; savings: Transaction[] };
}

const PAYCHECKISH = /PAYROLL|DIR(ECT)?\s*DEP|PAYCHECK|SALARY|\bPPD\b/i;

const isPay = (t: Transaction) => t.category === 'paycheck' || PAYCHECKISH.test(t.description);
/** Money going to another place of yours, not a bill (the other side may not have posted, or isn't connected). */
const OWN = new Set(['transfer', 'savings', 'cc_payment']);

/**
 * Your own money moving through an account over some days: what came in (not pay or interest), and what went out to
 * your other accounts. Bills going out aren't counted, so moving money back and forth cancels out.
 */
export function ownMoves(opts: { txns: Transaction[]; accountId: string; from: ISODate; to: ISODate; pay?: Transaction | null }): { in: number; out: number; found: Transaction[] } {
  const { txns, accountId, from, to } = opts;
  const mine = txns.filter((t) => t.accountId === accountId && t.date >= from && t.date <= to);
  const found = mine.filter((t) => t.amount > 0 && !/INTEREST/i.test(t.description) && !isPay(t) && t.id !== opts.pay?.id);
  const used = new Set<string>();
  let out = 0;
  for (const o of mine.filter((t) => t.amount < 0)) {
    const match = txns.find((t) => t.accountId && t.accountId !== accountId && !used.has(t.id) && t.amount > 0 && Math.abs(t.amount + o.amount) < 0.005 && Math.abs(diffDays(t.date, o.date)) <= 3);
    if (match) used.add(match.id);
    if (match || OWN.has(o.category)) out -= o.amount;
  }
  return { in: round2(found.reduce((s, t) => s + t.amount, 0)), out: round2(out), found };
}

/** A check's own deposit, when it lands straight in the Bills account (the rest is then moved out of it). */
export function payInto(txns: Transaction[], payday: ISODate, net: number | null, billsAccountId: string | null): Transaction | null {
  const dep = net != null && billsAccountId ? findPaycheckDeposit(txns, payday, net) : null;
  return dep?.accountId === billsAccountId ? dep : null;
}

/**
 * From the day before payday until the day before the next one: money arriving in the Bills account and in your
 * savings account (other than interest and the paycheck itself) is what you moved there from this check. When the
 * check lands in the Bills account itself, what it put toward bills is the part you left there.
 */
export function actualSplit(opts: { txns: Transaction[]; payday: ISODate; nextPayday: ISODate; billsAccountId: string | null; savingsAccountId: string | null; net: number | null }): ActualSplit {
  const dep = payInto(opts.txns, opts.payday, opts.net, opts.billsAccountId);
  const nextDep = dep ? payInto(opts.txns, opts.nextPayday, opts.net, opts.billsAccountId) : null;
  const from = dep && dep.date < addDays(opts.payday, -1) ? dep.date : addDays(opts.payday, -1);
  const last = addDays(opts.nextPayday, -1);
  const to = nextDep && addDays(nextDep.date, -1) < last ? addDays(nextDep.date, -1) : last;
  const inWindow = (t: Transaction) => t.date >= from && t.date <= to;
  const own = opts.billsAccountId ? ownMoves({ txns: opts.txns, accountId: opts.billsAccountId, from: dep?.date ?? from, to, pay: dep }) : { in: 0, out: 0, found: [] };
  // (nothing seen going out yet: the bank can't tell what stayed for bills)
  const stayed = dep && own.out > 0 ? dep.amount : 0;
  const bills = { total: round2(Math.max(0, stayed + own.in - own.out)), found: own.found };
  const sav = opts.savingsAccountId ? opts.txns.filter((t) => t.accountId === opts.savingsAccountId && inWindow(t) && !/INTEREST/i.test(t.description)) : [];
  const billsTotal = bills.total;
  const savingsTotal = round2(
    Math.max(
      0,
      sav.reduce((s, t) => s + t.amount, 0),
    ),
  );
  return {
    net: opts.net,
    bills: billsTotal,
    savings: savingsTotal,
    you: opts.net != null ? round2(opts.net - billsTotal - savingsTotal) : null,
    found: { bills: bills.found, savings: sav.filter((t) => t.amount > 0) },
  };
}

/**
 * A past check as it really went: the actual take-home, bills and savings, the rest yours (groceries, gas and basics
 * first, the rest to enjoy), and the savings shared across goals the way the plan shared them.
 */
export function actualView(plan: { essentials: number; savings: number; debt?: number; allocations: { goalId: string; amount: number }[] }, a: { net: number; bills: number; savings: number }) {
  const you = Math.max(0, round2(a.net - a.bills - a.savings));
  const essentials = Math.min(plan.essentials, you);
  const debt = Math.min(plan.debt ?? 0, round2(you - essentials));
  let allocations: { goalId: string; amount: number }[] = [];
  if (a.savings > 0 && plan.savings > 0 && plan.allocations.length) {
    allocations = plan.allocations.map((x) => ({ goalId: x.goalId, amount: Math.floor((x.amount / plan.savings) * a.savings * 100 + 1e-6) / 100 }));
    // the cents lost to rounding go to the biggest share, so it adds up exactly
    const short = round2(a.savings - allocations.reduce((t, x) => t + x.amount, 0));
    const big = allocations.reduce((m, x, i) => (x.amount > allocations[m].amount ? i : m), 0);
    allocations[big] = { ...allocations[big], amount: round2(allocations[big].amount + short) };
    allocations = allocations.filter((x) => x.amount > 0);
  }
  return { net: a.net, bills: a.bills, savings: a.savings, essentials: round2(essentials), debt, enjoy: round2(you - essentials - debt), allocations };
}
