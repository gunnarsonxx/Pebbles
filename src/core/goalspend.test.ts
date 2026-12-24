import { describe, expect, it } from 'vitest';
import { forecastGoals } from './budget';
import type { Contribution, Goal } from './types';

const goal = (id: string, target: number, targetDate: string): Goal => ({
  id,
  name: id,
  target,
  targetDate,
  image: null,
  gem: 'jade',
  priority: 2,
  isEmergency: false,
  createdAt: 0,
  completedAt: null,
  archived: false,
  note: '',
});
const c = (goalId: string, amount: number): Contribution => ({ id: goalId, goalId, amount, date: '2026-12-01', note: '', paycheckId: null });

describe('a goal is spent at its target on its date', () => {
  it('$1,000.45 held (interest shared in) spends $1,000; $999.96 (rounding) spends $1,000 too', () => {
    const goals = [goal('Trip 1', 1000, '2027-02-11'), goal('Trip 3', 1000, '2027-02-18')];
    const f = forecastGoals({ goals, contributions: [c('Trip 1', 1000.45), c('Trip 3', 999.96)], savingsPerCheck: 0, cap: 0, monthlyNeeds: 0, payday: '2027-01-01', checks: 10 });
    expect(f.withdrawals.map((w) => w.amount)).toEqual([1000, 1000]);
  });
  it('a goal that isn’t full spends what it has', () => {
    const f = forecastGoals({ goals: [goal('Ring', 1500, '2027-02-11')], contributions: [c('Ring', 600)], savingsPerCheck: 0, cap: 0, monthlyNeeds: 0, payday: '2027-01-01', checks: 10 });
    expect(f.withdrawals[0].amount).toBe(600);
  });
});
