// Two accounts, two jobs:
//  • the Bills account is only for bills. It has to cover what's due before the next check, and the
//    next check has to top it up for everything due before the check after that.
//  • the Spending account is for everything else: what's in it, minus groceries and gas until
//    payday, is what's yours. Bills money is never counted as spending money.
import { ownMoves, payInto } from './actual';
import { showsUpIn } from './billnames';
import { amountOn, billDueDates, canWait, cashDates, lateFeeDays, roommateTransfer, yourAmount } from './budget';
import { PAY_APPS } from './analytics';
import { addDays, diffDays, addMonths } from './dates';
import { round2, ceilCents } from './money';
import { isPartnerBill } from './household';
import type { Account, Bill, ISODate, Transaction } from './types';

export interface DueBill {
  bill: Bill;
  due: ISODate; // the due date it's for (Already Paid marks this one)
  date: ISODate;
  amount: number; // what leaves your account (the roommate transfer for rent, the full bill when you cover their share)
  paid: boolean; // already seen leaving your account
  beforePayday: boolean; // due before the next check lands
}

export interface BillsCoverage {
  account: Account;
  balance: number;
  asOf: ISODate | null;
  bills: DueBill[]; // due from today through the day before the following payday
  dueBeforePayday: number; // unpaid, due before the next check
  dueNextCycle: number; // unpaid, due from the next check until the one after
  reserved: number; // of the balance, the last check's money still to be moved out
  shortNow: number; // bills before payday the account can't cover right now
  topUp: number; // move this into the Bills account from the next check
  extra: number; // what's left over after everything through the following payday
  status: 'ok' | 'topup' | 'short';
  steady?: SteadyPlan | null; // when you put the same amount in every check
}

export interface SpendingCoverage {
  account: Account;
  balance: number;
  asOf: ISODate | null;
  living: number; // a typical stretch of groceries, gas and basics until payday (for reference only)
  days: number;
  left: number; // the whole balance: groceries and gas included
  status: 'ok' | 'tight' | 'short';
}

export interface Coverage {
  nextPayday: ISODate;
  followingPayday: ISODate;
  bills: BillsCoverage | null;
  spending: SpendingCoverage | null;
}

const isPaypal = (a: Account) => /paypal/i.test(`${a.name} ${a.institution ?? ''}`);
const usable = (a: Account) => (a.available ?? a.balance) != null;

/** The account bills come out of: your pick, else a checking account named for bills, else the fullest checking account. */
export function billsAccount(accounts: Account[], chosenId: string | null | undefined): Account | null {
  const chosen = chosenId ? accounts.find((a) => a.id === chosenId) : null;
  if (chosen) return chosen;
  const checking = accounts.filter((a) => a.type === 'checking' && !a.holdsGoals && !isPaypal(a) && usable(a));
  return checking.find((a) => /bill/i.test(a.name)) ?? checking.sort((a, b) => (b.available ?? b.balance ?? 0) - (a.available ?? a.balance ?? 0))[0] ?? null;
}

/** The account everyday spending comes out of: your pick, else a checking account named for spending. */
export function spendingAccount(accounts: Account[], chosenId: string | null | undefined, bills: Account | null): Account | null {
  const chosen = chosenId ? accounts.find((a) => a.id === chosenId) : null;
  if (chosen) return chosen;
  const checking = accounts.filter((a) => a.type === 'checking' && !a.holdsGoals && !isPaypal(a) && usable(a) && a.id !== bills?.id);
  return checking.find((a) => /spend|everyday|fun/i.test(a.name)) ?? (checking.length === 1 ? checking[0] : null);
}

/** What actually leaves your account for a bill: on that due date, or usually without one. */
export function cashAmount(b: Bill, bills: Bill[], due?: ISODate): number {
  const full = amountOn(b, due);
  if (b.toRoommate && !b.installments) {
    const rm = roommateTransfer(bills, due);
    const to = bills.filter((x) => x.active && x.toRoommate && !x.installments);
    // their share of split bills comes off what you send them (spread over rent-type bills)
    const credit = rm ? rm.rent - rm.send : 0;
    const total = to.reduce((s, x) => s + amountOn(x, due), 0) || 1;
    return round2(Math.max(0, full - (credit * full) / total));
  }
  if (b.yourSharePct != null && b.yourSharePct < 100) return b.fromRent ? full : yourAmount(b, due);
  return full;
}

