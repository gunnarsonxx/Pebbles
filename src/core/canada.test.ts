import { describe, expect, it } from 'vitest';
import { canadaCheque, canadaYearTax, federalBpa, isCanada, ontarioHealthPremium, provincialTax } from './canada';

describe('Canadian paycheques (2026)', () => {
  it('province codes are Canada, state codes are not', () => {
    expect(isCanada('ON')).toBe(true);
    expect(isCanada('bc')).toBe(true);
    expect(isCanada('CO')).toBe(false);
    expect(isCanada('CA')).toBe(false); // California
  });
  it('Ontario, $1,800 every two weeks', () => {
    const c = canadaCheque({ gross: 1800, taxable: 1800, ytdWages: 0, province: 'ON' });
    expect(c.cpp).toBeCloseTo(99.09, 1); // 5.95% over the $134.62 exemption share
    expect(c.ei).toBe(29.34); // 1.63%
    expect(c.cpp2).toBe(0);
    expect(c.federal).toBeGreaterThan(130);
    expect(c.federal).toBeLessThan(145);
    expect(c.provincial).toBeGreaterThan(70); // includes the $450 Health Premium
    expect(c.provincial).toBeLessThan(82);
  });
  it('CPP and EI stop at their maximums; CPP2 picks up above the YMPE', () => {
    expect(canadaCheque({ gross: 3000, taxable: 3000, ytdWages: 70000, province: 'AB' }).ei).toBe(0);
    const c = canadaCheque({ gross: 3000, taxable: 3000, ytdWages: 74000, province: 'AB' });
    expect(c.cpp).toBeLessThan(40); // only $600 left under the YMPE
    expect(c.cpp2).toBe(96); // 4% of $2,400 above it
  });
  it('the federal personal amount shrinks for high incomes', () => {
    expect(federalBpa(100000)).toBe(16452);
    expect(federalBpa(300000)).toBe(14829);
  });
  it('Ontario Health Premium schedule', () => {
    expect(ontarioHealthPremium(19000)).toBe(0);
    expect(ontarioHealthPremium(25000)).toBe(300);
    expect(ontarioHealthPremium(60000)).toBe(600);
    expect(ontarioHealthPremium(250000)).toBe(900);
  });
  it('low incomes pay no provincial tax where the reductions cover it', () => {
    expect(provincialTax('ON', 17000, 0).tax).toBe(0); // under the ON low-income reduction
    expect(provincialTax('BC', 24000, 0).tax).toBe(0); // under the B.C. tax reduction
  });
  it('Alberta: a high personal amount, credits at 8%', () => {
    expect(provincialTax('AB', 22000, 0).tax).toBe(0);
    expect(provincialTax('AB', 50000, 0).tax).toBeCloseTo((50000 - 22769) * 0.08, 0);
  });
  it('the year: tax on the whole year for the refund estimate', () => {
    const t = canadaYearTax({ taxable: 46800, cpp: 2576, cpp2: 0, ei: 763, province: 'ON', employment: 46800 });
    expect(t.federal).toBeGreaterThan(3400);
    expect(t.federal).toBeLessThan(3700);
  });
});

import { lineKind } from './paystub';
describe('Canadian pay stub lines', () => {
  it('reads CPP, EI and provincial tax', () => {
    expect(lineKind('CPP')).toBe('social_security');
    expect(lineKind('CPP2')).toBe('social_security');
    expect(lineKind('Canada Pension Plan')).toBe('social_security');
    expect(lineKind('EI')).toBe('medicare');
    expect(lineKind('EI Premium')).toBe('medicare');
    expect(lineKind('Employment Insurance')).toBe('medicare');
    expect(lineKind('Federal Income Tax')).toBe('federal');
    expect(lineKind('Provincial Income Tax')).toBe('state');
    expect(lineKind('ON Tax')).toBe('state');
    expect(lineKind('Ontario Income Tax')).toBe('state');
  });
  it('U.S. lines still read the same', () => {
    expect(lineKind('Social Security')).toBe('social_security');
    expect(lineKind('Medicare')).toBe('medicare');
    expect(lineKind('CO W/H')).toBe('state');
  });
});

import { applyRegion, OVERTIME } from './canada';
import { DEFAULT_HOLIDAYS, HOLIDAYS, holidayOn, provinceHolidays } from './holidays';
describe('moving to a province', () => {
  const base = {
    stateTax: { state: 'CO', localTax: 'Denver', famliEnabled: true },
    pay: { overtime: { weeklyThreshold: 40, dailyThreshold: 12 }, holidays: { ids: DEFAULT_HOLIDAYS, confirmed: true } },
  };
  it('brings the province’s overtime rules and stat holidays', () => {
    const on = applyRegion(base, 'ON', DEFAULT_HOLIDAYS, provinceHolidays);
    expect(on.stateTax).toEqual({ state: 'ON', localTax: null, famliEnabled: false });
    expect(on.pay.overtime).toEqual({ weeklyThreshold: 44, dailyThreshold: null });
    expect(on.pay.holidays.ids).toContain('ca_boxing');
    expect(on.pay.holidays.ids).not.toContain('ca_remembrance'); // not a stat holiday in Ontario
    expect(on.pay.holidays.ids).not.toContain('thanksgiving'); // the U.S. one
    const back = applyRegion(on, 'CO', DEFAULT_HOLIDAYS, provinceHolidays);
    expect(back.pay.overtime).toEqual({ weeklyThreshold: 40, dailyThreshold: 12 });
    expect(back.pay.holidays.ids).toEqual(DEFAULT_HOLIDAYS);
  });
  it('every province has overtime rules', () => {
    for (const p of ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'SK', 'YT']) expect(OVERTIME[p]).toBeTruthy();
  });
  it('Canadian holiday dates', () => {
    const d = (id: string, y: number) => HOLIDAYS.find((h) => h.id === id)!.date(y);
    expect(d('ca_victoria', 2026)).toBe('2026-05-18');
    expect(d('ca_thanksgiving', 2026)).toBe('2026-10-12');
    expect(d('ca_good_friday', 2026)).toBe('2026-04-03');
    expect(d('ca_family_day', 2027)).toBe('2027-02-15');
    expect(holidayOn('2026-07-01', { ids: provinceHolidays('BC'), observed: false })?.name).toBe('Canada Day');
  });
  it('U.S. defaults have no Canadian holidays', () => {
    expect(DEFAULT_HOLIDAYS.some((id) => id.startsWith('ca_'))).toBe(false);
  });
});
