import { describe, expect, it } from 'vitest';
import { cashDates } from './budget';
import { comingOut, steadyBillsPlan } from './coverage';
import { addDays } from './dates';
import { waysOut, withDueDay, type Need } from './flex';
import { billsCalendar } from './ics';
import type { Bill } from './types';

const bill = (name: string, amount: number, dueDay: number, x: Partial<Bill> = {}) =>
  ({ id: name, name, amount, dueDay, dueMonth: null, anchorDate: null, frequency: 'monthly', category: 'x', autopay: true, active: true, matchPattern: '', ...x }) as Bill;
const today = '2027-01-04';
const paydays = Array.from({ length: 60 }, (_, k) => addDays('2027-01-15', k * 14));
const plan = (bills: Bill[], balance: number) => steadyBillsPlan({ balance, bills, txns: [], today, paydays: paydays.slice(0, 28), cushion: 0 });
const need =
  (balance: number) =>
  (bills: Bill[]): Need => {
    const s = plan(bills, balance);
    return { gap: Math.max(0, s.shouldHave - balance), short: s.shortNow, worst: s.bufferFor, perCheck: s.perCheck, topUp: s.catchUp };
  };
const rent = bill('Rent', 900, 1, { toRoommate: true });
const bills = [rent, bill('Car', 150, 1), bill('Power', 100, 20)];
const short = (by: number) => Math.round((plan(bills, 5000).shouldHave - by) * 100) / 100;

describe('ways around a top-up', () => {
  it('rent waits for payday only in the months that need it, never into late fees, and the top-up is gone', () => {
    const bal = short(60);
    expect(plan(bills, bal).catchUp).not.toBeNull();
    const w = waysOut({ bills, need: need(bal), paydays, txns: [], today })[0];
    expect([w.kind, w.name, w.clears]).toEqual(['wait', 'Rent', true]);
    expect(w.waits.length).toBeLessThan(6);
    for (const x of w.waits) {
      expect(paydays).toContain(x.to);
      expect(x.to <= addDays(x.due, 6)).toBe(true);
    }
    const after = plan([w.bill, bills[1], bills[2]], bal);
    expect(after.catchUp).toBeNull();
    expect(after.shortNow).toBe(0);
    expect(after.lowest).toBeGreaterThanOrEqual(-0.005);
    expect(after.perCheck).toBe(plan(bills, bal).base);
  });

  it('a bill that can’t wait is offered a new due date instead', () => {
    const fixed = bills.map((b) => (b === rent ? { ...b, toRoommate: false } : b));
    const bal = Math.round((plan(fixed, 5000).shouldHave - 20) * 100) / 100;
    const w = waysOut({ bills: fixed, need: need(bal), paydays, txns: [], today });
    expect(w.length).toBeGreaterThan(0);
    expect(w.every((x) => x.kind === 'move' && x.clears)).toBe(true);
    expect(
      plan(
        fixed.map((b) => (b.id === w[0].bill.id ? w[0].bill : b)),
        bal,
      ).catchUp,
    ).toBeNull();
  });

  it('short before payday: only offers a bill that can really wait until then', () => {
    const soon = [bill('Rent', 900, 10, { toRoommate: true }), bill('Car', 150, 6)];
    const w = waysOut({ bills: soon, need: need(400), paydays, txns: [], today })[0];
    expect(w.waits[0]).toEqual({ due: '2027-01-10', to: '2027-01-15' });
    expect(need(400)(soon).short).toBe(650);
    expect(w.after.short).toBe(0);
    const far = [bill('Rent', 900, 5, { toRoommate: true }), bill('Car', 150, 6)];
    expect(waysOut({ bills: far, need: need(400), paydays, txns: [], today }).every((x) => x.kind === 'move' || x.after.short === 650)).toBe(true);
  });

  it('says nothing when there’s no top-up', () => {
    expect(waysOut({ bills, need: need(5000), paydays, txns: [], today })).toEqual([]);
  });

  it('one moved payment: only that month changes, and it stays listed until it’s sent', () => {
    const b = { ...rent, sendMoves: [{ due: '2027-02-01', days: 4 }] };
    expect(cashDates(b, '2027-01-15', '2027-04-01').map((x) => x.date)).toEqual(['2027-02-05', '2027-03-01']);
    expect(cashDates(b, '2027-02-02', '2027-02-05')).toEqual([]);
    expect(comingOut(b, '2027-02-06', '2027-02-20')).toEqual([{ due: '2027-02-01', date: '2027-02-06', overdue: true }]);
    expect(comingOut(b, '2027-03-03', '2027-03-20')).toEqual([]);
    const cal = billsCalendar([b], '2027-01-15');
    expect(cal).toContain('EXDATE;VALUE=DATE:20270201');
    expect(cal).toContain('DTSTART;VALUE=DATE:20270205');
  });

  it('a new due date doesn’t ask for this month’s payment again', () => {
    expect(withDueDay(bill('Car', 150, 1), 5, [], [], '2027-01-04').paidThrough).toBe('2027-01-05');
    expect(withDueDay(bill('Car', 150, 1), 5, [], [], '2027-01-01').paidThrough).toBeNull();
  });
});