// ---------------- the same amount every check ----------------

export interface SteadyPlan {
  perCheck: number; // put this in the Bills account next payday: the steady amount, plus any catch-up
  base: number; // the steady amount: from your bills alone, so it only changes when your bills do
  average: number; // the bills' true average per check over the year
  /** the account has less than it should right now (money used for something else, a bill taken early): put it back */
  catchUp: { total: number; perCheck: number; checks: number } | null;
  /** even with the top-up (capped per check), this bill wouldn't fully clear: move this much in before it */
  stillShort: { date: ISODate; name: string; amount: number } | null;
  incoming: number; // this payday's money not moved yet: still to go in (+) or out (−), counted as already moved
  shouldHave: number; // what the account should hold right now for every bill to clear on time with the cushion
  ahead: number; // how much more than that it holds
  lowest: number; // the lowest the account gets over the next 12 months, putting in perCheck each payday (at least the cushion)
  lowestDate: ISODate | null;
  cushion: number; // what Pebbles keeps in the account from the first deposit on
  firstPayday: ISODate | null;
  lowestAfter: number | null; // the lowest from the first deposit on (before it, only what's in the account now)
  lowestAfterDate: ISODate | null;
  shortNow: number; // due before the first payday and not covered: has to be moved now
  horizon: ISODate;
  checks: number;
  /** for the full math: each bill's year, and the account check by check with this plan (two years) */
  perBill: { name: string; amount: number; timesAYear: number; perYear: number }[];
  yearBills: number;
  bufferFor: ISODate | null; // the bill the buffer is for: where the account would run lowest at the steady amount alone
  /** where a shortfall comes from: the account played out at the steady amount alone, up to that tightest point */
  shortWhy: {
    date: ISODate;
    start: number; // in the account now
    paydays: number;
    deposits: number; // paydays × the steady amount
    bills: number; // how many bills
    billsTotal: number;
    landsAt: number; // where the account would be right after that bill
    months: { month: string; paydays: number; deposits: number; bills: number; end: number }[];
  } | null;
  startBills: { name: string; date: ISODate; amount: number }[]; // due before the first payday, out of what's there now
  cycles: { payday: ISODate; deposit: number; bills: { name: string; date: ISODate; amount: number }[]; after: number; lowest: number }[];
}

const PERIOD_DAYS: Record<Bill['frequency'], number> = { weekly: 7, biweekly: 14, monthly: 30, quarterly: 91, semiannual: 182, yearly: 365 };
/** How early a bill's payment can come out and still count for that due date. */
export const earlyWindow = (b: Bill) => Math.min(25, Math.floor(PERIOD_DAYS[b.frequency] * 0.6));

/**
 * How well a payment fits a bill (lower is better), or null if it isn't that bill. Its name in the description, ranked
 * by how close the amount is (so two bills from one company, like two Lemonade policies, each get their own charge);
 * or, without the name, nearly the exact amount (within 2%, at least 50¢) in the bill's category, or by Venmo/Zelle for
 * rent you send your roommate.
 */
function billFit(t: Transaction, b: Bill, bills: Bill[], due?: ISODate): number | null {
  if (t.amount >= 0 || t.excluded) return null;
  const amt = Math.abs(t.amount);
  // no due date given (another bill's charge?): its usual amount or its one-time amount, whichever is closer
  const usual = cashAmount(b, bills, due);
  const once = due ? [] : [...(b.pastOff ?? []), ...(b.oneOff ? [b.oneOff] : [])].map((x) => cashAmount(b, bills, x.due));
  const expected = once.reduce((x, y) => (Math.abs(amt - y) < Math.abs(amt - x) ? y : x), usual);
  const off = expected > 0 ? Math.abs(amt - expected) / expected : 1;
  if (showsUpIn(b, t.description)) return off;
  if (expected <= 0 || Math.abs(amt - expected) > Math.max(0.5, expected * 0.02)) return null;
  return t.category === b.category || (!!b.toRoommate && PAY_APPS.test(t.description)) ? 1 + off : null;
}

