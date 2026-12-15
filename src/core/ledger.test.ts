import { describe, expect, it } from 'vitest';
import { billsLedger } from './coverage';
import type { Bill } from './types';

const bill = (id: string, amount: number, dueDay: number): Bill => ({
  id,
  name: id,
  amount,
  dueDay,
  dueMonth: null,
  anchorDate: null,
  frequency: 'monthly',
  category: 'utilities',
  autopay: true,
  active: true,
  matchPattern: '',
});

describe('the Bills account, paycheck by paycheck', () => {
  it('replays the example: $705 every check starting from $1.46 on Dec 4', () => {
    const bills = [
      bill('Rent (after roommate share)', 875.95, 1),
      bill('Amazon Prime', 16.22, 2),
      bill('Crunchyroll', 10.8, 9),
      bill('Insurance', 166.83, 13),
      bill('Internet', 106.78, 14),
      bill('Late-December bills', 171.67, 26),
    ];
    const l = billsLedger({ balance: 1.46, bills, txns: [], today: '2026-12-03', paydays: ['2026-12-04', '2026-12-18', '2027-01-01', '2027-01-15'], mode: 'even', perCheck: 705, fixed: true });
    // Dec 4: 1.46 + 705 − 284.41 = 422.05
    expect(l[0]).toMatchObject({ before: 1.46, deposit: 705, paid: 284.41, after: 422.05 });
    // Dec 18: the deposit that's easy to miss: 422.05 + 705 − 171.67 = 955.38
    expect(l[1]).toMatchObject({ before: 422.05, deposit: 705, paid: 171.67, after: 955.38 });
    // Jan 1: 955.38 + 705 − rent 875.95 − 300.63 = 483.80, never below zero
    expect(l[2]).toMatchObject({ before: 955.38, deposit: 705, paid: 1176.58, after: 483.8 });
    expect(l[2].lowest).toBeGreaterThan(0);
  });

  it('works the amount out again each payday, so a growing buffer brings it down', async () => {
    const { steadyBillsPlan } = await import('./coverage');
    const bills = [bill('Rent', 875.95, 1), bill('Prime', 16.22, 2), bill('Crunchyroll', 10.8, 9), bill('Insurance', 166.83, 13), bill('Internet', 106.78, 14), bill('Other', 171.67, 26)];
    const paydays = Array.from({ length: 30 }, (_, k) => new Date(Date.UTC(2026, 11, 4) + k * 14 * 86_400_000).toISOString().slice(0, 10));
    const st = steadyBillsPlan({ balance: 1.46, bills, txns: [], today: '2026-12-03', paydays });
    const l = billsLedger({ balance: 1.46, bills, txns: [], today: '2026-12-03', paydays, mode: 'even', perCheck: st.perCheck });
    expect(l[0].deposit).toBe(st.perCheck);
    for (const c of l) expect(c.lowest).toBeGreaterThanOrEqual(0);
    // later checks never need more than the first, and the buffer doesn't keep piling up
    expect(Math.max(...l.map((c) => c.deposit))).toBeLessThanOrEqual(st.perCheck);
    expect(l[l.length - 1].after).toBeLessThan(l.reduce((t, c) => t + c.deposit, 0) - l.reduce((t, c) => t + c.paid, 0) + 1.46 + 1);
    // the steady amount is the year's bills per check, rounded up to $5; anything more is catch-up
    expect(st.base).toBe(Math.ceil(st.average / 5) * 5);
    expect(st.perCheck).toBe(st.base + (st.catchUp?.perCheck ?? 0));
  });
});

const addDay = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

