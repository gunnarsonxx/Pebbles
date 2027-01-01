import { describe, expect, it } from 'vitest';
import { summarizeMonth } from './analytics';
import { categorize } from './categories';
import { monthLines, spendTxns } from './spendview';
import type { Account, Bill, PaySettings, Transaction } from './types';

const pay = { periodAnchor: '2026-12-13', paydayOffset: 6 } as PaySettings; // paydays Dec 4, Dec 18, Jan 1, ...
const accounts = [
  { id: 'bills', type: 'checking' },
  { id: 'spend', type: 'checking' },
  { id: 'save', type: 'savings' },
] as Account[];
const rent = { id: 'rent', name: 'Rent', amount: 900, dueDay: 1, frequency: 'monthly', category: 'housing', active: true, toRoommate: true, matchPattern: '' } as Bill;
let n = 0;
const t = (date: string, amount: number, description: string, category: string, accountId = 'bills', x: Partial<Transaction> = {}) =>
  ({ id: `t${n++}`, date, amount, description, merchant: description, category, accountId, importId: null, excluded: false, note: '', ...x }) as Transaction;
const view = (txns: Transaction[], paychecks: any[] = []) => spendTxns({ txns, accounts, bills: [rent], pay, paychecks });

describe('Money In and Money Out', () => {
  it('a Jan 1 check that lands Dec 31 is January’s money, whatever the bank called it', () => {
    const txns = [t('2026-12-04', 1400, 'ACME HEALTH 11', 'paycheck'), t('2026-12-18', 1450, 'ACME HEALTH 12', 'transfer'), t('2026-12-31', 1500.25, 'ACH CREDIT 99', 'transfer')];
    const v = view(txns, [{ payday: '2027-01-01', actualNet: 1500.25 }]);
    expect(summarizeMonth(v, '2026-12').income).toBe(2850);
    expect(summarizeMonth(v, '2027-01').income).toBe(1500.25);
    expect(v[0].bankDate).toBe('2026-12-31');
    expect(txns[2].category).toBe('transfer'); // the saved one isn't touched
  });

  it('rent sent by Venmo counts as rent in the month it was due, even if the bank calls it a transfer', () => {
    const v = view([t('2026-11-30', -800, 'VENMO TRANSFER', 'fees'), t('2027-01-03', -780, 'VENMO PAYMENT', 'transfer'), t('2026-12-09', -20, 'VENMO PAYMENT', 'p2p')]);
    expect(summarizeMonth(v, '2026-11').spending).toBe(0);
    expect(summarizeMonth(v, '2026-12').byCategory).toEqual({ housing: 800, p2p: 20 });
    expect(summarizeMonth(v, '2027-01').byGroup.bills).toBe(780);
  });

  it('moving money between your own accounts is neither in nor out', () => {
    const v = view([
      t('2026-12-05', -400, 'WEB XFER', 'uncategorized'),
      t('2026-12-06', 400, 'DEPOSIT', 'income_other', 'spend'),
      t('2026-12-07', -200, 'ACH', 'transfer', 'spend'),
      t('2026-12-09', 200, 'DEPOSIT', 'income_other', 'save'),
      t('2026-12-20', -50, 'WITHDRAWAL', 'uncategorized', 'save'),
      t('2026-12-21', 50, 'ACH', 'income_other', 'spend'),
      t('2026-12-30', 3.1, 'INTEREST PAID', 'income_other', 'save'),
    ]);
    expect(summarizeMonth(v, '2026-12')).toMatchObject({ income: 3.1, spending: 0, saved: 150 });
  });

  it('a purchase is never taken for a move, and the lines add up to the totals', () => {
    const v = view([t('2026-12-05', -60, 'KING SOOPERS', 'groceries'), t('2026-12-06', 60, 'DEPOSIT', 'income_other', 'spend'), t('2026-12-08', 10, 'TARGET', 'shopping')]);
    const s = summarizeMonth(v, '2026-12');
    const l = monthLines(v, '2026-12');
    expect([s.income, s.spending]).toEqual([60, 50]);
    expect(l.in.reduce((x, y) => x + y.amount, 0)).toBe(60);
    expect(l.out.reduce((x, y) => x - y.amount, 0)).toBe(50);
  });

  it('a transfer isn’t a bank fee', () => {
    expect(categorize('VENMO TRANSFER', -20)).toBe('p2p');
    expect(categorize('NSF CHARGE', -20)).toBe('fees');
  });
});
