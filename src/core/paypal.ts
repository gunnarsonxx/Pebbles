// PayPal and your bank both report a PayPal purchase: PayPal with the store's name, your bank as
// "PAYPAL *STORE" or "PAYPAL INST XFER". Count it once, on the PayPal side, where the details are.
import { diffDays } from './dates';
import type { Account, ISODate, Transaction } from './types';

export const isPaypalAccount = (a: Account) => /paypal/i.test(`${a.name} ${a.institution ?? ''}`);
const BANK_PAYPAL = /PAYPAL|PP\*|PYPL/i;
// money moving into PayPal from your bank shows up in PayPal as a deposit: not income
const FUNDING = /bank|transfer|funding|add(ed)? money|deposit|from (checking|savings|usaa)|top.?up/i;

export interface PaypalUpdate {
  id: string;
  patch: Partial<Transaction>;
}

export function dedupePaypal(txns: Transaction[], accounts: Account[]): PaypalUpdate[] {
  const ppIds = new Set(accounts.filter(isPaypalAccount).map((a) => a.id));
  if (!ppIds.size) return [];
  const out: PaypalUpdate[] = [];
  const pp = txns.filter((t) => ppIds.has(t.accountId));
  const used = new Set(txns.filter((t) => t.dupOf).map((t) => t.dupOf as string));

  // bank lines that paid for a PayPal purchase
  const bank = txns.filter((t) => !ppIds.has(t.accountId) && t.amount < 0 && !t.dupOf && BANK_PAYPAL.test(t.description)).sort((a, b) => a.date.localeCompare(b.date));
  for (const b of bank) {
    const match = pp
      .filter((p) => p.amount < 0 && !used.has(p.id) && Math.abs(p.amount - b.amount) <= 0.01)
      .map((p) => ({ p, gap: diffDays(b.date, p.date) }))
      .filter((x) => x.gap >= -2 && x.gap <= 10)
      .sort((x, y) => Math.abs(x.gap) - Math.abs(y.gap))[0];
    if (!match) continue;
    used.add(match.p.id);
    out.push({ id: b.id, patch: { dupOf: match.p.id, excluded: true, note: b.note || `Paid through PayPal: counted as ${match.p.merchant || 'the PayPal purchase'}` } });
  }

  // PayPal's "money in from your bank" lines are transfers, not income
  for (const p of pp) {
    if (p.amount > 0 && !p.excluded && FUNDING.test(`${p.description} ${p.merchant}`)) out.push({ id: p.id, patch: { excluded: true, note: p.note || 'Money moved into PayPal from your bank' } });
  }
  return out;
}

// ---------- refunds and Pay in 4 ----------

const who = (t: Transaction) =>
  (t.merchant || t.description)
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\b(INC|LLC|CO|CORP|LTD|PAYMENT|TO|FROM|REFUND)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const REFUNDISH = /refund|reversal|reversed|returned|return of|cancel/i;
const PAY_LATER = /pay in 4|pay in four|pay later|pay monthly|installment|afterpay|klarna|affirm|sezzle|zip pay/i;
const text = (t: Transaction) => `${t.description} ${t.merchant ?? ''} ${t.category ?? ''}`;
const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Purchases that came back: a refund for the same amount, in the same account, within two months after, from the
 * same store or marked as a refund. Purchase id → refund id.
 */
export function refundPairs(txns: Transaction[]): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  const refunds = txns.filter((t) => t.amount > 0 && !t.dupOf).sort((a, b) => a.date.localeCompare(b.date));
  for (const r of refunds) {
    const looksRefund = REFUNDISH.test(text(r)) || r.category === 'refunds';
    const p = txns
      .filter(
        (t) =>
          t.amount < 0 &&
          !t.dupOf &&
          !used.has(t.id) &&
          t.accountId === r.accountId &&
          Math.abs(t.amount + r.amount) <= 0.01 &&
          diffDays(r.date, t.date) >= 0 &&
          diffDays(r.date, t.date) <= 60 &&
          (looksRefund || (who(t) && who(t) === who(r))),
      )
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    if (!p) continue;
    used.add(p.id);
    out.set(p.id, r.id);
  }
  return out;
}

export interface PayLater {
  purchaseId: string;
  merchant: string;
  date: ISODate;
  total: number; // the whole purchase (positive)
  installment: number; // each payment (positive)
  installmentIds: string[]; // the payments seen so far
  firstPayment: ISODate; // the first payment's date (at checkout, as a rule)
}

/**
 * PayPal Pay in 4 (and other pay-later plans): the purchase shows for its full price, but only a quarter comes out
 * now and the rest every two weeks. Found by its label, or by a payment of a quarter of it within a couple of days.
 */
