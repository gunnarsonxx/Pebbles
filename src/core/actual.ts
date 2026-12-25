// What really happened with a paycheck, read from your bank: what moved to the Bills account and to savings,
// and so what was left for you. Used to fill in (or correct) a past paycheck's plan.
import { addDays } from './dates';
import { round2 } from './money';
import type { ISODate, Transaction } from './types';

export interface ActualSplit {
  net: number | null; // the paycheck deposit, if found
  bills: number; // moved into the Bills account
  savings: number; // moved into savings (net of anything taken back out)
  you: number | null; // what stayed for groceries, gas, basics and fun
  found: { bills: Transaction[]; savings: Transaction[] };
}

const PAYCHECKISH = /PAYROLL|DIR(ECT)?\s*DEP|PAYCHECK|SALARY|\bPPD\b/i;

/**
 * From the day before payday until the day before the next one: money arriving in the Bills account and in your
 * savings account (other than interest and the paycheck itself) is what you moved there from this check.
 */
export function actualSplit(opts: { txns: Transaction[]; payday: ISODate; nextPayday: ISODate; billsAccountId: string | null; savingsAccountId: string | null; net: number | null }): ActualSplit {
  const from = addDays(opts.payday, -1);
  const to = addDays(opts.nextPayday, -1);
  const inWindow = (t: Transaction) => t.date >= from && t.date <= to;
  const bills = opts.billsAccountId
    ? opts.txns.filter((t) => t.accountId === opts.billsAccountId && t.amount > 0 && inWindow(t) && !PAYCHECKISH.test(t.description) && !/INTEREST/i.test(t.description))
    : [];
  const sav = opts.savingsAccountId ? opts.txns.filter((t) => t.accountId === opts.savingsAccountId && inWindow(t) && !/INTEREST/i.test(t.description)) : [];
  const billsTotal = round2(bills.reduce((s, t) => s + t.amount, 0));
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
    found: { bills, savings: sav.filter((t) => t.amount > 0) },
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
