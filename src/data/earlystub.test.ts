import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from './store';
import { computeData } from './useData';
import { applyPaystub } from './groceryActions';
import { setSavingsOverride } from './actions';
import { runAutopilot } from './autopilot';
import { defaultSettings } from '../core/defaults';
import { addDays, today } from '../core/dates';
import type { Bill } from '../core/types';

const on = (day: string) => vi.setSystemTime(new Date(`${day}T15:00:00`));
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T15:00:00') });
  await store.init();
});
afterAll(() => vi.useRealTimers());

const data = () => computeData(store.version, today());
const bill = (id: string, amount: number, dueDay: number) =>
  ({ id, name: id, amount, dueDay, dueMonth: null, anchorDate: null, frequency: 'monthly', category: 'subscriptions', autopay: true, active: true, matchPattern: '' }) as Bill;
let payday = '';
let start = '';
const NET = 1412.37;
const upload = () =>
  applyPaystub(
    { payDate: payday, periodStart: start, periodEnd: addDays(start, 13), gross: 1800, net: NET, lines: [], hours: [{ label: 'Regular', hours: 80, rate: 22.5, amount: 1800 }], ytdGross: null },
    { applyDeductions: false, recordPaycheck: true, updateBaseRate: null },
  );

beforeEach(async () => {
  on('2026-12-30');
  for (const c of ['bills', 'transactions', 'accounts', 'goals', 'contributions', 'paychecks', 'paystubs', 'moves'] as const)
    await store.remove(
      c,
      store.list(c).map((x) => x.id),
    );
  const base = defaultSettings();
  // paid every other Friday: Dec 18, Jan 1, Jan 15
  await store.put('settings', { ...base, onboarded: true, budget: { ...base.budget, billsAccountId: 'bills', billsMode: 'even', billsTopUp: null } } as never);
  const p = data().upcoming.period;
  const shift = Math.round((Date.parse('2027-01-01') - Date.parse(p.payday)) / 86_400_000);
  const anchor = addDays(base.pay.periodAnchor, shift);
  await store.put('settings', { ...store.get('settings', 'settings')!, pay: { ...base.pay, periodAnchor: anchor } } as never);
  const acct = (id: string, name: string, balance: number, type = 'checking') => ({ id, name, type, balance, balanceDate: today(), available: balance }) as never;
  await store.putMany('accounts', [acct('bills', 'USAA Bills', 900), acct('sp', 'USAA Spending', 212)]);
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
  await store.putMany('bills', [bill('Rent', 875.95, 1), bill('Internet', 106, 14)]);
  payday = data().upcoming.period.payday;
  start = data().upcoming.period.start;
  expect(payday).toBe('2027-01-01');
});

describe('a pay stub uploaded before payday', () => {
  it('sets the amount, and everything else stays on that check', async () => {
    const before = data();
    await upload();
    const d = data();
    expect(d.upcoming.period.payday).toBe('2027-01-01');
    expect(d.plan.net).toBe(NET);
    expect(d.plan.bills).toBe(before.plan.bills);
    expect(d.coverage.nextPayday).toBe(before.coverage.nextPayday);
    expect(d.coverage.bills!.steady!.perCheck).toBe(before.coverage.bills!.steady!.perCheck);
    expect(d.coverage.bills!.steady!.catchUp).toEqual(before.coverage.bills!.steady!.catchUp);
    expect(d.movesFor).toMatchObject({ isPast: false, period: { payday: '2027-01-01' } });
    expect(d.lookAhead('2027-01')[0]).toMatchObject({ received: false, projected: { net: NET } });
  });
  it('its savings slider still works, before and on payday', async () => {
    await upload();
    for (const day of ['2026-12-30', '2027-01-01']) {
      on(day);
      const d = data();
      expect(d.upcoming.period.payday).toBe('2027-01-01');
      for (const v of [20, 65]) {
        await setSavingsOverride(d.upcoming.period, d.upcoming.net, d.upcoming.gross.gross, v);
        expect(data().plan.savings).toBe(v);
        expect(data().plan.net).toBe(NET);
      }
    }
  });
  it('moves on once the deposit shows up, keeping your plan and the stub', async () => {
    await upload();
    const p = data().upcoming;
    await setSavingsOverride(p.period, p.net, p.gross.gross, 65);
    on('2026-12-31');
    await store.put('transactions', { id: 'pay', date: '2026-12-31', description: 'PAYROLL DEPOSIT', merchant: '', amount: NET, category: 'paycheck', accountId: 'sp' } as never);
    await runAutopilot();
    const d = data();
    const rec = d.paychecks.get(start)!;
    expect(rec).toMatchObject({ actualNet: NET, stubHours: 80, note: 'From pay stub', split: { savings: 65 } });
    expect(d.upcoming.period.payday).toBe('2027-01-15');
  });
  it('moves on after payday even with no bank connected', async () => {
    await upload();
    on('2027-01-02');
    expect(data().upcoming.period.payday).toBe('2027-01-15');
    expect(data().planFor(data().upcoming.period.index - 1).received).toBe(true);
  });
  it('a top-up saved while it was skipping this check is worked out again', async () => {
    const right = data().coverage.bills!.steady!;
    const s = store.get('settings', 'settings')!;
    await store.put('settings', { ...s, budget: { ...s.budget, billsTopUp: { from: '2027-01-15', base: right.base, perCheck: 140, checks: 13 } } });
    await upload();
    expect(data().coverage.bills!.steady!.perCheck).toBe(right.perCheck);
  });
  it('after payday, the bills amount stays until that money is moved, even with savings done', async () => {
    await upload();
    const planned = data().plan.bills;
    on('2027-01-01');
    await store.put('transactions', { id: 'pay', date: '2027-01-01', description: 'PAYROLL DEPOSIT', merchant: '', amount: NET, category: 'paycheck', accountId: 'sp' } as never);
    await runAutopilot();
    await store.put('moves', { id: `${start}:save`, done: true, at: 1, auto: true });
    let d = data();
    expect(d.upcoming.period.payday).toBe('2027-01-15');
    expect(d.lastBills).toMatchObject({ payday: '2027-01-01', planned, left: planned, done: false });
    expect(d.movesFor).toMatchObject({ isPast: true, period: { payday: '2027-01-01' } });
    expect(d.movesFor!.moves.find((m) => m.key === 'bills')).toMatchObject({ amount: planned, done: false });
    await store.put('transactions', { id: 'mv', date: '2027-01-01', description: 'TRANSFER', merchant: '', amount: planned, category: 'transfer', accountId: 'bills' } as never);
    d = data();
    expect(d.lastBills).toMatchObject({ left: 0, done: true });
    expect(d.movesFor).toMatchObject({ isPast: false, period: { payday: '2027-01-15' } });
  });
});
