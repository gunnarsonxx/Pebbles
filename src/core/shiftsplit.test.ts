import { describe, expect, it } from 'vitest';
import { computeGross } from './pay';
import { defaultSettings } from './defaults';
import type { PayRate, PaySettings, WorkDay } from './types';

// overnight 9:30p–6a with a 30 min break (8 h, 2 h before midnight), $22.50 base; a $24.50 rate
const pay = {
  ...defaultSettings().pay,
  baseRate: 22.5,
  hoursPerDay: 8,
  workDays: [0, 1, 2, 3, 4, 5, 6],
  shiftStart: '21:30',
  shiftEnd: '06:00',
  breakMinutes: 30,
  breakAfterMidnight: true,
  holidayMultiplier: 1.5,
} as unknown as PaySettings;
const rates: PayRate[] = [{ id: 'taser', name: 'Taser', rate: 24.5 } as PayRate];
const day: WorkDay = { date: '2026-12-12', status: 'worked', start: '13:30', end: '22:00', segments: [{ hours: 8, rateId: 'taser' }] } as unknown as WorkDay;
const over = { '2026-12-12': day };

describe('a day shift on a normally overnight schedule, on the last day of a check', () => {
  const g1 = computeGross({ start: '2026-11-29', end: '2026-12-12' } as never, pay, rates, over);
  const g2 = computeGross({ start: '2026-12-13', end: '2026-12-26' } as never, pay, rates, over);
  const a = g1.adjustments.find((x) => x.date === '2026-12-12')!;
  const none1 = computeGross({ start: '2026-11-29', end: '2026-12-12' } as never, pay, rates, {});
  const none2 = computeGross({ start: '2026-12-13', end: '2026-12-26' } as never, pay, rates, {});
  it('all 8 h count on the check that Saturday is in, at the $2 difference', () => {
    expect(g1.scheduledHours - none1.scheduledHours).toBe(5.5); // its 5.5 h that a night would put on the next check are here
    expect(a.amount).toBe(16);
    expect(a.detail).toBe('Sat, Dec 12 1:30p–10p · 8 h Taser');
  });
  it('the next check has nothing for that Saturday and 5.5 fewer hours', () => {
    expect(g2.adjustments.find((x) => x.date === '2026-12-12')).toBeUndefined();
    expect(g2.scheduledHours - none2.scheduledHours).toBe(-5.5);
  });
  it('both checks together are the real pay (before overtime, which follows the hours)', () => {
    expect(Math.round((g1.gross - g1.otPremium + g2.gross - g2.otPremium - none1.gross + none1.otPremium - none2.gross + none2.otPremium) * 100) / 100).toBe(16);
  });
});
