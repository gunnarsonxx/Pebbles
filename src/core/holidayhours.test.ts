import { describe, expect, it } from 'vitest';
import { computeGross, holidayHoursInShift } from './pay';
import { defaultSettings } from './defaults';
import type { PaySettings } from './types';

// overnight 9:30p–6a with a 30 min break (8 h paid), $22.50; Christmas Eve pays from 3 PM, Christmas until 7 AM on the 26th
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
  holidays: {
    ids: ['christmas_eve', 'christmas'],
    observed: false,
    rule: 'hours',
    confirmed: true,
    windows: { christmas_eve: { start: '15:00', end: '00:00', nextDay: true }, christmas: { start: '00:00', end: '07:00', nextDay: true } },
  },
} as PaySettings;

describe('holiday pay that starts and ends at set times', () => {
  it('the Dec 23 night shift (ends 6 AM on the 24th) gets none', () => {
    expect(holidayHoursInShift('2026-12-23', '21:30', '06:00', 8, pay)).toEqual({ pre: 0, post: 0, names: [] });
  });
  it('Christmas Eve night: all 8 h, before and after midnight, no double count', () => {
    const r = holidayHoursInShift('2026-12-24', '21:30', '06:00', 8, pay);
    expect(r.pre + r.post).toBe(8);
    expect(r.names).toEqual(['Christmas Eve', 'Christmas Day']);
  });
  it('Christmas night runs to 6 AM on the 26th, inside the 7 AM end: all 8 h', () => {
    const r = holidayHoursInShift('2026-12-25', '21:30', '06:00', 8, pay);
    expect(r.pre + r.post).toBe(8);
  });
  it('a Christmas Eve day shift 1:30–10 PM: only the hours from 3 PM', () => {
    const r = holidayHoursInShift('2026-12-24', '13:30', '22:00', 8, pay);
    expect(r.pre).toBeCloseTo((7 / 8.5) * 8, 2); // 7 of the 8.5 hours, less its share of the break
  });
  it('a shift past 7 AM on the 26th only counts until 7', () => {
    const r = holidayHoursInShift('2026-12-26', '03:00', '11:00', 8, pay);
    expect(r.pre).toBe(4);
  });
  it('the paycheck adds 0.5× for those hours', () => {
    const g = computeGross({ start: '2026-12-20', end: '2027-01-02' } as never, pay, [], {});
    const hol = g.adjustments.filter((a) => a.kind === 'holiday');
    expect(hol.length).toBe(2); // the Dec 24 and Dec 25 night shifts
    expect(Math.round(hol.reduce((s, a) => s + a.amount, 0) * 100) / 100).toBe(16 * 22.5 * 0.5);
  });
});
