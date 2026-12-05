import { describe, expect, it } from 'vitest';
import { dashMpg, drivingStats, missedBefore, fillupMpg, monthlyFuelCost, trustworthy } from './driving';
import { sellsGas, googleSellsGas } from './gas';
import { projectSavings, monthlyRate } from './savingsAccount';
import type { DriveEntry } from './types';

const e = (date: string, odometer: number, extra: Partial<DriveEntry> = {}): DriveEntry => ({ id: date + odometer, date, at: Date.parse(date), odometer, ...extra });

describe('driving log', () => {
  const log = [
    e('2026-10-30', 48210, { gallons: 11.2, perGallon: 2.99 }),
    e('2026-11-02', 48302),
    e('2026-11-06', 48455, { dashMpg: 27.8 }),
    e('2026-11-10', 48560, { gallons: 10.9 }),
    e('2026-11-14', 48701),
    e('2026-11-19', 48862, { gallons: 11.4 }),
  ];
  it('miles a day and a month, and mpg from fill-ups (miles between them ÷ gallons to refill)', () => {
    const s = drivingStats(log, '2026-11-20')!;
    expect(s.milesPerDay).toBe(32.6); // 652 mi over 20 days
    expect(s.milesPerMonth).toBe(991);
    expect(fillupMpg(log)).toMatchObject({ mpg: 29.24, fillups: 2, skipped: [] }); // 652 mi ÷ 22.3 gal
    expect(s.mpgFrom).toBe('dash'); // your dash comes first
    expect(s.mpg).toBe(27.8);
    expect(s.fillupMpg).toBe(29.24); // shown next to it
    expect(trustworthy(s)).toBe(true);
    expect(monthlyFuelCost(s.milesPerMonth, 29.24, 2.99)).toBe(101.34);
  });
  it('splits miles between work days and days off', () => {
    const work = new Set(['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06']);
    const s = drivingStats(log, '2026-11-20', work)!;
    expect(s.work?.days).toBe(4);
    expect(s.off?.days).toBe(16);
  });
  it('uses the dash mpg until there are two fill-ups, and ignores a backwards typo', () => {
    const s = drivingStats([e('2026-11-01', 1000), e('2026-11-05', 1100, { dashMpg: 30 }), e('2026-11-06', 900)], '2026-11-07')!;
    expect(s.mpgFrom).toBe('dash');
    expect(s.mpg).toBe(30);
    expect(trustworthy(drivingStats([e('2026-11-01', 1000), e('2026-11-03', 1060)], '2026-11-04'))).toBe(false); // too soon to trust
  });
});

describe('gas stations', () => {
  it('drops closed places and ones without pumps', () => {
    expect(sellsGas({ amenity: 'fuel', name: 'Shell' })).toBe(true);
    expect(sellsGas({ amenity: 'fuel', name: 'Old Conoco', disused: 'yes' })).toBe(false);
    expect(sellsGas({ amenity: 'fuel', name: 'AmeriGas Propane' })).toBe(false);
    expect(sellsGas({ amenity: 'fuel', 'fuel:lpg': 'yes' })).toBe(false);
    expect(sellsGas({ amenity: 'fuel', 'fuel:lpg': 'yes', 'fuel:octane_87': 'yes' })).toBe(true);
    expect(googleSellsGas({ businessStatus: 'CLOSED_PERMANENTLY', primaryType: 'gas_station' })).toBe(false);
    expect(googleSellsGas({ businessStatus: 'OPERATIONAL', primaryType: 'convenience_store', displayName: { text: 'Corner Market' } })).toBe(false);
    expect(googleSellsGas({ businessStatus: 'OPERATIONAL', primaryType: 'convenience_store', displayName: { text: '7-Eleven' } })).toBe(true);
  });
});

describe('savings projection', () => {
  it('balance + 12 months of deposits + interest', () => {
    const p = projectSavings(2450, 3.65, 628.33, 12);
    expect(monthlyRate(3.65)).toBeCloseTo(0.002994, 5);
    expect(p[12].balance).toBeCloseTo(2450 + 628.33 * 12 + p[12].interestTotal, 1);
  });
});