describe('same every check stays the same', () => {
  const bills = [bill('Rent', 875.95, 1), bill('Prime', 16.22, 2), bill('Crunchyroll', 10.8, 9), bill('Insurance', 166.83, 13), bill('Internet', 106.78, 14), bill('Other', 171.67, 26)];
  const paydays = Array.from({ length: 30 }, (_, k) => new Date(Date.UTC(2026, 11, 18) + k * 14 * 86_400_000).toISOString().slice(0, 10));
  const plan = async (balance: number) => (await import('./coverage')).steadyBillsPlan({ balance, bills, txns: [], today: '2026-12-15', paydays });

  it('money taken out of the Bills account doesn’t move the steady amount, only adds a catch-up', async () => {
    const need = (await plan(0)).shouldHave;
    const full = await plan(need + 100);
    const after = await plan(need - 100); // $200 used for something else
    const afterMore = await plan(need - 180); // and $80 more
    expect(after.base).toBe(full.base);
    expect(afterMore.base).toBe(full.base);
    expect(full.catchUp).toBeNull();
    expect(after.catchUp).not.toBeNull();
    // the catch-up puts back at least what's missing, over its checks
    expect(after.catchUp!.perCheck * after.catchUp!.checks).toBeGreaterThanOrEqual(after.catchUp!.total);
  });
  it('with the catch-up, every bill still clears with the cushion', async () => {
    const { billsLedger } = await import('./coverage');
    const low = (await plan(0)).shouldHave - 400;
    const st = await plan(low);
    const l = billsLedger({ balance: low, bills, txns: [], today: '2026-12-15', paydays, mode: 'even', perCheck: st.perCheck, steady: st });
    for (const c of l) expect(c.lowest).toBeGreaterThanOrEqual(0);
    // following the plan, the amount doesn't wobble from check to check: never more than the first check, never below the steady amount
    for (const c of l) {
      expect(c.deposit).toBeLessThanOrEqual(st.perCheck);
      expect(c.deposit).toBeGreaterThanOrEqual(st.base);
    }
    // the top-up is the same every check until it's done, then it's the steady amount
    const k = st.catchUp!.checks;
    expect(new Set(l.slice(0, Math.min(k, l.length)).map((c) => c.deposit)).size).toBe(1);
    if (k < l.length) expect(new Set(l.slice(k).map((c) => c.deposit))).toEqual(new Set([st.base]));
  });
  it('a payday later, following the plan, Pebbles keeps the same top-up', async () => {
    const { steadyBillsPlan, billsLedger: ledger } = await import('./coverage');
    const low = (await plan(0)).shouldHave - 400;
    const st = await plan(low);
    const l = ledger({ balance: low, bills, txns: [], today: '2026-12-15', paydays, mode: 'even', perCheck: st.perCheck, steady: st });
    // the day after the first payday, with what the account would hold then
    const next = steadyBillsPlan({
      balance: l[0].after,
      bills,
      txns: [],
      today: addDay(paydays[1], -1),
      paydays: paydays.slice(1),
      prior: { perCheck: st.catchUp!.perCheck, checks: st.catchUp!.checks - 1, base: st.base },
    });
    expect(next.base).toBe(st.base);
    if (st.catchUp!.checks > 1) expect(next.catchUp?.perCheck).toBe(st.catchUp!.perCheck);
  });
  it('the shortfall is explained: now + paychecks − bills to the tightest point, and the gap to the cushion', async () => {
    const low = (await plan(0)).shouldHave - 300;
    const st = await plan(low);
    const w = st.shortWhy!;
    expect(w.date).toBe(st.bufferFor);
    expect(w.landsAt).toBeCloseTo(w.start + w.deposits - w.billsTotal, 2);
    // short = cushion − where it lands, the same number as the top-up's total
    expect(st.cushion - w.landsAt).toBeCloseTo(st.catchUp!.total, 1);
    // month by month ends where the total does
    expect(w.months[w.months.length - 1].end).toBeCloseTo(w.landsAt, 1);
  });
  it('a bill amount changing is what moves the steady amount', async () => {
    const { steadyBillsPlan } = await import('./coverage');
    const a = steadyBillsPlan({ balance: 1100, bills, txns: [], today: '2026-12-15', paydays });
    const b = steadyBillsPlan({ balance: 1100, bills: [...bills, bill('Gym', 60, 20)], txns: [], today: '2026-12-15', paydays });
    expect(b.base).toBeGreaterThan(a.base);
  });
  it('ahead: no catch-up, and it says by how much', async () => {
    const st = await plan(2500);
    expect(st.catchUp).toBeNull();
    expect(st.ahead).toBeGreaterThan(0);
    expect(st.perCheck).toBe(st.base);
  });
});