/**
 * Has this due date's payment already come out? You said so (Already Paid), or a payment that fits it came out any
 * time from well before it was due (18 days for a monthly bill) up to today, and it doesn't fit another bill better.
 * You can always say it isn't (Not Paid).
 */
export function billPaid(b: Bill, due: ISODate, txns: Transaction[], today: ISODate, bills: Bill[]): boolean {
  if (b.notPaidFor === due) return false;
  if (b.paidThrough && due <= b.paidThrough) return true;
  const early = earlyWindow(b);
  if (due > addDays(today, early)) return false;
  const from = addDays(due, -early);
  const others = bills.filter((x) => x.active && x.id !== b.id && !isPartnerBill(x));
  if (isPartnerBill(b)) return false;
  return txns.some((t) => {
    if (t.date < from || t.date > today) return false;
    const fit = billFit(t, b, bills, due);
    if (fit == null) return false;
    // another bill it fits better (same company, closer amount; or its name vs only an amount here) gets it
    return !others.some((o) => {
      // (a Pay in 4 only gets payments made around its own dates: a finished one can't claim a newer plan's)
      if (o.installments && !billDueDates(o, addDays(t.date, -7), addDays(t.date, earlyWindow(o) + 1)).length) return false;
      const f = billFit(t, o, bills);
      return f != null && f < fit - 1e-9;
    });
  });
}

/** Paid by your say-so (Already Paid), not by a payment Pebbles found. */
export const paidByHand = (b: Bill, due: ISODate) => !!(b.paidThrough && due <= b.paidThrough) && b.notPaidFor !== due;

/**
 * Every payment of a bill still to leave the account from today on. Rent you send late stays on the list past the day
 * you meant to send it, until it's sent or late fees would have started, so it never quietly drops out of the plan.
 */
export function comingOut(b: Bill, today: ISODate, to: ISODate): { due: ISODate; date: ISODate; overdue: boolean }[] {
  const moves = !!b.sendDaysLate || !!b.sendMoves?.length;
  const grace = b.toRoommate ? lateFeeDays(b) : canWait(b) + 1;
  const list = cashDates(b, moves ? addDays(today, -grace) : today, to)
    .filter((x) => x.date >= today || (x.date > x.due && x.due >= addDays(today, -grace)))
    .map((x) => ({ ...x, date: x.date < today ? today : x.date, overdue: x.date < today }));
  // one you said isn't paid, though its day has passed: the money still has to leave
  const missed = b.notPaidFor;
  if (missed && missed < today && missed >= addDays(today, -30) && !list.some((x) => x.due === missed)) list.unshift({ due: missed, date: today, overdue: true });
  return list;
}

/** How much more than needed a top-up under way may still collect before it's worked out again. */
const TOP_UP_SLACK = 5;

/** The last check's bills money: what its plan put toward bills, and how the moving is going. */
export interface LastBills {
  payday: ISODate;
  planned: number;
  check: number | null; // the check itself, when it lands in the Bills account; null when you move the bills part in
  moved: number; // what your bank shows is in for bills: moved in, or left there from the check
  left: number; // still to move in (or back in)
  out: number; // still to move out of the Bills account: the check's savings and spending money
  done: boolean; // all set, or you checked it off
  behind: boolean; // (the same, even once you've checked it off)
  unseen: boolean; // the balance says money has left that the bank hasn't listed yet: go by the balance
}

