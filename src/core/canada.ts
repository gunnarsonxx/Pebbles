// Canada (outside Quebec): payroll deductions the way the CRA's payroll formulas (T4127) work, simplified to a
// biweekly paycheque: federal and provincial income tax on annualized pay, less the basic credits (personal
// amount, CPP, EI, Canada employment amount); CPP, CPP2 and EI on the cheque; Ontario's surtax, tax reduction and
// Health Premium; B.C.'s tax reduction.
// 2026 figures. Sources: CRA indexation (2.0%), provincial budgets/indexation notices, Canada's Food Price Report
// 2026. Where a province only published its first bracket, the rest are last year's thresholds times that
// province's published 2026 indexation factor (every first bracket matched that method).
import type { Bracket } from './taxrules';

export const PROVINCES: Record<string, string> = {
  AB: 'Alberta',
  BC: 'British Columbia',
  MB: 'Manitoba',
  NB: 'New Brunswick',
  NL: 'Newfoundland and Labrador',
  NS: 'Nova Scotia',
  NT: 'Northwest Territories',
  NU: 'Nunavut',
  ON: 'Ontario',
  PE: 'Prince Edward Island',
  SK: 'Saskatchewan',
  YT: 'Yukon',
};

/** Canadian province or territory codes never clash with U.S. state codes, so the code alone says which country. */
export const isCanada = (region: string | null | undefined): boolean => !!region && region.toUpperCase() in PROVINCES;

export interface ProvinceRules {
  brackets: Bracket[];
  bpa: number; // basic personal amount
  creditRate: number; // the rate credits are worth (usually the lowest bracket)
}

export interface CanadaYear {
  year: number;
  federal: {
    brackets: Bracket[];
    creditRate: number;
    bpaMax: number; // full amount up to bpaPhaseStart of net income
    bpaMin: number; // from bpaPhaseEnd on
    bpaPhaseStart: number;
    bpaPhaseEnd: number;
    employmentAmount: number; // Canada employment amount
  };
  cpp: { rate: number; baseRate: number; exemption: number; ympe: number; yampe: number; cpp2Rate: number };
  ei: { rate: number; maxInsurable: number };
  provinces: Record<string, ProvinceRules>;
  ontario: { surtax: [number, number][]; reduction: number }; // [threshold, rate]
  bc: { reductionMax: number; reductionStart: number; reductionRate: number };
}

export const CANADA_2026: CanadaYear = {
  year: 2026,
  federal: {
    brackets: [
      [58523, 0.14],
      [117045, 0.205],
      [181440, 0.26],
      [258482, 0.29],
      [null, 0.33],
    ],
    creditRate: 0.14,
    bpaMax: 16452,
    bpaMin: 14829,
    bpaPhaseStart: 181440,
    bpaPhaseEnd: 258482,
    employmentAmount: 1500,
  },
  cpp: { rate: 0.0595, baseRate: 0.0495, exemption: 3500, ympe: 74600, yampe: 85000, cpp2Rate: 0.04 },
  ei: { rate: 0.0163, maxInsurable: 68900 },
  provinces: {
    AB: {
      brackets: [
        [61200, 0.08],
        [154259, 0.1],
        [185111, 0.12],
        [246813, 0.13],
        [370220, 0.14],
        [null, 0.15],
      ],
      bpa: 22769,
      creditRate: 0.08,
    },
    BC: {
      brackets: [
        [50363, 0.056],
        [100728, 0.077],
        [115648, 0.105],
        [140430, 0.1229],
        [190405, 0.147],
        [265545, 0.168],
        [null, 0.205],
      ],
      bpa: 13216,
      creditRate: 0.056,
    },
    MB: {
      brackets: [
        [47000, 0.108],
        [100000, 0.1275],
        [null, 0.174],
      ],
      bpa: 15780,
      creditRate: 0.108,
    },
    NB: {
      brackets: [
        [52333, 0.094],
        [104666, 0.14],
        [193861, 0.16],
        [null, 0.195],
      ],
      bpa: 13664,
      creditRate: 0.094,
    },
    NL: {
      brackets: [
        [44678, 0.087],
        [89354, 0.145],
        [159528, 0.158],
        [223340, 0.178],
        [285318, 0.198],
        [570638, 0.208],
        [1141275, 0.213],
        [null, 0.218],
      ],
      bpa: 13094,
      creditRate: 0.087,
    },
    NS: {
      brackets: [
        [30995, 0.0879],
        [61991, 0.1495],
        [97417, 0.1667],
        [157124, 0.175],
        [null, 0.21],
      ],
      bpa: 11932,
      creditRate: 0.0879,
    },
    NT: {
      brackets: [
        [53003, 0.059],
        [106009, 0.086],
        [172346, 0.122],
        [null, 0.1405],
      ],
      bpa: 18198,
      creditRate: 0.059,
    },
    NU: {
      brackets: [
        [55801, 0.04],
        [111602, 0.07],
        [181439, 0.09],
        [null, 0.115],
      ],
      bpa: 19659,
      creditRate: 0.04,
    },
    ON: {
      brackets: [
        [53891, 0.0505],
        [107785, 0.0915],
        [150000, 0.1116],
        [220000, 0.1216],
        [null, 0.1316],
      ],
      bpa: 12989,
      creditRate: 0.0505,
    },
    PE: {
      brackets: [
        [33928, 0.095],
        [65820, 0.1347],
        [106890, 0.166],
        [142520, 0.1762],
        [200000, 0.19],
        [null, 0.2],
      ],
      bpa: 15000,
      creditRate: 0.095,
    },
    SK: {
      brackets: [
        [54532, 0.105],
        [155805, 0.125],
        [null, 0.145],
      ],
      bpa: 20381,
      creditRate: 0.105,
    },
    YT: {
      brackets: [
        [58523, 0.064],
        [117045, 0.09],
        [181440, 0.109],
        [500000, 0.128],
        [null, 0.15],
      ],
      bpa: 16452, // Yukon's follows the federal amount
      creditRate: 0.064,
    },
  },
  ontario: {
    surtax: [
      [5818, 0.2],
      [7446, 0.36],
    ],
    reduction: 300,
  },
  bc: { reductionMax: 690, reductionStart: 25570, reductionRate: 0.0356 },
};

