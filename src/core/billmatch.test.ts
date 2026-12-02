import { describe, expect, it } from 'vitest';
import { matchesBill } from './analytics';
import type { Bill, Transaction } from './types';

const bill = (x: Partial<Bill>): Bill => ({ id: 'b', name: 'Rent', amount: 1000, category: 'housing', frequency: 'monthly', dueDay: 1, active: true, ...x }) as Bill;
const txn = (description: string, amount: number, category = 'transfer'): Transaction => ({ id: 't', accountId: 'a', date: '2026-11-30', description, amount, category }) as Transaction;

describe('is this payment the bill?', () => {
  it('rent sent to your roommate by Venmo counts, at about what you send', () => {
    const rent = bill({ toRoommate: true });
    expect(matchesBill(txn('Venmo', -876), rent, 875.96)).toBe(true);
    expect(matchesBill(txn('VENMO PAYMENT 1234', -876, 'housing'), rent, 875.96)).toBe(true);
    expect(matchesBill(txn('Venmo', -40), rent, 875.96)).toBe(false); // a different Venmo
  });
  it('any bill: about the right amount in its category', () => {
    const net = bill({ name: 'Internet', category: 'phone_internet', amount: 106.78 });
    expect(matchesBill(txn('COMCAST CABLE', -106.78, 'phone_internet'), net, 106.78)).toBe(true);
    expect(matchesBill(txn('COMCAST CABLE', -106.78, 'shopping'), net, 106.78)).toBe(false);
  });
  it('still matches by name, with or without an amount', () => {
    expect(matchesBill(txn('RENT PAYMENT', -500), bill({}))).toBe(true);
    expect(matchesBill(txn('Venmo', -876), bill({ toRoommate: true }))).toBe(false); // no amount to compare
  });
});
