import { describe, expect, it } from 'vitest';
import { billDueDates, installmentDates, installmentsLeft, monthlyBillsTotal } from './budget';
import { steadyBillsPlan } from './coverage';
import { billsCalendar } from './ics';
import type { Bill } from './types';

const bill = (x: Partial<Bill>): Bill =>
  ({ id: 'b', name: 'Bill', amount: 25, dueDay: 1, dueMonth: null, anchorDate: null, frequency: 'monthly', category: 'subscriptions', autopay: true, active: true, matchPattern: '', ...x }) as Bill;

describe('temporary bills (Pay in 4)', () => {
  const p4 = bill({ name: 'Afterpay', amount: 37.5, frequency: 'biweekly', installments: { first: '2026-11-20', count: 4 } });

  it('four payments two weeks apart, then nothing', () => {
    expect(installmentDates(p4)).toEqual(['2026-11-20', '2026-12-04', '2026-12-18', '2027-01-01']);
    expect(billDueDates(p4, '2026-12-01', '2027-06-01')).toEqual(['2026-12-04', '2026-12-18', '2027-01-01']);
    expect(billDueDates(p4, '2026-01-01', '2026-11-01')).toEqual([]); // nothing before the first
  });
  it('how many are left', () => {
    expect(installmentsLeft(p4, '2026-12-04')).toEqual({ left: 3, count: 4, last: '2027-01-01', next: '2026-12-04' });
    expect(installmentsLeft(p4, '2027-01-02').left).toBe(0);
  });
  it('monthly plans keep the day, clamped to short months', () => {
    expect(installmentDates(bill({ frequency: 'monthly', installments: { first: '2026-12-31', count: 3 } }))).toEqual(['2026-12-31', '2027-01-31', '2027-02-28']);
  });
  it('left out of your ongoing monthly bills, but still paid on their dates', () => {
    const rent = bill({ name: 'Rent', amount: 1000 });
    expect(monthlyBillsTotal([rent, p4])).toBe(1000);
    const paydays = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 11, 4 + i * 14)).toISOString().slice(0, 10));
    const withP4 = steadyBillsPlan({ balance: 0, bills: [rent, p4], txns: [], today: '2026-12-02', paydays });
    const without = steadyBillsPlan({ balance: 0, bills: [rent], txns: [], today: '2026-12-02', paydays });
    expect(withP4.perCheck).toBeGreaterThan(without.perCheck); // the 3 payments left need covering
  });
  it('the phone calendar repeats it only for the payments left', () => {
    expect(billsCalendar([p4], '2026-12-05')).toContain('RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=2');
    expect(billsCalendar([p4], '2027-01-05')).not.toContain('Afterpay');
  });
});