describe('a fill-up you forgot to log', () => {
  // ~27 mpg car, 11 gal fill-ups every ~300 mi
  const base = [e('2026-10-01', 84000, { gallons: 11 }), e('2026-10-08', 84300, { gallons: 11 }), e('2026-10-15', 84597, { gallons: 11 }), e('2026-10-22', 84900, { gallons: 11.2 })];
  it('leaves out a stretch far above your usual even if you didn’t say', () => {
    const log = [...base, e('2026-11-05', 85500, { gallons: 11 })];
    const r = fillupMpg(log)!;
    expect(r.mpg).toBeCloseTo(27.1, 0);
    expect(r.skipped[0]).toMatchObject({ reason: 'too-high', mpg: 54.55 });
  });
  it('with only a couple of fill-ups, checks against your dash or Settings number', () => {
    const log = [e('2026-10-01', 84000, { gallons: 11 }), e('2026-10-15', 84600, { gallons: 11 })];
    expect(fillupMpg(log, 27)).toBeNull(); // 54.5 mpg can't be right for a 27 mpg car
    expect(drivingStats(log, '2026-10-16', new Set(), 120, 27)!.skipped).toHaveLength(1);
    expect(fillupMpg(log)!.mpg).toBe(54.55); // nothing to compare against yet
  });
});

describe('dash mpg, drive by drive', () => {
  it('weights each reading by the miles of that drive', () => {
    const log = [e('2026-11-01', 1000), e('2026-11-02', 1060, { dashMpg: 30 }), e('2026-11-03', 1063, { dashMpg: 15 })];
    // 60 mi at 30 and 3 mi at 15: about 29.3, not the plain average of 22.5
    expect(dashMpg(log, '2026-11-04')!.mpg).toBe(29.29);
  });
  it('a reading after a trip you missed counts as a typical drive, not all the miles since', () => {
    const log = [
      e('2026-11-01', 1000),
      e('2026-11-02', 1040, { dashMpg: 30 }),
      e('2026-11-03', 1080, { dashMpg: 30 }),
      // 300 miles since the last log, but the 20 mpg is only this drive
      e('2026-11-06', 1380, { dashMpg: 20, missedTrip: true }),
    ];
    expect(dashMpg(log, '2026-11-07')!.mpg).toBe(26.67); // weighted 40, 40, 40, not 40, 40, 300
    const s = drivingStats(log, '2026-11-07')!;
    expect(s.milesPerDay).toBe(76); // the miles still all count: 380 over 5 days
  });
  it('a log without mpg still counts its miles', () => {
    const log = [e('2026-11-01', 1000, { dashMpg: 28 }), e('2026-11-03', 1100), e('2026-11-04', 1150, { dashMpg: 26 })];
    const s = drivingStats(log, '2026-11-05')!;
    expect(s.milesPerDay).toBe(50);
    expect(s.dashReadings).toBe(2);
  });
});

describe('where a trip started', () => {
  it('starting past your last log means trips went unlogged', () => {
    const prev = e('2026-11-02', 1040);
    expect(missedBefore(e('2026-11-04', 1100, { startOdometer: 1075 }), prev)).toBe(true); // 35 mi nobody logged
    expect(missedBefore(e('2026-11-04', 1100, { startOdometer: 1040 }), prev)).toBe(false);
    expect(missedBefore(e('2026-11-04', 1100, { startOdometer: 1040.6 }), prev)).toBe(false); // rounding
  });
  it('the trip’s own miles weight its dash mpg, even after missed trips', () => {
    const log = [
      e('2026-11-01', 1000),
      e('2026-11-02', 1040, { dashMpg: 30 }), // 40 mi drive
      e('2026-11-06', 1400, { dashMpg: 20, startOdometer: 1390 }), // a 10 mi drive after 350 unlogged miles
    ];
    expect(dashMpg(log, '2026-11-07')!.mpg).toBe(28); // (40*30 + 10*20) / 50
    expect(drivingStats(log, '2026-11-07')!.milesPerDay).toBe(80); // every mile still counts: 400 over 5 days
  });
});

describe('the missed-trip switch', () => {
  const prev = e('2026-11-02', 1040);
  it('switched off wins over the trip start', () => {
    expect(missedBefore(e('2026-11-04', 1200, { startOdometer: 1100, missedTrip: false }), prev)).toBe(false);
  });
  it('a few miles between logs is not a missed trip', () => {
    expect(missedBefore(e('2026-11-04', 1100, { startOdometer: 1044 }), prev)).toBe(false);
    expect(missedBefore(e('2026-11-04', 1100, { startOdometer: 1046 }), prev)).toBe(true);
  });
});
