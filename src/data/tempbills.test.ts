import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from './store';
import { computeData } from './useData';
import { defaultSettings } from '../core/defaults';
import { today } from '../core/dates';
import { billPaid } from '../core/coverage';
import { duePrompts, nextPromptTime } from '../core/billPrompt';
import { roommateTransfer } from '../core/budget';
import { debtPlan } from '../core/debt';
import type { Bill, Transaction } from '../core/types';

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T15:00:00') });
  await store.init();
});
afterAll(() => vi.useRealTimers());

const bill = (id: string, amount: number, dueDay: number, extra: Partial<Bill> = {}) =>
  ({ id, name: id, amount, dueDay, dueMonth: null, anchorDate: null, frequency: 'monthly', category: 'subscriptions', autopay: true, active: true, matchPattern: '', ...extra }) as Bill;
const txn = (id: string, date: string, description: string, amount: number) =>
  ({ id, date, description, amount, category: 'shopping', accountId: 'sp', merchant: description }) as unknown as Transaction;

const usual = [
  bill('Rent', 875.95, 1, { category: 'housing', toRoommate: true, sendDaysLate: 3 }),
  bill('Internet', 106, 14, { category: 'phone_internet', yourSharePct: 50, fromRent: true }),
  bill('Lemonade', 9, 12, { category: 'insurance' }),
  bill('Lemonade ', 14, 28, { category: 'insurance' }),
];
// four payments of $60: Nov 6, Nov 20, Dec 4, Dec 18
const plan = { first: '2026-11-06', count: 4 };
const p4 = (extra: Partial<Bill> = {}) => bill('p4', 60, 6, { name: 'Etsy', frequency: 'biweekly', anchorDate: plan.first, installments: plan, matchPattern: 'PAY IN 4', ...extra });

const modes = {
  steady: { billsAccountId: 'bills', billsMode: 'even' },
  'by due date': { billsAccountId: 'bills', billsMode: 'due_dates' },
  'no bills account': { billsAccountId: null, billsMode: 'even' },
} as const;
const kinds: Record<string, Partial<Bill>> = {
  plain: {},
  'split, out of rent': { yourSharePct: 50, fromRent: true },
  'paid to the roommate': { toRoommate: true },
  'marked Already Paid': { paidThrough: '2026-12-18' },
  'asks for its amount': { amountReminder: { day: 1, time: '10:00' } },
  'a phone, monthly': { frequency: 'monthly', installments: { first: '2026-08-20', count: 4 }, category: 'phone_internet' },
  'moving costs': { category: 'housing' },
};

const load = async (mode: keyof typeof modes, extra: Bill[]) => {
  for (const c of ['bills', 'transactions', 'accounts', 'goals', 'contributions'] as const)
    await store.remove(
      c,
      store.list(c).map((x) => x.id),
    );
  const base = defaultSettings();
  await store.put('settings', { ...base, onboarded: true, budget: { ...base.budget, ...modes[mode] } as never });
  const acct = (id: string, name: string, balance: number, type = 'checking') => ({ id, name, type, balance, balanceDate: today(), available: balance }) as never;
  await store.putMany('accounts', [acct('bills', 'USAA Bills', 300), acct('sp', 'USAA Spending', 212)]);
  await store.putMany('goals', [
    {
      id: 'g',
      name: 'Trip',
      target: 1000,
      targetDate: '2027-05-13',
      mustHit: true,
      priority: 2,
      isEmergency: false,
      createdAt: 0,
      completedAt: null,
      archived: false,
      note: '',
      image: null,
      gem: 'jade',
    },
  ] as never[]);
  await store.putMany('bills', [...usual, ...extra]);
};
// every number the plan, top-up, accounts and goal dates come from
const numbers = () => {
  const d = computeData(store.version, today());
  const b = d.coverage.bills;
  return JSON.parse(
    JSON.stringify({
      plan: { ...d.plan, billsDue: d.plan.billsDue.map((x) => [x.bill.id, x.date, x.amount]) },
      steady: b?.steady ? { ...b.steady, perBill: b.steady.perBill.filter((x) => x.perYear > 0) } : null,
      need: b && { shortNow: b.shortNow, topUp: b.topUp, bills: b.bills.map((x) => [x.bill.id, x.date, x.amount, x.paid]) },
      spending: d.coverage.spending,
      ledger: ['2027-01', '2027-02', '2027-03', '2027-09'].flatMap((m) => d.lookAhead(m)).map((x) => ({ ...x, period: null })),
      checks: d.guidelineChecks,
      insights: d.insights.filter((i) => /insurance|phone|bill/i.test(i.id)).map((i) => [i.id, i.body, i.monthlyImpact]),
      forecast: [...d.forecast.byGoal],
      balance: d.forecast.series.at(-1),
      emergency: d.emergency,
      tight: d.tight,
      home: d.home,
    }),
  );
};