const r2 = (v: number) => Math.round(v * 100) / 100;

function bracketTax(taxable: number, brackets: Bracket[]): number {
  let tax = 0;
  let lower = 0;
  for (const [upper, rate] of brackets) {
    const top = upper == null ? Infinity : upper;
    if (taxable <= lower) break;
    tax += (Math.min(taxable, top) - lower) * rate;
    lower = top;
  }
  return tax;
}
const marginal = (taxable: number, brackets: Bracket[]) => (brackets.find(([u]) => u == null || taxable <= u) ?? brackets[brackets.length - 1])[1];

/** The federal basic personal amount, which shrinks for high incomes. */
export function federalBpa(net: number, y: CanadaYear = CANADA_2026): number {
  const f = y.federal;
  if (net <= f.bpaPhaseStart) return f.bpaMax;
  if (net >= f.bpaPhaseEnd) return f.bpaMin;
  return f.bpaMax - ((f.bpaMax - f.bpaMin) * (net - f.bpaPhaseStart)) / (f.bpaPhaseEnd - f.bpaPhaseStart);
}

/** Ontario Health Premium for a year's taxable income (a fixed schedule, not indexed). */
export function ontarioHealthPremium(income: number): number {
  const steps: [number, number, number, number][] = [
    // [from, rate, base, cap]
    [200000, 0.25, 750, 900],
    [72000, 0.25, 600, 750],
    [48000, 0.25, 450, 600],
    [36000, 0.06, 300, 450],
    [20000, 0.06, 0, 300],
  ];
  for (const [from, rate, base, cap] of steps) if (income > from) return Math.min(cap, base + (income - from) * rate);
  return 0;
}

/** Annual provincial tax on a year's taxable income, after the basic credits and the province's own extras. */
export function provincialTax(province: string, taxable: number, creditsBase: number, y: CanadaYear = CANADA_2026): { tax: number; rate: number; extras: string[] } {
  const p = y.provinces[province];
  if (!p) return { tax: 0, rate: 0, extras: [] };
  const extras: string[] = [];
  let tax = Math.max(0, bracketTax(taxable, p.brackets) - p.creditRate * (p.bpa + creditsBase));
  if (province === 'ON') {
    const surtax = y.ontario.surtax.reduce((s, [at, rate]) => s + Math.max(0, tax - at) * rate, 0);
    if (surtax > 0) extras.push('surtax');
    tax += surtax;
    const reduction = Math.max(0, Math.min(tax, 2 * y.ontario.reduction - tax));
    if (reduction > 0) extras.push('low-income reduction');
    tax -= reduction;
    const ohp = ontarioHealthPremium(taxable);
    if (ohp > 0) extras.push('Health Premium');
    tax += ohp;
  }
  if (province === 'BC') {
    const red = Math.max(0, y.bc.reductionMax - y.bc.reductionRate * Math.max(0, taxable - y.bc.reductionStart));
    if (red > 0 && tax > 0) extras.push('B.C. tax reduction');
    tax = Math.max(0, tax - red);
  }
  return { tax, rate: marginal(taxable, p.brackets), extras };
}

