import { expect, it } from 'vitest';
import { paydayMoves } from './moves';
import type { PaycheckPlan } from './budget';

const plan = { net: 1500, bills: 600, billsDue: [], billsTopUp: true, essentials: 200, personal: 700, savings: 0, debt: 0, allocations: [] } as unknown as PaycheckPlan;
const opts = {
  period: { index: 0, start: '2026-12-13', end: '2026-12-26', payday: '2027-01-01' } as never,
  plan,
  goals: [],
  savingsName: 'Savings',
  states: new Map(),
  billsAccountName: 'Bills Account',
  payInBills: true,
};

it('once it’s known where the check went, the steps say that, not the plan', () => {
  const m = paydayMoves({ ...opts, bonusMonth: true, happened: { bills: 1100.5, savings: 0, essentials: 200, enjoy: 199.5 } });
  expect(m.map((x) => x.title)).toEqual(['Left $1,100.50 in Bills Account', 'Nothing to Savings This Check', 'Kept $399.50 for You']);
  expect(m.every((x) => x.done && !x.checkable)).toBe(true);
});
it('a third check isn’t a bonus when every check puts the same toward bills', () => {
  expect(paydayMoves({ ...opts, bonusMonth: true, billsSteady: true }).some((x) => x.key === 'bonus')).toBe(false);
  expect(paydayMoves({ ...opts, bonusMonth: true }).some((x) => x.key === 'bonus')).toBe(true);
});
