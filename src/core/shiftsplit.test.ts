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
  const a = computeGross({ start: '2026-11-29', end: '2026-12-12' } as never, pay, rates, over).adjustments.find((x) => x.date === '2026-12-12')!;
  const b = computeGross({ start: '2026-12-13', end: '2026-12-26' } as never, pay, rates, over).adjustments.find((x) => x.date === '2026-12-12')!;
  it('pays all of it on that check and says so', () => {
    expect(a.detail).toContain('1:30p–10p');
    expect(a.detail).toContain('all on this check');
    expect(a.detail).not.toContain('part of it');
  });
  it('the next check explains the hours a normal night would have put there', () => {
    expect(b.label).toBe('Paid on the Previous Check');
    expect(b.amount).toBeLessThan(0);
  });
  it('the two add up to the real difference: 8 h × ($24.50 − $22.50)', () => {
    expect(Math.round((a.amount + b.amount) * 100) / 100).toBe(16);
  });
});
