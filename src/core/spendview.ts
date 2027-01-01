// Your transactions as Money In and Money Out should count them. Banks date a check a day or two early, call a
// paycheck or rent a "transfer", and list a move between your own accounts as money coming in. The saved
// transactions aren't changed; this is only how they're added up.
import { PAY_APPS, paysKnownBill } from './analytics';
import { categorize, categoryOf } from './categories';
import { addDays, diffDays, monthKey } from './dates';
import { findPaycheckDeposit, NOT_PAY, payerKey } from './moves';
import { periodByIndex, periodContaining } from './pay';
import type { Account, Bill, ISODate, PaycheckRecord, PaySettings, Transaction } from './types';

/** `bankDate`: the bank's own date, when it counts in another month (a Jan 1 check that landed Dec 31) */
export type SpendTxn = Transaction & { bankDate?: ISODate };

/** What a move between two accounts can be listed as. Anything else (a store, a bill) is never taken for one. */
const MOVE = new Set(['transfer', 'savings', 'cc_payment', 'income_other', 'p2p', 'uncategorized']);
/** "TRANSFER" has the letters NSF in it: older versions read some transfers as a bank fee. */
const REAL_FEE = /OVERDRAFT|\bNSF\b|INSUFFICIENT|SERVICE CHARGE|RETURNED ITEM|\bFEE\b/i;

export function spendTxns(opts: { txns: Transaction[]; accounts: Account[]; bills: Bill[]; pay: PaySettings; paychecks: Iterable<PaycheckRecord> }): SpendTxn[] {
  const { accounts, bills, pay } = opts;
  if (!opts.txns.length) return [];
  const txns = opts.txns.map((t) => {
    if (t.category !== 'fees' || !/TRANSFER/i.test(t.description) || REAL_FEE.test(t.description)) return t;
    const c = categorize(t.description, t.amount);
    return { ...t, category: c === 'uncategorized' || c === 'income_other' ? 'transfer' : c };
  });
  const change = new Map<string, Partial<SpendTxn>>();
  const countIn = (t: Transaction, day: ISODate) => (monthKey(day) === monthKey(t.date) ? {} : { date: day, bankDate: t.date });

  // paychecks count in the month of their payday, whatever the bank called them
  const records = new Map([...opts.paychecks].map((r) => [r.payday, r]));
  const payers = new Set(
    txns
      .filter((t) => t.amount > 0 && t.category === 'paycheck')
      .map((t) => payerKey(t.description))
      .filter((k) => k.length > 3),
  );
  const cameFromMe = (t: Transaction) => txns.some((o) => o.accountId !== t.accountId && Math.abs(o.amount + t.amount) < 0.005 && Math.abs(diffDays(o.date, t.date)) <= 4);
  const isPay = (t: Transaction) => t.amount > 0 && !t.excluded && (t.category === 'paycheck' || (payers.has(payerKey(t.description)) && !NOT_PAY.test(t.description) && !cameFromMe(t)));
  const dates = txns.map((t) => t.date).sort();
  for (let k = periodContaining(pay, dates[0]).index - 2; ; k++) {
    const { payday } = periodByIndex(pay, k);
    if (payday > addDays(dates[dates.length - 1], 4)) break;
    const net = records.get(payday)?.actualNet;
    const exact = net ? findPaycheckDeposit(txns, payday, net) : null;
    for (const t of txns) {
      const days = diffDays(t.date, payday);
      if (days < -4 || days > 3 || change.has(t.id) || t.excluded) continue;
      if (t.id === exact?.id || isPay(t)) change.set(t.id, { category: 'paycheck', ...countIn(t, payday) });
    }
  }

  for (const t of txns) if (t.category !== 'paycheck' && !change.has(t.id) && isPay(t)) change.set(t.id, { category: 'paycheck' });

  // rent sent to a roommate is rent, in the month it was due
  for (const b of bills.filter((x) => x.active && x.toRoommate)) {
    for (const t of txns) {
      if (t.amount >= 0 || t.excluded || change.has(t.id) || !['p2p', 'transfer'].includes(t.category) || !PAY_APPS.test(t.description) || !paysKnownBill(t, b)) continue;
      const next = `${monthKey(addDays(t.date, 7))}-${String(b.dueDay).padStart(2, '0')}`;
      change.set(t.id, { category: 'housing', ...(b.dueDay <= 5 && next > t.date && diffDays(next, t.date) <= 5 ? countIn(t, next) : {}) });
    }
  }

  // the same amount out of one account of yours and into another is a move, not money in or out
  const mine = new Map(accounts.map((a) => [a.id, a]));
  const can = (t: Transaction) => mine.has(t.accountId) && !t.excluded && !change.has(t.id) && MOVE.has(t.category);
  const outs = txns.filter((t) => t.amount < 0 && can(t));
  for (const t of txns) {
    if (t.amount <= 0 || !can(t)) continue;
    const from = outs
      .filter((o) => !change.has(o.id) && o.accountId !== t.accountId && Math.abs(o.amount + t.amount) < 0.005 && Math.abs(diffDays(o.date, t.date)) <= 4)
      .sort((a, b) => Math.abs(diffDays(a.date, t.date)) - Math.abs(diffDays(b.date, t.date)))[0];
    const toSavings = mine.get(t.accountId)!.type === 'savings';
    if (from) {
      const fromSavings = mine.get(from.accountId)!.type === 'savings';
      change.set(from.id, { category: toSavings && !fromSavings ? 'savings' : 'transfer' });
      change.set(t.id, { category: fromSavings && !toSavings ? 'savings' : 'transfer' });
    } else if (toSavings && !/INTEREST|DIVIDEND|BONUS/i.test(t.description)) change.set(t.id, { category: 'transfer' });
  }
  return txns.map((t) => (change.has(t.id) ? { ...t, ...change.get(t.id) } : t)).sort((a, b) => b.date.localeCompare(a.date));
}

/** The lines behind one month's Money In or Money Out, and the ones left out of both. */
export function monthLines(txns: SpendTxn[], month: string): { in: SpendTxn[]; out: SpendTxn[]; skipped: SpendTxn[] } {
  const r = { in: [] as SpendTxn[], out: [] as SpendTxn[], skipped: [] as SpendTxn[] };
  for (const t of txns) {
    if (monthKey(t.date) !== month) continue;
    const g = categoryOf(t.category).group;
    if (t.excluded || g === 'transfer' || g === 'savings') r.skipped.push(t);
    else if (g === 'income' && t.amount > 0) r.in.push(t);
    else r.out.push(t);
  }
  return r;
}
