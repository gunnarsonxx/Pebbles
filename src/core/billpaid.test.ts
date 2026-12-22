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