/** Only for the week of payday: after that, what's in the account is what's in the account. */
export function lastBills(opts: {
  planned: number;
  net: number | null;
  payday: ISODate;
  today: ISODate;
  checked: boolean | null;
  txns: Transaction[];
  billsAccountId: string | null;
  balance?: number | null; // what the Bills account holds now
}): LastBills | null {
  const { planned, payday, today, checked, txns, billsAccountId } = opts;
  if (!billsAccountId || planned <= 0 || diffDays(today, payday) > 6) return null;
  const dep = payInto(txns, payday, opts.net, billsAccountId);
  const own = ownMoves({ txns, accountId: billsAccountId, from: dep?.date ?? addDays(payday, -2), to: today, pay: dep });
  const moved = r2(Math.max(0, (dep?.amount ?? 0) + own.in - own.out));
  const left = r2(Math.max(0, planned - moved));
  const out = dep ? r2(Math.max(0, moved - planned)) : 0;
  // balances are live, but a bank can take a day to list transfers: with less in the account than the check and
  // everything listed since, money has already moved, so don't ask for it again
  const listed = dep ? txns.filter((t) => t.accountId === billsAccountId && t.date >= dep.date && t.date <= today).reduce((sum, t) => sum + t.amount, 0) : 0;
  const behind = !!dep && opts.balance != null && opts.balance < listed - 1;
  const unseen = checked == null && behind;
  const done = checked ?? (unseen || (left < 1 && out < 1));
  return { payday, planned, check: dep?.amount ?? null, moved, done, behind, unseen, left: done ? 0 : left, out: done ? 0 : out };
}

/** The same, but only asking to move out what the account can spare after the bills due before the next payday. */
export function keepForBills(l: LastBills, spare: number): LastBills {
  const out = r2(Math.min(l.out, Math.max(0, spare)));
  return out < 1 ? { ...l, out: 0, done: l.done || l.left < 1 } : { ...l, out };
}

/**
 * One steady amount per paycheck that pays every bill in full and on time, and stays put.
 *
 * The steady amount comes from your bills alone: a year of them from the next payday, divided by the paychecks in
 * that year. It doesn't move when money leaves the account; only when your bills change.
 *
 * Then Pebbles plays the next 12 months out day by day (each bill on its due date, the steady amount on each payday)
 * to see what the account should hold right now. If it holds less (money used for something else, a bill taken a
 * day early), the difference is a separate catch-up: an extra amount for a few checks, just enough to have it back
 * before the bill that needs it. Once it's back, the catch-up ends.
 */