export interface CanadaCheque {
  cpp: number; // base + first enhancement on this cheque
  cpp2: number;
  ei: number;
  federal: number;
  provincial: number;
  annualTaxable: number;
  fedRate: number;
  provRate: number;
  provExtras: string[];
}

/**
 * Deductions on one biweekly cheque. `taxable` is pay after pre-tax deductions (RRSP, union dues, pension);
 * `ytdWages` is gross pay earlier this year (for the CPP and EI maximums).
 */
export function canadaCheque(opts: { gross: number; taxable: number; ytdWages: number; province: string; extraTax?: number; periods?: number; year?: CanadaYear }): CanadaCheque {
  const y = opts.year ?? CANADA_2026;
  const P = opts.periods ?? 26;
  const { gross, ytdWages } = opts;
  // CPP: 5.95% over the per-cheque share of the $3,500 exemption, up to the YMPE
  const cppRoom = Math.max(0, y.cpp.ympe - ytdWages);
  const cppWages = Math.min(gross, cppRoom);
  const cpp = r2(Math.max(0, (cppWages - y.cpp.exemption / P) * y.cpp.rate));
  // CPP2: 4% on pay between the YMPE and the YAMPE
  const lo = Math.max(ytdWages, y.cpp.ympe);
  const hi = Math.min(ytdWages + gross, y.cpp.yampe);
  const cpp2 = r2(Math.max(0, hi - lo) * y.cpp.cpp2Rate);
  // EI up to the maximum insurable earnings
  const ei = r2(Math.min(gross, Math.max(0, y.ei.maxInsurable - ytdWages)) * y.ei.rate);
  // the enhanced part of CPP (1 of the 5.95 points, and all of CPP2) is a deduction; the base part is a credit
  const enhanced = (cpp * (y.cpp.rate - y.cpp.baseRate)) / y.cpp.rate + cpp2;
  const annualTaxable = Math.max(0, (opts.taxable - enhanced) * P);
  const baseCpp = Math.min(((cpp * y.cpp.baseRate) / y.cpp.rate) * P, (y.cpp.ympe - y.cpp.exemption) * y.cpp.baseRate);
  const annualEi = Math.min(ei * P, y.ei.maxInsurable * y.ei.rate);
  const creditsBase = baseCpp + annualEi;
  const f = y.federal;
  const fedCredits = f.creditRate * (federalBpa(annualTaxable, y) + creditsBase + Math.min(f.employmentAmount, gross * P));
  const fedAnnual = Math.max(0, bracketTax(annualTaxable, f.brackets) - fedCredits);
  const prov = provincialTax(opts.province, annualTaxable, creditsBase, y);
  return {
    cpp,
    cpp2,
    ei,
    federal: r2(fedAnnual / P + (opts.extraTax ?? 0)),
    provincial: r2(prov.tax / P),
    annualTaxable: r2(annualTaxable),
    fedRate: marginal(annualTaxable, f.brackets),
    provRate: prov.rate,
    provExtras: prov.extras,
  };
}

/** A year's tax owed (for the refund estimate): federal and provincial on the whole year's income. */
export function canadaYearTax(opts: { taxable: number; cpp: number; cpp2: number; ei: number; province: string; employment: number; year?: CanadaYear }): { federal: number; provincial: number } {
  const y = opts.year ?? CANADA_2026;
  const enhanced = (opts.cpp * (y.cpp.rate - y.cpp.baseRate)) / y.cpp.rate + opts.cpp2;
  const taxable = Math.max(0, opts.taxable - enhanced);
  const creditsBase = (opts.cpp * y.cpp.baseRate) / y.cpp.rate + opts.ei;
  const f = y.federal;
  const federal = Math.max(0, bracketTax(taxable, f.brackets) - f.creditRate * (federalBpa(taxable, y) + creditsBase + Math.min(f.employmentAmount, opts.employment)));
  return { federal: r2(federal), provincial: r2(provincialTax(opts.province, taxable, creditsBase, y).tax) };
}

// ---------- the rest of what changes by country ----------

/** Overtime under each province's employment standards: [weekly hours, daily hours or null]. */
export const OVERTIME: Record<string, { weekly: number; daily: number | null }> = {
  AB: { weekly: 44, daily: 8 },
  BC: { weekly: 40, daily: 8 },
  MB: { weekly: 40, daily: 8 },
  NB: { weekly: 44, daily: null },
  NL: { weekly: 40, daily: null },
  NS: { weekly: 48, daily: null },
  NT: { weekly: 40, daily: 8 },
  NU: { weekly: 40, daily: 8 },
  ON: { weekly: 44, daily: null },
  PE: { weekly: 48, daily: null },
  SK: { weekly: 40, daily: 8 },
  YT: { weekly: 40, daily: 8 },
};

