import { describe, expect, it } from 'vitest';
import { detectRecurring, matchesBill } from './analytics';
import { keepTracking, showsUpIn } from './billnames';
import { billPaid } from './coverage';
import type { Bill, Transaction } from './types';

const bill = (id: string, name: string, amount: number, extra: Partial<Bill> = {}) =>
  ({ id, name, amount, dueDay: 12, dueMonth: null, anchorDate: null, frequency: 'monthly', category: 'subscriptions', autopay: true, active: true, matchPattern: '', ...extra }) as Bill;
const txn = (id: string, date: string, description: string, amount: number) => ({ id, date, description, amount, category: 'other', accountId: 'a' }) as unknown as Transaction;

describe('renaming a bill', () => {
  const anime = bill('c', 'Crunchyroll Premium Membership', 10);
  const paid = [txn('1', '2026-12-11', 'CRUNCHYROLL PREMIUM MEMBERSHIP 415-555', -11.99), txn('2', '2026-11-12', 'CRUNCHYROLL PREMIUM MEMBERSHIP 415-555', -10)];
  it('keeps finding its payments, whatever you call it', () => {
    for (const name of ['Crunchyroll', 'Anime']) {
      const b = keepTracking(anime, { ...anime, name }, paid);
      expect(b.name).toBe(name);
      expect(b.matchPattern).toBe('Crunchyroll Premium Membership');
      expect(billPaid(b, '2026-12-12', paid, '2026-12-13', [b])).toBe(true);
      expect(matchesBill(paid[0], b)).toBe(true);
      expect(detectRecurring(paid, [b], '2026-12-13', { thorough: true })).toEqual([]);
      // and again: a second rename changes nothing about its tracking
      expect(keepTracking(b, { ...b, name: 'Shows' }, paid).matchPattern).toBe('Crunchyroll Premium Membership');
    }
    // without it, the new name alone would have lost the payment
    expect(billPaid({ ...anime, name: 'Anime' }, '2026-12-12', paid, '2026-12-13', [])).toBe(false);
  });
  it('two bills from one company still each get their own charge', () => {
    const small = bill('l1', 'Lemonade', 9);
    const big = bill('l2', 'Lemonade', 14);
    const t = [txn('1', '2026-12-11', 'LEMONADE INSURANCE', -14)];
    const a = keepTracking(small, { ...small, name: 'Renters' }, t);
    const b = keepTracking(big, { ...big, name: 'Pet Insurance' }, t);
    expect(billPaid(b, '2026-12-12', t, '2026-12-13', [a, b])).toBe(true);
    expect(billPaid(a, '2026-12-12', t, '2026-12-13', [a, b])).toBe(false);
  });
  it('before its first payment, both names are looked for; what you typed for statements is never changed', () => {
    const b = keepTracking(anime, { ...anime, name: 'Anime' }, []);
    expect(showsUpIn(b, 'CRUNCHYROLL PREMIUM MEMBERSHIP')).toBe(true);
    expect(showsUpIn(b, 'ANIME CO')).toBe(true);
    const typed = { ...anime, matchPattern: 'CRUNCHY' };
    expect(keepTracking(typed, { ...typed, name: 'Anime' }, paid).matchPattern).toBe('CRUNCHY');
    expect(showsUpIn(bill('x', 'X', 1, { matchPattern: 'ACME, INC' }), 'INCOME TAX')).toBe(false);
  });
});