export function steadyBillsPlan(opts: {
  balance: number;
  /** a check's money not moved yet: on its way in (+) or out (−) (see lastBills) */
  incoming?: number;
  bills: Bill[];
  txns: Transaction[];
  today: ISODate;
  paydays: ISODate[];
  cushion?: number;
  /** a top-up already under way (its checks still to go): kept if it still works */
  prior?: { perCheck: number; checks: number; base?: number } | null;
  /** the most a top-up may add to one check */
  maxTopUp?: number | null;
}): SteadyPlan {
  const incoming = opts.incoming ?? 0;
  opts = { ...opts, balance: r2(opts.balance + incoming) };
  // never run the account right down to zero: a bill that comes in higher (utilities) still clears
  const cushion = Math.max(0, opts.cushion ?? 50);
  const { bills, txns, today } = opts;
  const paydays = opts.paydays.filter((p) => p >= today).sort();
  const first = paydays[0] ?? today;
  const horizon = addDays(first, 365);
  const inYear = paydays.filter((p) => p < horizon);
  const active = bills.filter((x) => x.active);

  // the steady amount: a full year of bills from the next payday (paid or not), per check
  // (how often each bill comes times its amount, so it never depends on where a year's window happens to start or
  // end; a temporary bill counts only the payments it has left within the year, not ones already taken out)
  const PER_YEAR: Record<Bill['frequency'], number> = { monthly: 12, quarterly: 4, semiannual: 2, yearly: 1, weekly: 365 / 7, biweekly: 365 / 14 };
  const perBill = active.map((b) => {
    const times = b.installments ? billDueDates(b, first, horizon).filter((d) => !billPaid(b, d, txns, today, bills)).length : PER_YEAR[b.frequency];
    const amount = cashAmount(b, bills);
    return { name: b.name, amount: r2(amount), timesAYear: Math.round(times * 100) / 100, perYear: r2(times * amount) };
  });
  const yearBills = perBill.reduce((sum, x) => sum + x.perYear, 0);
  // per check at the long-run pace of one payday every 14 days (365 ÷ 14 ≈ 26.07 a year), not this year's count:
  // a year with 27 paydays would otherwise set the amount a little low for the 26-payday years after it
  const average = inYear.length ? (yearBills * 14) / 365 : 0;
  const base = ceilCents(average);

  // the bills still to pay, from today. Looked at two years out, so that following the plan never makes the next
  // payday's look-ahead find a "shortfall" that's only a busier stretch coming into view
  const far = addDays(today, 730);
  const allPaydays = [...paydays];
  while (allPaydays.length && allPaydays[allPaydays.length - 1] < far) allPaydays.push(addDays(allPaydays[allPaydays.length - 1], 14));
  const events: { date: ISODate; amount: number; name: string }[] = [];
  for (const b of active) {
    for (const { due, date } of comingOut(b, today, far)) {
      const paid = billPaid(b, due, txns, today, bills);
      if (!paid) events.push({ date, amount: cashAmount(b, bills, due), name: b.name });
    }
  }
  events.sort((a, b) => a.date.localeCompare(b.date));
  const depositsBy = (d: ISODate) => allPaydays.filter((p) => p <= d).length;

  // what the account should hold now so that, with the steady amount each payday, it never dips under the cushion
  // (bills before the first payday can only come out of what's there)
  let cum = 0;
  let worst = 0;
  let bufferFor: ISODate | null = null;
  let shortNow = 0;
  for (const e of events) {
    cum += e.amount;
    const n = depositsBy(e.date);
    if (cum - base * n > worst + 0.005) {
      worst = cum - base * n;
      bufferFor = e.date;
    }
    if (n === 0) shortNow = Math.max(shortNow, cum - opts.balance);
  }
  const shouldHave = r2(worst + cushion);
  const start = opts.balance + Math.max(0, shortNow);

  // behind: put it back over a few checks, just fast enough to have it before each bill that needs it
  let extra = 0;
  let behindBy = 0;
  cum = 0;
  for (const e of events) {
    cum += e.amount;
    const n = depositsBy(e.date);
    if (n === 0) continue;
    const deficit = cum - base * n - (start - cushion);
    if (deficit > 0.005) {
      behindBy = Math.max(behindBy, deficit);
      extra = Math.max(extra, deficit / n);
    }
  }
  if (behindBy < 0.005) {
    extra = 0;
    behindBy = 0;
  }
  // does a top-up of `per` for `k` checks keep every bill paid with the cushion (or, `floor` 0, just paid)?
  const works = (per: number, k: number, floor = cushion) => {
    let bal = start;
    let pi = 0;
    for (const e of events) {
      while (pi < allPaydays.length && allPaydays[pi] <= e.date) {
        bal += base + (pi < k ? per : 0);
        pi++;
      }
      bal -= e.amount;
      if (pi > 0 && bal < floor - 0.005) return false;
    }
    return true;
  };
  let catchUp: SteadyPlan['catchUp'] = null;
  if (extra > 0) {
    const fresh = (() => {
      // the smallest steady top-up that works, for as few checks as it takes, but never more than the
      // cap a check: past that, the cushion waits (bills still clear) and the top-up just runs longer
      const cap = opts.maxTopUp && opts.maxTopUp > 0 ? opts.maxTopUp : Infinity;
      const per = Math.min(ceilCents(extra), cap);
      let k = Math.max(1, Math.ceil(behindBy / per - 1e-9));
      while (k < allPaydays.length && !works(per, k)) k++;
      if (k >= allPaydays.length) {
        // the cushion can't be had in time at the cap: settle for every bill clearing
        k = Math.max(1, Math.ceil(behindBy / per - 1e-9));
        while (k < allPaydays.length && !works(per, k, 0)) k++;
        // not even that: a bill comes before the capped top-up can catch up; it needs money moved in (stillShort)
        if (k >= allPaydays.length) k = Math.max(1, Math.ceil((behindBy + cushion) / per - 1e-9));
      }
      return { total: r2(behindBy), perCheck: per, checks: k };
    })();
    const p = opts.prior;
    // the plan already under way is kept while it still works, so the amount stays the same from check to check:
    // only while the steady amount is the same (a bill changing means a fresh plan), and only while it isn't
    // collecting well past what's needed (money came in since it was set)
    const capNow = opts.maxTopUp && opts.maxTopUp > 0 ? opts.maxTopUp : Infinity;
    const fits = p && p.perCheck > 0 && p.perCheck <= capNow && p.checks > 0 && (p.base == null || p.base === base) && works(p.perCheck, p.checks);
    const tooMuch = p && p.perCheck > fresh.perCheck && p.perCheck * p.checks > fresh.perCheck * fresh.checks + TOP_UP_SLACK;
    catchUp = p && fits && !tooMuch ? { total: r2(behindBy), perCheck: p.perCheck, checks: p.checks } : fresh;
  }
  const perCheck = r2(base + (catchUp?.perCheck ?? 0));
  let stillShort: SteadyPlan['stillShort'] = null;
  if (catchUp) {
    let bal = start;
    let pi = 0;
    for (const e of events) {
      while (pi < allPaydays.length && allPaydays[pi] <= e.date) {
        bal += base + (pi < catchUp.checks ? catchUp.perCheck : 0);
        pi++;
      }
      bal -= e.amount;
      if (pi > 0 && bal < -0.005 && (!stillShort || -bal > stillShort.amount)) stillShort = { date: e.date, name: e.name, amount: r2(-bal) };
    }
  }
  const depositAt = (k: number) => base + (catchUp && k < catchUp.checks ? catchUp.perCheck : 0);

  // the lowest point, playing it out with those deposits
  let bal = start;
  let lowest = start;
  let lowestDate: ISODate | null = null;
  let lowestAfter: number | null = null;
  let lowestAfterDate: ISODate | null = null;
  let pi = 0;
  for (const e of events.filter((x) => x.date < horizon)) {
    while (pi < inYear.length && inYear[pi] <= e.date) {
      bal += depositAt(pi);
      pi++;
    }
    bal -= e.amount;
    if (bal < lowest) {
      lowest = bal;
      lowestDate = e.date;
    }
    if (pi > 0 && (lowestAfter == null || bal < lowestAfter)) {
      lowestAfter = bal;
      lowestAfterDate = e.date;
    }
  }
  // where the shortfall comes from: today to the tightest point at the steady amount alone, in total and month by month
  let shortWhy: SteadyPlan['shortWhy'] = null;
  if (bufferFor) {
    const pays = allPaydays.filter((p) => p <= bufferFor);
    const due = events.filter((e) => e.date <= bufferFor);
    const billsTotal = due.reduce((t, e) => t + e.amount, 0);
    const months: NonNullable<SteadyPlan['shortWhy']>['months'] = [];
    let end = opts.balance;
    for (let m = today.slice(0, 7); m <= bufferFor.slice(0, 7); m = addMonths(m, 1)) {
      const mp = pays.filter((p) => p.startsWith(m));
      const mb = due.filter((e) => e.date.startsWith(m)).reduce((t, e) => t + e.amount, 0);
      end += mp.length * base - mb;
      months.push({ month: m, paydays: mp.length, deposits: r2(mp.length * base), bills: r2(mb), end: r2(end) });
    }
    shortWhy = {
      date: bufferFor,
      start: r2(opts.balance),
      paydays: pays.length,
      deposits: r2(pays.length * base),
      bills: due.length,
      billsTotal: r2(billsTotal),
      landsAt: r2(opts.balance + pays.length * base - billsTotal),
      months,
    };
  }

  // the account check by check with this plan, for the full math
  const startBills = events.filter((e) => e.date < (allPaydays[0] ?? far)).map((e) => ({ name: e.name, date: e.date, amount: r2(e.amount) }));
  const cycles: SteadyPlan['cycles'] = [];
  {
    let run = start - startBills.reduce((t, e) => t + e.amount, 0);
    for (let k = 0; k < allPaydays.length - 1 && allPaydays[k] < far; k++) {
      const p = allPaydays[k];
      const nx = allPaydays[k + 1];
      const deposit = r2(base + (catchUp && k < catchUp.checks ? catchUp.perCheck : 0));
      run += deposit;
      let low = run;
      const inCycle = events.filter((e) => e.date >= p && e.date < nx);
      for (const e of inCycle) {
        run -= e.amount;
        low = Math.min(low, run);
      }
      cycles.push({ payday: p, deposit, bills: inCycle.map((e) => ({ name: e.name, date: e.date, amount: r2(e.amount) })), after: r2(run), lowest: r2(low) });
    }
  }
  return {
    shortWhy,
    perBill,
    yearBills: r2(yearBills),
    bufferFor,
    startBills,
    cycles,
    perCheck,
    base,
    average: r2(average),
    catchUp,
    stillShort,
    incoming: r2(incoming),
    shouldHave,
    ahead: catchUp || shortNow > 0 ? 0 : r2(Math.max(0, opts.balance - shouldHave)),
    lowest: r2(lowest),
    lowestDate,
    cushion,
    firstPayday: inYear[0] ?? null,
    lowestAfter: lowestAfter != null ? r2(lowestAfter) : null,
    lowestAfterDate,
    shortNow: r2(Math.max(0, shortNow)),
    horizon,
    checks: inYear.length,
  };
}

