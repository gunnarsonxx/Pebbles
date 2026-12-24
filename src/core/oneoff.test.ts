import { describe, expect, it } from 'vitest';
import { billsDueBetween, monthlyBillsTotal, roommateTransfer, setOnce } from './budget';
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
const once = { due: '2026-12-28', amount: 263 };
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
  it('rent pays for the month before: July’s bills come off August 1st, never August’s', () => {
    const july = { ...util, yourSharePct: 50, fromRent: true, oneOff: { due: '2027-07-28', amount: 263 } };
    const list = [rent, july, bill('Internet', 100, 14, { yourSharePct: 50, fromRent: true })];
    expect(cashAmount(rent, list, '2027-07-01')).toBe(785);
    expect(cashAmount(rent, list, '2027-08-01')).toBe(718.5);
    expect(cashAmount(rent, list, '2027-09-01')).toBe(785);
    expect(roommateTransfer(list, '2027-08-01')?.month).toBe('2027-07');
    // a January amount leaves January 1st's rent alone
    const jan = [rent, { ...util, yourSharePct: 50, fromRent: true, oneOff: { due: '2027-01-28', amount: 263 } }];
    expect(cashAmount(rent, jan, '2027-01-01')).toBe(835);
    expect(cashAmount(rent, jan, '2027-02-01')).toBe(768.5);
  });
  it('entering January’s amount keeps December’s for January 1st’s rent', () => {
    let b: Bill = { ...util, yourSharePct: 50, fromRent: true };
    b = setOnce(setOnce(b, '2026-12-28', 263), '2027-01-28', 150);
    expect(cashAmount(rent, [rent, b], '2027-01-01')).toBe(768.5);
    expect(cashAmount(rent, [rent, b], '2027-02-01')).toBe(825);
    expect(cashAmount(rent, [rent, { ...b, dueDay: 20 }], '2027-01-01')).toBe(768.5); // due day moved
    expect(cashAmount(rent, [rent, setOnce(b, '2026-12-28', null)], '2027-01-01')).toBe(835);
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
  it('works for one payment of a temporary bill too', () => {
    const b = setOnce(bill('Etsy', 26.35, 7, { frequency: 'biweekly', installments: { first: '2026-12-21', count: 3 } }), '2027-01-04', 40);
    expect(billsDueBetween([b], '2026-12-21', '2027-03-01').map((x) => x.amount)).toEqual([26.35, 40, 26.35]);
  });
});