/** Canada's Food Price Report 2026: $17,571.79 a year for a family of four, about $366 a person a month. */
export const CANADA_FOOD_PER_PERSON_MONTH = 366;
export const CANADA_FOOD_SOURCE = 'Canada’s Food Price Report 2026';

/** A fallback pump price when there's nothing better: the national average in early December 2026, per litre. */
export const CANADA_GAS_PER_LITRE = 1.48;

/**
 * Moving to a state or province: the settings that follow from where you work. A province brings its overtime rules
 * and statutory holidays (until you've said which holidays your job pays); back to a U.S. state brings U.S. ones.
 */
export function applyRegion<
  S extends {
    stateTax: { state: string; localTax: string | null; famliEnabled: boolean };
    pay: { overtime: { weeklyThreshold: number; dailyThreshold: number | null }; holidays: { ids: string[]; confirmed: boolean } };
    household?: { vehicleMpg: number | null; milesPerMonth: number | null };
  },
>(s: S, code: string, usHolidays: string[], provinceHolidays: (p: string) => string[]): S {
  const wasCanada = isCanada(s.stateTax.state);
  const nowCanada = isCanada(code);
  const ot = nowCanada ? OVERTIME[code] : wasCanada ? { weekly: 40, daily: code === 'CO' ? 12 : null } : null;
  const switchHolidays = nowCanada !== wasCanada || (nowCanada && !s.pay.holidays.confirmed);
  // the car's numbers in the other country's units: mpg ↔ km per litre, miles ↔ km
  const KM_PER_MI = 1.609344;
  const KML_PER_MPG = 0.425144;
  const conv = (v: number | null, f: number) => (v == null ? v : Math.round(v * f * 10) / 10);
  const household =
    s.household && nowCanada !== wasCanada
      ? {
          ...s.household,
          vehicleMpg: conv(s.household.vehicleMpg, nowCanada ? KML_PER_MPG : 1 / KML_PER_MPG),
          milesPerMonth: s.household.milesPerMonth == null ? null : Math.round(s.household.milesPerMonth * (nowCanada ? KM_PER_MI : 1 / KM_PER_MI)),
        }
      : s.household;
  return {
    ...s,
    ...(household ? { household } : {}),
    stateTax: { ...s.stateTax, state: code, localTax: null, famliEnabled: code === 'CO' },
    pay: {
      ...s.pay,
      overtime: ot ? { ...s.pay.overtime, weeklyThreshold: ot.weekly, dailyThreshold: ot.daily } : s.pay.overtime,
      holidays: switchHolidays ? { ...s.pay.holidays, ids: nowCanada ? provinceHolidays(code) : usHolidays, confirmed: false } : s.pay.holidays,
    },
  };
}

/**
 * Distance and fuel the way you'd say them: miles, gallons and mpg in the U.S.; kilometres, litres and L/100 km in
 * Canada. Pebbles stores distance per unit of fuel either way (mpg, or km per litre) and only shows it differently.
 */
export interface Units {
  canada: boolean;
  dist: 'mi' | 'km';
  fuel: 'gal' | 'L';
  fuelWord: 'gallon' | 'litre';
  fuelWords: 'gallons' | 'litres';
  effUnit: 'mpg' | 'L/100 km';
  /** stored distance-per-fuel → what you'd read on a dash */
  eff: (perFuel: number) => number;
  /** what you typed (mpg or L/100 km) → stored distance-per-fuel */
  fromEff: (shown: number) => number;
  effText: (perFuel: number | null | undefined) => string;
}

export function units(region: string | null | undefined): Units {
  if (isCanada(region)) {
    const eff = (perFuel: number) => Math.round((100 / perFuel) * 10) / 10;
    return {
      canada: true,
      dist: 'km',
      fuel: 'L',
      fuelWord: 'litre',
      fuelWords: 'litres',
      effUnit: 'L/100 km',
      eff,
      fromEff: (shown) => Math.round((100 / shown) * 1000) / 1000,
      effText: (v) => (v ? `${eff(v)} L/100 km` : '—'),
    };
  }
  return {
    canada: false,
    dist: 'mi',
    fuel: 'gal',
    fuelWord: 'gallon',
    fuelWords: 'gallons',
    effUnit: 'mpg',
    eff: (v) => v,
    fromEff: (v) => v,
    effText: (v) => (v ? `${v} mpg` : '—'),
  };
}
