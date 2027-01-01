import { expect, it } from 'vitest';
import { allocateSavings } from './budget';
import type { Contribution, Goal } from './types';

const goal = (id: string, target: number, extra: Partial<Goal> = {}): Goal => ({
  id,
  name: id,
  target,
  targetDate: '2027-06-01',
  image: null,
  gem: 'jade',
  priority: 2,
  isEmergency: false,
  createdAt: 0,
  completedAt: null,
  archived: false,
  note: '',
  ...extra,
});
const has = (goalId: string, amount: number): Contribution => ({ id: goalId, goalId, amount, date: '2026-12-01', note: '', paycheckId: null });
const sum = (a: { amount: number }[]) => Math.round(a.reduce((t, x) => t + x.amount, 0) * 100) / 100;

it('savings go to goals in whole dollars that add up', () => {
  const a = allocateSavings(311, [goal('Trip', 1000), goal('Ring', 1700), goal('Bedrock', 5000, { isEmergency: true, targetDate: null })], [], 1800, '2027-01-15');
  expect(sum(a)).toBe(311);
  for (const x of a) expect(x.amount % 1).toBe(0);
});
it('a goal being finished gets its exact last amount, never a dollar less', () => {
  const a = allocateSavings(311, [goal('Trip', 1000, { targetDate: '2027-01-20' }), goal('Ring', 1700)], [has('Trip', 949.55)], 1800, '2027-01-15');
  expect(a.find((x) => x.goalId === 'Trip')!.amount).toBe(50.45);
  expect(sum(a)).toBe(311);
});
