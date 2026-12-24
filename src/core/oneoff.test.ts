import { describe, expect, it } from 'vitest';
import { billsDueBetween, monthlyBillsTotal, roommateTransfer } from './budget';
import { billPaid, cashAmount, steadyBillsPlan } from './coverage';
import { amountDue } from './billPrompt';
import type { Bill, Transaction } from './types';

const bill = (id: string, amount: number, dueDay: number, extra: Partial<Bill> = {}): Bill => ({
  id,
  name: id,
  amount,
  dueDay,
  dueMonth: null,
  anchorDate: null,
  frequency: 'monthly',
  category: 'utilities',
  autopay: false,
  active: true,
  matchPattern: '',
  ...extra,
});
const tx = (date: string, amount: number, description: string): Transaction =>
  ({ id: date, accountId: 'b', date, description, merchant: '', amount, category: 'utilities', importId: null, excluded: false, note: '' }) as Transaction;
const today = '2026-12-24';
const paydays = Array.from({ length: 30 }, (_, k) => new Date(Date.UTC(2027, 0, 1) + k * 14 * 86_400_000).toISOString().slice(0, 10));
const once = { due: '2026-12-28', amount: 263, set: today };
const rent = bill('Rent', 900, 1, { category: 'housing', toRoommate: true });
const util = bill('Utilities', 130, 28);

describe('one unusual bill', () => {
  it('costs its own amount on its date and the usual amount after', () => {
    const b = { ...util, oneOff: once };
    expect(billsDueBetween([b], today, '2027-03-01').map((x) => x.amount)).toEqual([263, 130, 130]);
    expect(monthlyBillsTotal([b])).toBe(130);
  });
  it('leaves the steady amount per check alone, but is still paid for', () => {
    const args = { balance: 2000, txns: [], today, paydays };
    const plain = steadyBillsPlan({ ...args, bills: [rent, util] });
    const odd = steadyBillsPlan({ ...args, bills: [rent, { ...util, oneOff: once }] });
    expect(odd.base).toBe(plain.base);
    expect(odd.yearBills).toBe(plain.yearBills);
    expect(odd.startBills.find((x) => x.name === 'Utilities')?.amount).toBe(263);
    expect(steadyBillsPlan({ ...args, bills: [rent, { ...util, amount: 263 }] }).base).toBeGreaterThan(plain.base);
  });
  it('the roommate’s half of it comes off the next rent only', () => {
    const list = [rent, { ...util, yourSharePct: 50, fromRent: true, oneOff: once }];
    expect(cashAmount(rent, list, '2027-01-01')).toBe(768.5);
    expect(cashAmount(rent, list, '2027-02-01')).toBe(835);
    expect(roommateTransfer(list)?.send).toBe(835);
  });
  it('is recognized when it’s paid, with or without the name', () => {
    const b = { ...util, oneOff: once };
    expect(billPaid(b, '2026-12-28', [tx('2026-12-23', -263, 'CITY AUTOPAY')], today, [b])).toBe(true);
    expect(billPaid(b, '2027-01-28', [tx('2026-12-23', -263, 'CITY AUTOPAY')], today, [b])).toBe(false);
  });
  it('a new amount goes to the next unpaid bill, or the one the bank’s charge was for', () => {
    expect(amountDue(util, [], [util], today)).toBe('2026-12-28');
    expect(amountDue(util, [tx('2026-12-23', -130, 'UTILITIES')], [util], today)).toBe('2027-01-28');
    expect(amountDue(util, [], [util], '2026-12-30', '2026-12-29')).toBe('2026-12-28');
  });
});
