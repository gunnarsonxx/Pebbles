import { describe, expect, it } from 'vitest';
import { baseRateOn, computeGross, periodContaining, resolveDay, allRates, stubRaise, withoutRaise, withRaise } from './pay';
import { defaultSettings } from './defaults';
import type { PaySettings, PayRate } from './types';

// nights, 9:30 PM to 6 AM with an unpaid half hour after midnight: 2.5 h before midnight and 5.5 h after
const base = defaultSettings().pay;
const nights: PaySettings = {
  ...base,
  periodAnchor: '2026-12-13',
  paydayOffset: 6,
  baseRate: 24,
  rateBefore: undefined,
  workDays: [0, 1, 2, 3, 4],
  shiftStart: '21:30',
  shiftEnd: '06:00',
  breakMinutes: 30,
  breakAfterMidnight: true,
  holidays: { ids: [], observed: false, rule: 'calendar', confirmed: true },
};
const raise = (p: PaySettings, from = '2027-01-01', now = 25): PaySettings => {
  const r = withRaise({ rate: p.baseRate, rateBefore: p.rateBefore }, from, p.baseRate, now);
  return { ...p, baseRate: r.rate, rateBefore: r.rateBefore };
};
const on = (p: PaySettings, d: string, over = {}, rates: PayRate[] = []) => computeGross(periodContaining(p, d), p, rates, over);
const night = (date: string, hours: number, rateId: string | null = 'base', rate: number | null = null) => ({
  id: date,
  date,
  status: 'worked' as const,
  segments: [{ hours, rateId, rate }],
  paidHours: 0,
  note: '',
});

describe('a raise from a date on', () => {
  const after = raise(nights);
  it('leaves every earlier check exactly as it was', () => {
    for (const d of ['2026-11-20', '2026-12-05', '2026-12-20']) {
      const over = { '2026-12-15': night('2026-12-15', 10) };
      expect(on(after, d, over)).toMatchObject({ gross: on(nights, d, over).gross, basePay: on(nights, d, over).basePay });
    }
  });
  it('splits the Dec 31 night at midnight: 2.5 h at the old rate, 5.5 h at the new', () => {
    const d = resolveDay('2026-12-31', after, allRates(after, []), undefined);
    expect(d.straightPay).toBeCloseTo(2.5 * 24 + 5.5 * 25, 6);
    expect(resolveDay('2026-12-30', after, allRates(after, []), undefined).straightPay).toBe(8 * 24);
    expect(resolveDay('2027-01-03', after, allRates(after, []), undefined).straightPay).toBe(8 * 25);
  });
  it('the check it falls in has both rates, and they add up', () => {
    const g = on(after, '2027-01-02');
    expect(g.period).toMatchObject({ start: '2026-12-27', payday: '2027-01-15' });
    expect(g.baseLines.map((l) => l.rate)).toEqual([24, 25]);
    expect(g.baseLines.reduce((s, l) => s + l.hours, 0)).toBeCloseTo(g.scheduledHours, 2);
    expect(g.baseLines.reduce((s, l) => s + l.pay, 0)).toBeCloseTo(g.basePay, 2);
    expect(g.gross).toBeCloseTo(on(nights, '2027-01-02').gross + g.baseLines[1].hours, 2); // $1 more for each hour since
    expect(on(after, '2027-01-12').gross).toBeCloseTo((on(nights, '2027-01-12').gross * 25) / 24, 2);
  });
  it('an edited or missed Dec 31 night, and holiday pay on Jan 1, use the right side of midnight', () => {
    const d = '2026-12-31';
    const g = (o: object, p = after) => on(p, '2027-01-02', o).gross;
    expect(g({ [d]: night(d, 8) })).toBeCloseTo(g({}), 2);
    expect(g({}) - g({ [d]: { ...night(d, 8), status: 'missed', segments: [] } })).toBeCloseTo(197.5, 2);
    for (const rule of ['calendar', 'hours'] as const) {
      const h: PaySettings = { ...after, holidayMultiplier: 1.5, holidays: { ids: ['new_year'], observed: false, rule, confirmed: true } };
      const hol = on(h, '2027-01-02').adjustments.filter((a) => a.kind === 'holiday');
      expect(hol.map((a) => a.amount)).toEqual([rule === 'calendar' ? 68.75 : 70.63]); // 5.5 h × $25 × 0.5 (the break comes off evenly when holidays have their own times)
    }
  });
  it('other rates get raises too, and a custom rate typed on a day never moves', () => {
    const lead: PayRate = { id: 'lead', name: 'Lead', rate: 27, gem: 'amethyst' };
    const up = { ...lead, ...withRaise(lead, '2027-01-01', 27, 28) };
    const pay = (d: string, rates: PayRate[], id: string | null, r: number | null = null) => resolveDay(d, after, allRates(after, rates), night(d, 8, id, r)).straightPay;
    expect(pay('2026-12-29', [up], 'lead')).toBe(8 * 27);
    expect(pay('2026-12-31', [up], 'lead')).toBeCloseTo(2.5 * 27 + 5.5 * 28, 6);
    expect(pay('2027-01-04', [up], 'lead')).toBe(8 * 28);
    expect(pay('2026-12-31', [up], null, 30)).toBe(240);
  });
  it('a second raise, a backdated one, and taking one back', () => {
    const two = raise(after, '2027-07-01', 26);
    expect(['2026-12-31', '2027-01-01', '2027-06-30', '2027-07-01'].map((d) => baseRateOn(two, d))).toEqual([24, 25, 25, 26]);
    const mid = withRaise({ rate: two.baseRate, rateBefore: two.rateBefore }, '2027-03-01', 25, 25.5);
    const at = (r: typeof mid, d: string) => baseRateOn({ ...nights, baseRate: r.rate, rateBefore: r.rateBefore }, d);
    expect(['2027-02-28', '2027-03-01', '2027-07-01'].map((d) => at(mid, d))).toEqual([25, 25.5, 26]);
    const back = withoutRaise({ rate: after.baseRate, rateBefore: after.rateBefore }, '2027-01-01');
    expect(back).toEqual({ rate: 24, rateBefore: [] });
  });
  it('a pay stub with a new rate starts a raise that period, instead of changing old checks', () => {
    const stub = (rate: number, periodStart: string, payDate: string) => ({ hours: [{ label: 'Regular', rate }], periodStart, payDate });
    expect(stubRaise(nights, stub(25, '2027-01-10', '2027-01-29'), true)).toEqual({ rate: 25, from: '2027-01-10', was: 24 });
    expect(stubRaise(nights, stub(25, '2027-01-10', '2027-01-29'), false)).toMatchObject({ from: null });
    // the old rate on an old stub, or either rate on the check the raise falls in, is nothing new
    expect(stubRaise(after, stub(24, '2026-12-13', '2027-01-01'), true)).toBeNull();
    expect(stubRaise(after, stub(24, '2026-12-27', '2027-01-15'), true)).toBeNull();
    expect(stubRaise(after, stub(25, '2026-12-27', '2027-01-15'), true)).toBeNull();
  });
});
