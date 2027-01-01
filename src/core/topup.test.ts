import { describe, expect, it } from 'vitest';
import { actualSplit } from './actual';
import { cashAmount, keepForBills, lastBills, steadyBillsPlan } from './coverage';
import { billDueDates, setOnce } from './budget';
import { addDays } from './dates';
import { mergeChanges } from './why';
import type { Bill, Change, Transaction } from './types';

const bill = (name: string, amount: number, dueDay: number, x: Partial<Bill> = {}) =>
  ({ id: name, name, amount, dueDay, dueMonth: null, anchorDate: null, frequency: 'monthly', category: 'subscriptions', autopay: true, active: true, matchPattern: '', ...x }) as Bill;
const split = { yourSharePct: 50, fromRent: true };
const bills = [
  bill('Streaming', 9.5, 9),
  bill('Pets', 31.2, 28),
  bill('Music', 12.75, 24),
  bill('Renters', 18.6, 12),
  bill('Rent', 1100, 1, { toRoommate: true, category: 'housing' }),
  bill('Utilities', 140, 20, { ...split, category: 'utilities', oneOff: { due: '2026-12-20', amount: 228, set: '2026-12-20' } } as Partial<Bill>),
  bill('Car', 133.45, 1, { oneOff: { due: '2027-01-01', amount: 95.1, set: '2026-12-25' } } as Partial<Bill>),
  bill('Internet', 88.8, 14, split),
];
const paydays = (first: string) => Array.from({ length: 28 }, (_, k) => addDays(first, k * 14));
const plan = (balance: number, x: Partial<Parameters<typeof steadyBillsPlan>[0]> = {}) =>
  steadyBillsPlan({ balance, bills, txns: [], today: '2027-01-01', paydays: paydays('2027-01-15'), maxTopUp: 140, ...x });
const stuck = { perCheck: 45, checks: 12, base: 655 };

describe('the bills top-up', () => {
  it('comes down when it was collecting far more than needed', () => {
    const p = plan(1658.4, { prior: stuck });
    expect(p.catchUp).toEqual({ total: 105.1, perCheck: 8.76, checks: 12 });
    expect(p.perCheck).toBe(662.31);
    expect(p.lowestAfter!).toBeLessThan(50.15); // exactly the cushion at its lowest, nothing extra
    // every bill still clears with the cushion, for two years
    for (const c of p.cycles) expect(c.lowest).toBeGreaterThanOrEqual(p.cushion - 0.5);
  });
  it('is the same before payday, while the money is being moved, and after', () => {
    const before = plan(1038.4, { paydays: paydays('2027-01-01') });
    const landed = plan(1038.4, { incoming: 659.06, prior: { ...before.catchUp!, checks: before.catchUp!.checks - 1, base: before.base } });
    const moved = plan(1038.4 + 659.06, { prior: { ...before.catchUp!, checks: before.catchUp!.checks - 1, base: before.base } });
    expect([before.perCheck, landed.perCheck, moved.perCheck]).toEqual([659.06, 659.06, 659.06]);
    expect(landed.shortWhy!.start - landed.incoming).toBeCloseTo(1038.4, 2);
  });
  it('following it, the amount never goes up and always pays every bill', () => {
    for (const start of [300, 700, 1100, 1300, 1450, 1658.4]) {
      let p = plan(start);
      let bal = start + p.shortNow - p.startBills.reduce((t, e) => t + e.amount, 0);
      for (let k = 0; k < 26; k++) {
        const day = addDays('2027-01-15', k * 14);
        const c = p.cycles[0];
        expect(c.payday).toBe(day);
        bal += p.perCheck - c.bills.reduce((t, e) => t + e.amount, 0);
        expect(bal).toBeGreaterThan(-0.5);
        const next = plan(bal, {
          today: addDays(day, 13),
          paydays: paydays(addDays(day, 14)),
          prior: p.catchUp && p.catchUp.checks > 1 ? { perCheck: p.catchUp.perCheck, checks: p.catchUp.checks - 1, base: p.base } : null,
        });
        // (the day before payday: that day's own bills are already out of `bal`)
        const due = next.startBills.reduce((t, e) => t + e.amount, 0);
        p = due
          ? plan(bal + due, {
              today: addDays(day, 13),
              paydays: paydays(addDays(day, 14)),
              prior: p.catchUp && p.catchUp.checks > 1 ? { perCheck: p.catchUp.perCheck, checks: p.catchUp.checks - 1, base: p.base } : null,
            })
          : next;
        expect(p.perCheck, `${start} check ${k}`).toBeLessThanOrEqual(plan(start).perCheck);
      }
    }
  });
});

