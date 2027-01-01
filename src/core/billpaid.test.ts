import { describe, expect, it } from 'vitest';
import { billPaid, steadyBillsPlan } from './coverage';
import type { Bill, Transaction } from './types';

const bill = (id: string, amount: number, dueDay: number, extra: Partial<Bill> = {}): Bill => ({
  id,
  name: id,
  amount,
  dueDay,
  dueMonth: null,
  anchorDate: null,
  frequency: 'monthly',
  category: 'housing',
  autopay: false,
  active: true,
  matchPattern: '',
  ...extra,
});
const tx = (date: string, amount: number, description: string, category = 'housing'): Transaction =>
  ({ id: date + description, accountId: 'b', date, description, merchant: '', amount, category, importId: null, excluded: false, note: '' }) as Transaction;
const bills = [bill('Rent', 875.95, 1), bill('Insurance', 166.83, 13), bill('Internet', 106.78, 14), bill('Phone', 85, 22)];
const paydays = Array.from({ length: 30 }, (_, k) => new Date(Date.UTC(2026, 11, 25) + k * 14 * 86_400_000).toISOString().slice(0, 10));

describe('a bill taken out before its due date', () => {
  it('rent sent Dec 15 counts for Jan 1 (17 days early)', () => {
    expect(billPaid(bills[0], '2027-01-01', [tx('2026-12-15', -876, 'Venmo')], '2026-12-22', bills)).toBe(true);
  });
  it('but last month’s payment never counts for this month', () => {
    expect(billPaid(bills[0], '2027-01-01', [tx('2026-12-01', -876, 'Venmo')], '2026-12-22', bills)).toBe(false);
  });
  it('Already Paid marks it paid without a matching payment', () => {
    expect(billPaid({ ...bills[0], paidThrough: '2027-01-01' }, '2027-01-01', [], '2026-12-22', bills)).toBe(true);
    expect(billPaid({ ...bills[0], paidThrough: '2027-01-01' }, '2027-02-01', [], '2026-12-22', bills)).toBe(false);
  });
  it('paying rent early doesn’t make a top-up: the money left and the bill is gone', () => {
    const need = steadyBillsPlan({ balance: 0, bills, txns: [], today: '2026-12-22', paydays }).shouldHave;
    // rent left the account early, so the balance is lower by rent
    const early = steadyBillsPlan({ balance: need - 875.95, bills, txns: [tx('2026-12-15', -875.95, 'Venmo')], today: '2026-12-22', paydays });
    expect(early.catchUp).toBeNull();
    const marked = steadyBillsPlan({ balance: need - 875.95, bills: bills.map((b) => (b.id === 'Rent' ? { ...b, paidThrough: '2027-01-01' } : b)), txns: [], today: '2026-12-22', paydays });
    expect(marked.catchUp).toBeNull();
  });
});

describe('the top-up never takes most of a check', () => {
  it('a big shortfall is spread at most $140 a check, and every bill still clears', () => {
    const need = steadyBillsPlan({ balance: 0, bills, txns: [], today: '2026-12-22', paydays }).shouldHave;
    const st = steadyBillsPlan({ balance: need - 900, bills, txns: [], today: '2026-12-22', paydays, maxTopUp: 140 });
    expect(st.catchUp!.perCheck).toBeLessThanOrEqual(140);
    expect(st.perCheck - st.base).toBeLessThanOrEqual(140);
    if (!st.stillShort) for (const c of st.cycles) expect(c.lowest).toBeGreaterThanOrEqual(-0.5);
  });
  it('when a bill comes before a capped top-up can catch up, it says how much to move in', () => {
    // nothing in the account, rent due right after the first check
    const st = steadyBillsPlan({ balance: 0, bills, txns: [], today: '2026-12-22', paydays, maxTopUp: 50 });
    expect(st.catchUp!.perCheck).toBeLessThanOrEqual(50);
    expect(st.stillShort?.name).toBe('Rent');
    expect(st.stillShort!.amount).toBeGreaterThan(0);
  });
});

describe('it doesn’t mark a bill paid by someone else’s charge', () => {
  const subs = (id: string, amount: number, day: number, extra: Partial<Bill> = {}) => bill(id, amount, day, { category: 'subscriptions', ...extra });
  const all = [
    subs('Discord', 9.99, 24),
    subs('Spotify', 11.99, 10),
    subs('Lemonade Renters', 12.5, 20, { matchPattern: 'LEMONADE', category: 'insurance' }),
    subs('Lemonade Pet', 31.2, 20, { matchPattern: 'LEMONADE', category: 'insurance' }),
  ];
  const discord = all[0];
  const renters = all[2];
  const pet = all[3];
  it('Discord last paid Nov 24 isn’t paid for Dec 24 by another subscription that costs about the same', () => {
    const txns = [tx('2026-11-24', -9.99, 'DISCORD* NITRO', 'subscriptions'), tx('2026-12-10', -10.8, 'CRUNCHYROLL', 'subscriptions'), tx('2026-12-10', -11.99, 'SPOTIFY', 'subscriptions')];
    expect(billPaid(discord, '2026-12-24', txns, '2026-12-22', all)).toBe(false);
  });
  it('two Lemonade bills: one charge pays the one it matches by amount, not both', () => {
    const txns = [tx('2026-12-19', -12.5, 'LEMONADE INSURANCE', 'insurance')];
    expect(billPaid(renters, '2026-12-20', txns, '2026-12-22', all)).toBe(true);
    expect(billPaid(pet, '2026-12-20', txns, '2026-12-22', all)).toBe(false);
    const both = [...txns, tx('2026-12-19', -31.2, 'LEMONADE INSURANCE', 'insurance')];
    expect(billPaid(pet, '2026-12-20', both, '2026-12-22', all)).toBe(true);
  });
  it('Not Paid overrides a payment Pebbles thought was it', () => {
    const txns = [tx('2026-12-19', -12.5, 'LEMONADE INSURANCE', 'insurance')];
    expect(billPaid({ ...renters, notPaidFor: '2026-12-20' }, '2026-12-20', txns, '2026-12-22', all)).toBe(false);
  });
  it('rent by Venmo still counts', () => {
    const r = bill('Rent', 875.95, 1, { toRoommate: true });
    expect(billPaid(r, '2027-01-01', [tx('2026-12-20', -876, 'VENMO PAYMENT', 'transfer')], '2026-12-22', [r, ...all])).toBe(true);
  });
});