export function payLaterPurchases(txns: Transaction[], accounts: Account[]): PayLater[] {
  const ppIds = new Set(accounts.filter(isPaypalAccount).map((a) => a.id));
  const neg = txns.filter((t) => ppIds.has(t.accountId) && t.amount < 0 && !t.dupOf && !FUNDING.test(`${t.description} ${t.merchant}`));
  const quarterOf = (p: Transaction, q: Transaction) => q.id !== p.id && Math.abs(Math.abs(q.amount) - Math.abs(p.amount) / 4) <= 0.02;
  // payments first: a "Pay in 4" line that's a quarter of another purchase is a payment, never a purchase itself
  const isPayment = new Set<string>();
  for (const q of neg) if (neg.some((p) => quarterOf(p, q) && diffDays(q.date, p.date) >= -1 && diffDays(q.date, p.date) <= 45 && (PAY_LATER.test(text(q)) || who(q) === who(p)))) isPayment.add(q.id);
  const out: PayLater[] = [];
  for (const p of neg) {
    if (isPayment.has(p.id) || Math.abs(p.amount) < 20) continue;
    const pays = neg.filter((q) => isPayment.has(q.id) && quarterOf(p, q) && diffDays(q.date, p.date) >= -1 && diffDays(q.date, p.date) <= 45).sort((a, b) => a.date.localeCompare(b.date));
    // the purchase itself carries the label, or a quarter of it went out at checkout (within two days)
    // labelled Pay in 4 with a store's name on it (a line called just "Pay in 4" is a payment for an older purchase)
    const store = who(p)
      .replace(/PAY IN 4|PAY IN FOUR|PAY LATER|PAY MONTHLY|INSTALLMENTS?|PAYPAL/g, ' ')
      .trim();
    const labelled = PAY_LATER.test(text(p)) && store.length > 2;
    const atCheckout = pays.some((q) => Math.abs(diffDays(q.date, p.date)) <= 2);
    if (!labelled && !atCheckout) continue;
    out.push({
      purchaseId: p.id,
      merchant: p.merchant || p.description,
      date: p.date,
      total: r2(Math.abs(p.amount)),
      installment: pays[0] ? r2(Math.abs(pays[0].amount)) : r2(Math.ceil((Math.abs(p.amount) / 4) * 100) / 100),
      installmentIds: pays.map((q) => q.id),
      firstPayment: pays[0]?.date ?? p.date,
    });
  }
  return out;
}

/** Saved notes for refunds and Pay in 4, so Spending counts each once (only on lines you haven't touched). */
export function refundAndPayLaterNotes(txns: Transaction[], accounts: Account[]): PaypalUpdate[] {
  const out: PaypalUpdate[] = [];
  const byId = new Map(txns.map((t) => [t.id, t]));
  const fresh = (t: Transaction | undefined): t is Transaction => !!t && !t.excluded && !t.note;
  for (const [pid, rid] of refundPairs(txns)) {
    const p = byId.get(pid);
    const r = byId.get(rid);
    if (!fresh(p) || !fresh(r)) continue;
    out.push({ id: p.id, patch: { excluded: true, note: `Refunded ${r.date.slice(5).replace('-', '/')}` } });
    out.push({ id: r.id, patch: { excluded: true, note: `Refund of the ${p.date.slice(5).replace('-', '/')} purchase` } });
  }
  for (const pl of payLaterPurchases(txns, accounts)) {
    const p = byId.get(pl.purchaseId);
    if (p && !p.note) out.push({ id: p.id, patch: { note: `Pay in 4: ${usd2(pl.installment)} every 2 weeks` } });
    // each payment is the same purchase again: the purchase counts as the spending, so the payments are skipped there
    for (const id of pl.installmentIds) {
      const q = byId.get(id);
      if (fresh(q)) out.push({ id: q.id, patch: { excluded: true, note: `Pay in 4 payment for ${pl.merchant}` } });
    }
  }
  return out;
}
const usd2 = (n: number) => `$${n.toFixed(2)}`;

// ---------- PayPal purchases your bank hasn't caught up with ----------
// PayPal reports a purchase right away; your bank's balance (through Plaid) can lag a day or more.
// Until the bank's own PAYPAL line shows up, the purchase is "in flight": take it off the funding account.

export interface InFlight {
  accountId: string; // the bank account PayPal pulls from
  amount: number; // total still to come out (positive)
  txns: Transaction[];
}