describe('no rounding', () => {
  it('the same to-the-cent amount every check, then down to the bills alone', () => {
    let p = plan(1614.25);
    let bal = 1614.25 - p.startBills.reduce((t, e) => t + e.amount, 0);
    const seen: number[] = [];
    for (let k = 0; k < 20; k++) {
      const day = addDays('2027-01-15', k * 14);
      p = plan(bal, { today: day, paydays: paydays(day), prior: p.catchUp && k ? { perCheck: p.catchUp.perCheck, checks: p.catchUp.checks - 1, base: p.base } : null });
      seen.push(p.perCheck);
      bal += p.perCheck - p.cycles[0].bills.reduce((t, e) => t + e.amount, 0);
    }
    expect(seen).toEqual([...Array(12).fill(665.99), ...Array(8).fill(653.55)]);
  });
});

describe('no cushion', () => {
  it('ends at $0 at the tightest point, never under it, and goes down to the bills alone', () => {
    let p = plan(1614.25, { cushion: 0 });
    let bal = 1614.25;
    let low = Infinity;
    const seen: number[] = [];
    for (const e of p.startBills) bal -= e.amount;
    for (let k = 0; k < 26; k++) {
      const day = addDays('2027-01-15', k * 14);
      p = plan(bal, { cushion: 0, today: day, paydays: paydays(day), prior: p.catchUp && k ? { perCheck: p.catchUp.perCheck, checks: p.catchUp.checks - 1, base: p.base } : null });
      seen.push(p.perCheck);
      bal += p.perCheck;
      for (const e of p.cycles[0].bills) {
        bal -= e.amount;
        low = Math.min(low, bal);
      }
    }
    expect(seen.slice(0, 13)).toEqual([...Array(12).fill(661.83), 653.55]);
    expect(low).toBeGreaterThan(-0.005);
    expect(low).toBeLessThan(0.15);
  });
});

describe('no cushion, and a utility bill comes in high', () => {
  // the amount is entered on the 9th (when Pebbles asks), due the 20th; every check after that plans for it
  const run = (month: string, extra: number) => {
    const due = `${month}-20`;
    const actual = bills.map((b) => (b.name === 'Utilities' ? setOnce(b, due, 140 + extra) : b));
    let bal = 1614.25;
    let low = Infinity;
    let top = 0;
    let prior: { perCheck: number; checks: number; base: number } | null = null;
    for (let d = '2027-01-01'; d <= '2027-12-31'; d = addDays(d, 1)) {
      const known = d >= `${month}-09` ? actual : bills;
      if (paydays('2027-01-15').includes(d)) {
        const p = plan(bal, { bills: known, cushion: 0, today: d, paydays: paydays(d), prior });
        prior = p.catchUp && p.catchUp.checks > 1 ? { perCheck: p.catchUp.perCheck, checks: p.catchUp.checks - 1, base: p.base } : null;
        top = Math.max(top, p.perCheck);
        bal += p.perCheck;
      }
      for (const b of actual) if (billDueDates(b, d, addDays(d, 1)).includes(d)) bal -= cashAmount(b, actual, d);
      low = Math.min(low, bal);
    }
    return { low: Math.round(low * 100) / 100, top };
  };
  it('every bill still clears, whichever month it is', () => {
    const out = [25, 50, 100].flatMap((x) => Array.from({ length: 12 }, (_, m) => [x, m + 1, run(`2027-${String(m + 1).padStart(2, '0')}`, x)] as const));
    for (const [x, m, r] of out) expect(r.low, `+$${x} in month ${m}`).toBeGreaterThan(-0.02);
  });
});