describe('a finished Pay in 4 changes nothing', () => {
  for (const mode of Object.keys(modes) as (keyof typeof modes)[])
    for (const [kind, extra] of Object.entries(kinds))
      it(`${mode}, ${kind}`, async () => {
        // (a split one's December payments still come off January 1st's rent, sent by the 4th: checked below)
        for (const day of ['2026-12-19', '2026-12-24', '2027-01-02', '2027-01-05', '2027-02-05', '2027-08-15'].slice(extra.fromRent ? 4 : 0)) {
          vi.setSystemTime(new Date(`${day}T15:00:00`));
          await load(mode, []);
          const without = numbers();
          await load(mode, [p4(extra)]);
          expect(numbers(), day).toEqual(without);
          const d = computeData(store.version, today());
          expect(duePrompts(d.bills, new Date())).toEqual([]);
          expect(d.bills.map((b) => nextPromptTime(b, new Date())).filter(Boolean)).toEqual([]);
        }
      });
});

it('split and out of rent: the roommate’s half of December’s payments comes off January 1st’s rent once, then never again', () => {
  const bills = [...usual, p4({ yourSharePct: 50, fromRent: true })];
  const send = (due: string) => roommateTransfer(bills, due)!.send;
  const usually = roommateTransfer(usual, '2027-01-01')!.send;
  expect(send('2027-01-01')).toBe(usually - 60);
  expect(send('2027-02-01')).toBe(usually);
  expect(roommateTransfer(bills)!.send).toBe(roommateTransfer(usual)!.send);
});

it('a debt whose payment plan has ended goes back to being paid from your checks', () => {
  const debt = { id: 'd', name: 'Card', kind: 'card', balance: 500, balanceDate: '2026-12-01', apr: 0, minPayment: 26, billId: 'p4', createdAt: 0 } as never;
  const min = (payday: string) => debtPlan([debt], [], { extraPerCheck: 0, order: 'small' }, payday, [p4()]).minimums;
  expect(min('2026-12-18')).toBe(0);
  expect(min('2027-01-01')).toBe(12);
});

describe('while it’s still going', () => {
  beforeEach(() => vi.setSystemTime(new Date('2026-12-02T15:00:00')));
  it('only the payments left are planned for, and then it stops', async () => {
    await load('steady', [p4()]);
    const st = computeData(store.version, today()).coverage.bills!.steady!;
    const all = [...st.startBills, ...st.cycles.flatMap((c) => c.bills)].filter((x) => x.name === 'Etsy').map((x) => x.date);
    expect(all).toEqual(['2026-12-04', '2026-12-18']);
  });
  it('the last payment taken early is gone from every number the same day', async () => {
    vi.setSystemTime(new Date('2026-12-17T15:00:00'));
    await load('steady', []);
    const without = numbers();
    await load('steady', [p4({ paidThrough: '2026-12-18' })]);
    const w = numbers();
    expect(w.steady.base).toBe(without.steady.base);
    expect(w.steady.perCheck).toBe(without.steady.perCheck);
    expect(w.steady.shouldHave).toBe(without.steady.shouldHave);
    expect(w.plan.savings).toBe(without.plan.savings);
  });
});

it('a finished plan never claims a new plan’s payment', () => {
  const old = p4();
  const fresh = p4({ id: 'new', name: 'Shoes', amount: 61, installments: { first: '2027-01-08', count: 4 } });
  // $60 even: closer to the old plan's amount, but the old one ended three weeks ago
  const t = [txn('t', '2027-01-08', 'PAYPAL PAY IN 4', -60)];
  expect(billPaid(fresh, '2027-01-08', t, '2027-01-09', [old, fresh])).toBe(true);
  // while both are going, each still gets its own
  const both = p4({ installments: { first: '2026-12-25', count: 4 } });
  expect(billPaid(fresh, '2027-01-08', t, '2027-01-09', [both, fresh])).toBe(false);
});
