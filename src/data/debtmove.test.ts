import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { store } from './store';
import { computeData } from './useData';
import { setMove } from './autopilot';
import { defaultSettings } from '../core/defaults';
import { today } from '../core/dates';
import { owedNow } from '../core/debt';

beforeAll(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T15:00:00') }));
afterAll(() => vi.useRealTimers());

it('checking off a debt payment on payday counts it once, and unchecking puts it back', async () => {
  await store.init();
  const base = defaultSettings();
  await store.put('settings', { ...base, onboarded: true, budget: { ...base.budget, debt: { extraPerCheck: 50, order: 'small' } } });
  await store.put('debts', { id: 'd', name: 'Card', kind: 'card', balance: 1000, balanceDate: '2026-12-01', apr: 0, minPayment: 0, createdAt: 0 });
  const at = () => computeData(store.version, today());
  vi.setSystemTime(new Date(`${at().upcoming.period.payday}T15:00:00`)); // it's payday
  const before = at();
  const { period, plan } = before.movesFor!;
  expect(plan.debt).toBeGreaterThan(0);
  const free = before.debts!.freeDate;
  await setMove(period, plan, 'debt', true);
  const paid = at();
  expect(owedNow(paid.debtList[0], [])).toBe(1000 - plan.debt);
  expect(paid.plan.debt).toBe(plan.debt);
  expect(paid.debts!.freeDate).toBe(free);
  await setMove(period, plan, 'debt', false);
  expect(owedNow(at().debtList[0], [])).toBe(1000);
  expect(at().plan.debt).toBe(plan.debt);
});