export function coverage(opts: {
  billsAccount: Account | null;
  spendingAccount: Account | null;
  bills: Bill[];
  txns: Transaction[];
  today: ISODate;
  nextPayday: ISODate;
  followingPayday: ISODate;
  essentialsMonthly: number;
  reserved?: number; // in the Bills account, but not for bills: the last check's savings and spending money
}): Coverage {
  const { bills, txns, today, nextPayday, followingPayday } = opts;
  const out: Coverage = { nextPayday, followingPayday, bills: null, spending: null };

  const ba = opts.billsAccount;
  const inBank = ba ? (ba.available ?? ba.balance) : null;
  if (ba && inBank != null) {
    const bBal = round2(inBank - (opts.reserved ?? 0));
    const due: DueBill[] = [];
    for (const b of bills.filter((x) => x.active)) {
      for (const { due: d, date, overdue } of comingOut(b, today, followingPayday)) {
        // paid already? (taken out early counts, and so does Already Paid)
        const paid = billPaid(b, d, txns, today, bills);
        if (paid && overdue) continue;
        due.push({ bill: b, due: d, date, amount: cashAmount(b, bills, d), paid, beforePayday: date < nextPayday });
      }
    }
    due.sort((a, b) => a.date.localeCompare(b.date));
    const sum = (xs: DueBill[]) => round2(xs.filter((x) => !x.paid).reduce((s, x) => s + x.amount, 0));
    const dueBeforePayday = sum(due.filter((x) => x.beforePayday));
    const dueNextCycle = sum(due.filter((x) => !x.beforePayday));
    const shortNow = round2(Math.max(0, dueBeforePayday - bBal));
    const need = dueBeforePayday + dueNextCycle - bBal;
    const topUp = need > 0 ? round2(need - shortNow) : 0;
    out.bills = {
      account: ba,
      balance: inBank,
      reserved: opts.reserved ?? 0,
      asOf: ba.balanceDate ?? null,
      bills: due,
      dueBeforePayday,
      dueNextCycle,
      shortNow,
      topUp,
      extra: round2(Math.max(0, -need)),
      status: shortNow > 0 ? 'short' : topUp > 0 ? 'topup' : 'ok',
    };
  }

  const sa = opts.spendingAccount;
  const sBal = sa ? (sa.available ?? sa.balance) : null;
  if (sa && sBal != null && sa.id !== ba?.id) {
    const days = Math.max(0, diffDays(nextPayday, today));
    // groceries and gas come out of this whenever you buy them, so nothing is set aside per day
    const living = round2((opts.essentialsMonthly * days) / 30.4);
    const left = round2(sBal);
    out.spending = {
      account: sa,
      balance: sBal,
      asOf: sa.balanceDate ?? null,
      living,
      days,
      left,
      status: left < 0 ? 'short' : 'ok',
    };
  }
  return out;
}