/** The bank account PayPal pulls from: your pick, else the one that has paid PayPal most, else the fallback. */
export function paypalFundingAccount(accounts: Account[], txns: Transaction[], chosenId: string | null | undefined, fallback: Account | null): Account | null {
  if (chosenId === 'paypal-balance') return null;
  const chosen = chosenId ? accounts.find((a) => a.id === chosenId) : null;
  if (chosen) return chosen;
  const counts = new Map<string, number>();
  for (const t of txns) if (t.dupOf || (t.amount < 0 && BANK_PAYPAL.test(t.description))) counts.set(t.accountId, (counts.get(t.accountId) ?? 0) + 1);
  const ranked = accounts.filter((a) => !isPaypalAccount(a) && a.type === 'checking' && counts.has(a.id)).sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
  return ranked[0] ?? fallback;
}

/** The sum of every transaction Pebbles has for an account (to tell balance moves it can explain from ones it can't). */
export const knownTotal = (txns: Transaction[], accountId: string) => Math.round(txns.filter((t) => t.accountId === accountId).reduce((s, t) => s + t.amount, 0) * 100) / 100;

/** PayPal purchases not yet tied to the bank: the ones to snapshot the bank's balance for. */
export function paypalPurchases(txns: Transaction[], accounts: Account[], today: string): Transaction[] {
  const ppIds = new Set(accounts.filter(isPaypalAccount).map((a) => a.id));
  return txns.filter((t) => ppIds.has(t.accountId) && t.amount < 0 && !FUNDING.test(`${t.description} ${t.merchant}`) && diffDays(today, t.date) <= 7 && diffDays(today, t.date) >= 0);
}

/**
 * Has the bank already taken this PayPal purchase out? Yes when:
 *  - the bank's own line for it is in (pending or posted, same amount, within a few days), or
 *  - the bank's balance has dropped by the amount since Pebbles first saw the purchase, beyond what the
 *    bank transactions Pebbles knows about explain (the balance updates before the line comes through).
 */
export function bankHasIt(p: Transaction, txns: Transaction[], funding: Account): boolean {
  if (p.bankHas || txns.some((t) => t.dupOf === p.id)) return true;
  const line = txns.some(
    (t) =>
      t.accountId === funding.id &&
      Math.abs(t.amount - p.amount) <= 0.01 &&
      diffDays(t.date, p.date) >= -2 &&
      diffDays(t.date, p.date) <= 10 &&
      (BANK_PAYPAL.test(`${t.description} ${t.merchant}`) || t.pending),
  );
  if (line) return true;
  const seen = p.seenBank;
  const now = funding.available ?? funding.balance;
  if (!seen || seen.accountId !== funding.id || now == null) return false;
  const unexplained = now - seen.available - (knownTotal(txns, funding.id) - seen.known);
  return unexplained <= p.amount + 0.01; // dropped by at least the purchase (p.amount is negative)
}

export function paypalInFlight(txns: Transaction[], accounts: Account[], funding: Account | null, today: string): InFlight | null {
  if (!funding) return null;
  const ppIds = new Set(accounts.filter(isPaypalAccount).map((a) => a.id));
  if (!ppIds.size) return null;
  // past a week the bank has surely posted it (or PayPal used its own balance)
  // a refunded purchase never comes out; a Pay in 4 purchase comes out a payment at a time (those lines count instead)
  const refunded = refundPairs(txns);
  const later = new Set(payLaterPurchases(txns, accounts).map((p) => p.purchaseId));
  const open = paypalPurchases(txns, accounts, today).filter((t) => !refunded.has(t.id) && !later.has(t.id) && !bankHasIt(t, txns, funding));
  if (!open.length) return null;
  return { accountId: funding.id, amount: Math.round(open.reduce((s, t) => s - t.amount, 0) * 100) / 100, txns: open };
}

/** Accounts with in-flight PayPal purchases taken off (for planning only; never saved). */
export function withInFlight(accounts: Account[], f: InFlight | null): Account[] {
  if (!f) return accounts;
  return accounts.map((a) =>
    a.id !== f.accountId
      ? a
      : {
          ...a,
          balance: a.balance != null ? Math.round((a.balance - f.amount) * 100) / 100 : a.balance,
          available: a.available != null ? Math.round((a.available - f.amount) * 100) / 100 : a.available,
        },
  );
}

/** A record of the paying account's balance over time (newest last). */
export interface BalancePoint {
  at: number;
  date: ISODate;
  available: number;
  known: number; // sum of its transactions Pebbles had at the time
}

/**
 * The balance to compare against for a PayPal purchase: the last one recorded before the purchase's day, so
 * a bank that had already taken it out when Pebbles first saw it is still caught. Falls back to now.
 */
export function balanceBefore(history: BalancePoint[], date: ISODate): BalancePoint | null {
  const before = history.filter((h) => h.date < date);
  return before.length ? before[before.length - 1] : null;
}