describe('the last check’s bills money', () => {
  let n = 0;
  const t = (accountId: string, date: string, amount: number, description = 'TRANSFER') => ({ id: `t${n++}`, date, amount, description, accountId }) as Transaction;
  const base = { planned: 625, net: 1500.25, payday: '2027-01-01', today: '2027-01-01', checked: null, txns: [] as Transaction[], billsAccountId: 'bills' };
  it('shows what’s left until it’s moved, checked off, or a week goes by', () => {
    expect(lastBills(base)).toMatchObject({ planned: 625, moved: 0, left: 625, done: false });
    expect(lastBills({ ...base, txns: [t('bills', '2027-01-01', 400)] })).toMatchObject({ moved: 400, left: 225, done: false });
    expect(lastBills({ ...base, txns: [t('bills', '2027-01-01', 625)] })).toMatchObject({ left: 0, done: true });
    expect(lastBills({ ...base, txns: [t('bills', '2026-12-18', 620), t('bills', '2027-01-01', 0.4, 'INTEREST PAID')] })).toMatchObject({ moved: 0, left: 625 });
    expect(lastBills({ ...base, checked: true })).toMatchObject({ left: 0, done: true });
    expect(lastBills({ ...base, today: '2027-01-08' })).toBeNull();
  });
  it('moving money back and forth counts once; a bill going out isn’t money sent back', () => {
    const txns = [
      t('bills', '2027-01-01', 620),
      t('spend', '2027-01-01', -620),
      t('bills', '2027-01-01', -620),
      t('spend', '2027-01-01', 620),
      t('bills', '2027-01-01', 625),
      t('spend', '2027-01-01', -625),
      t('bills', '2027-01-01', -95.1, 'CAR INSURANCE'),
    ];
    expect(lastBills({ ...base, txns })).toMatchObject({ moved: 625, left: 0, done: true });
    expect(actualSplit({ txns, payday: '2027-01-01', nextPayday: '2027-01-15', billsAccountId: 'bills', savingsAccountId: null, net: 1400 }).bills).toBe(625);
  });
});