// ---------------- the Bills account, paycheck by paycheck ----------------

export interface LedgerCycle {
  payday: ISODate;
  nextPayday: ISODate;
  before: number; // in the account just before this payday's deposit
  deposit: number; // put in from this check
  bills: { name: string; date: ISODate; amount: number }[]; // what leaves the account until the next payday
  paid: number;
  after: number; // left the day before the next payday
  lowest: number; // the lowest it gets during the cycle
  movedNow?: number; // first cycle only: what the Bills card says to move in now, already counted
}

/**
 * Plays the Bills account forward: on each payday the deposit goes in first, then every bill leaves on its due
 * date (what actually leaves your account, e.g. rent minus your roommate's share of split bills).
 * "Same every check" deposits the steady amount; "just what's due" deposits only what the bills before the
 * next payday need beyond what's already there .
 */
export function billsLedger(opts: {
  balance: number;
  bills: Bill[];
  txns: Transaction[];
  today: ISODate;
  paydays: ISODate[];
  mode: 'even' | 'due_dates';
  perCheck: number;
  cushion?: number;
  moveNow?: number;
  fixed?: boolean; // keep the same amount every check instead of working it out again each payday
  steady?: SteadyPlan | null; // same every check: the steady amount, and a top-up for its checks
}): LedgerCycle[] {
  const { bills, txns, today } = opts;
  const paydays = opts.paydays.filter((p) => p >= today).sort();
  if (!paydays.length) return [];
  const end = paydays[paydays.length - 1];
  const events: { name: string; date: ISODate; amount: number }[] = [];
  for (const b of bills.filter((x) => x.active)) {
    for (const { due, date } of comingOut(b, today, end)) {
      const paid = billPaid(b, due, txns, today, bills);
      if (!paid) events.push({ name: b.name, date, amount: cashAmount(b, bills, due) });
    }
  }
  events.sort((a, b) => a.date.localeCompare(b.date));
  // what the Bills card says to move in right away for bills before the first payday
  let bal = opts.balance + (opts.moveNow ?? 0);
  // bills before the first payday come out of what's there now
  for (const e of events.filter((x) => x.date < paydays[0])) bal -= e.amount;
  const out: LedgerCycle[] = [];
  for (let i = 0; i < paydays.length - 1; i++) {
    const p = paydays[i];
    const next = paydays[i + 1];
    const cycle = events.filter((e) => e.date >= p && e.date < next);
    const due = cycle.reduce((s, e) => s + e.amount, 0);
    // same every check: Pebbles works the amount out again every payday from what's in the account then,
    // so as a buffer builds the amount comes down (the first check uses today's amount)
    const deposit =
      opts.mode === 'even' && opts.steady
        ? r2(opts.steady.base + (opts.steady.catchUp && i < opts.steady.catchUp.checks ? opts.steady.catchUp.perCheck : 0))
        : opts.mode === 'even'
          ? i === 0 || opts.fixed
            ? opts.perCheck
            : steadyBillsPlan({ balance: bal, bills, txns: [], today: p, paydays: [...paydays.slice(i), ...Array.from({ length: 26 }, (_, k) => addDays(paydays[paydays.length - 1], (k + 1) * 14))] })
                .perCheck
          : r2(Math.max(0, due + (opts.cushion ?? 0) - bal));
    const before = bal;
    bal += deposit;
    let lowest = bal;
    for (const e of cycle) {
      bal -= e.amount;
      lowest = Math.min(lowest, bal);
    }
    out.push({
      payday: p,
      nextPayday: next,
      before: r2(before),
      deposit,
      bills: cycle,
      paid: r2(due),
      after: r2(bal),
      lowest: r2(lowest),
      ...(i === 0 && opts.moveNow ? { movedNow: r2(opts.moveNow) } : {}),
    });
  }
  return out;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