describe('a check that lands in the Bills account', () => {
  let n = 0;
  const t = (accountId: string, amount: number, description = 'TRANSFER', category = 'other', date = '2027-01-01') =>
    ({ id: `d${n++}`, date, amount, description, category, accountId }) as Transaction;
  const pay = () => t('bills', 1500.25, 'PAYROLL DEPOSIT', 'paycheck');
  const both = (amount: number, to = 'spend') => [t('bills', -amount), t(to, amount)];
  const at = (txns: Transaction[]) => lastBills({ planned: 625, net: 1500.25, payday: '2027-01-01', today: '2027-01-02', checked: null, txns, billsAccountId: 'bills' })!;
  it('says what to leave in and what’s still to move out', () => {
    expect(at([pay()])).toMatchObject({ check: 1500.25, moved: 1500.25, out: 875.25, left: 0, done: false });
    expect(at([pay(), ...both(280, 'sav')])).toMatchObject({ moved: 1220.25, out: 595.25, done: false });
    expect(at([pay(), ...both(280, 'sav'), ...both(595.25)])).toMatchObject({ moved: 625, out: 0, left: 0, done: true });
    // rent and bills going out don't count as your money moving
    expect(at([pay(), ...both(875.25), t('bills', -905.6, 'VENMO PAYMENT', 'p2p')])).toMatchObject({ moved: 625, done: true });
  });
  it('a deposit that doesn’t say payroll is still the check, by its exact amount, and never “moved in”', () => {
    const odd = t('bills', 1500.25, 'ACME CO 8841', 'income_other');
    expect(at([odd])).toMatchObject({ check: 1500.25, moved: 1500.25, out: 875.25, done: false });
    expect(at([odd, ...both(875.25)])).toMatchObject({ moved: 625, out: 0, done: true });
    // money from another account of yours, for the same amount, isn't a check
    expect(at([t('bills', 1500.25, 'FUNDS TRANSFER'), t('spend', -1500.25, 'FUNDS TRANSFER')]).check).toBeNull();
  });
  it('the bank hasn’t listed your transfers yet: goes by the balance, until you say or they show up', () => {
    const o = { planned: 625, net: 1500.25, payday: '2027-01-01', today: '2027-01-01', billsAccountId: 'bills', txns: [pay()] };
    expect(lastBills({ ...o, checked: null, balance: 1400 })).toMatchObject({ unseen: true, out: 0, left: 0, done: true });
    expect(lastBills({ ...o, checked: null, balance: 1800 })).toMatchObject({ unseen: false, out: 875.25, done: false }); // still all there
    expect(lastBills({ ...o, checked: true, balance: 1400 })).toMatchObject({ unseen: false, done: true });
    const listed = [...o.txns, ...both(400)];
    expect(lastBills({ ...o, txns: listed, checked: null, balance: 1400 })).toMatchObject({ unseen: false, moved: 1100.25, out: 475.25 });
    expect(lastBills({ ...o, txns: listed, checked: true, balance: 1400 })).toMatchObject({ moved: 1100.25, out: 0, done: true });
  });
  it('never asks to move out what the bills before payday need', () => {
    const l = at([pay(), ...both(300)]); // 575.25 still to move out
    expect(keepForBills(l, 900)).toMatchObject({ out: 575.25, done: false });
    expect(keepForBills(l, 420)).toMatchObject({ out: 420, done: false });
    expect(keepForBills(l, -50)).toMatchObject({ out: 0, done: true });
  });
  it('moved too much out, then back: only where it ended up matters', () => {
    const over = [pay(), ...both(1128.57)];
    expect(at(over)).toMatchObject({ moved: 371.68, left: 253.32, out: 0, done: false });
    expect(at([...over, t('spend', -253.32), t('bills', 253.32)])).toMatchObject({ moved: 625, left: 0, done: true });
  });
  it('a transfer whose other side hasn’t posted still counts', () => {
    expect(at([pay(), t('bills', -280, 'GOLDMAN SACHS', 'savings')])).toMatchObject({ out: 595.25 });
  });
  it('what actually happened: the part left there went to bills', () => {
    const txns = [pay(), ...both(280, 'sav'), ...both(595.25), t('bills', 1400, 'PAYROLL DEPOSIT', 'paycheck', '2027-01-13'), t('bills', -700, 'TRANSFER', 'transfer', '2027-01-13')];
    const a = actualSplit({ txns, payday: '2027-01-01', nextPayday: '2027-01-15', billsAccountId: 'bills', savingsAccountId: 'sav', net: 1500.25 });
    expect(a).toMatchObject({ bills: 625, savings: 280, you: 595.25 });
  });
  it('the amount for the next check stays put the whole time', () => {
    // $1,658.40 is what the account holds once everything is where it goes
    for (const moved of [0, 280, 875.25, 1128.57]) {
      const l = at([pay(), ...(moved ? both(moved) : [])]);
      expect(plan(1658.4 + 875.25 - moved, { incoming: l.left - l.out }).perCheck, `${moved}`).toBe(662.31);
    }
  });
});

describe('why it changed', () => {
  const c = (from: number, to: number, reasons: string[]): Change => ({ id: `${from}|${to}`, key: 'bills', date: '2027-01-01', payday: '2027-01-15', from, to, reasons });
  it('joins a day’s moves into one, and drops what’s no longer so', () => {
    const was = c(625, 665, ['Gift is all paid off', 'Bills went from $1,900.00 to $850.00', 'Bills went from $850.00 to $230.00', 'the top-up is finished']);
    const { put } = mergeChanges([was], [c(665, 630, ['Bills went from $230.00 to $1,658.40'])]);
    expect(put[0]).toMatchObject({ from: 625, to: 630, reasons: ['Gift is all paid off', 'Bills went from $1,900.00 to $1,658.40'] });
  });
});
