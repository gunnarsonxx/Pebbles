import { describe, expect, it } from 'vitest';
import { cashDates, forecastGoals } from './budget';
import { billsLedger, comingOut, coverage, steadyBillsPlan } from './coverage';
import { billsCalendar } from './ics';
import { addDays } from './dates';
import type { Bill, Goal, Transaction } from './types';

const bill = (name: string, amount: number, dueDay: number, more: Partial<Bill> = {}): Bill =>
  ({ id: name, name, amount, dueDay, frequency: 'monthly', dueMonth: null, anchorDate: null, category: 'housing', autopay: true, active: true, matchPattern: '', createdAt: 0, ...more }) as Bill;
const rent = (late?: number) => bill('Rent', 900, 1, { toRoommate: true, sendDaysLate: late });
// a payday lands on Jan 2, right after rent is due
const paydays = Array.from({ length: 28 }, (_, k) => addDays('2026-07-02', k * 14));

describe('sending rent a few days late', () => {
  it('moves the money, not the due date', () => {
    expect(cashDates(rent(4), '2026-07-01', '2026-09-01')).toEqual([
      { due: '2026-07-01', date: '2026-07-05' },
      { due: '2026-08-01', date: '2026-08-05' },
    ]);
    expect(cashDates({ ...rent(4), toRoommate: undefined }, '2026-07-01', '2026-07-02')[0].date).toBe('2026-07-01');
  });
  it('lets the payday in between pay it, so less is needed up front', () => {
    const plan = (late: number) => steadyBillsPlan({ balance: 100, bills: [rent(late)], txns: [], today: '2026-06-28', paydays });
    expect(plan(0).shortNow).toBe(800);
    expect(plan(4).shortNow).toBe(0);
    expect(plan(4).shouldHave).toBeLessThan(plan(0).shouldHave);
    expect(plan(4).base).toBe(plan(0).base); // the same bills cost the same
    const l = billsLedger({ balance: 100, bills: [rent(4)], txns: [], today: '2026-06-28', paydays, mode: 'due_dates', perCheck: 0 });
    expect(l[0].bills).toEqual([{ name: 'Rent', date: '2026-07-05', amount: 900 }]);
  });
  it('stays in the plan until it is sent, even past the day you meant to send it', () => {
    const next = (today: string) => comingOut(rent(4), today, addDays(today, 40))[0];
    expect(next('2026-07-03')).toEqual({ due: '2026-07-01', date: '2026-07-05', overdue: false });
    expect(next('2026-07-07')).toEqual({ due: '2026-07-01', date: '2026-07-07', overdue: true });
    const acct = { id: 'b', name: 'Bills', type: 'checking', balance: 1000 } as never;
    const cov = (txns: Transaction[], b = rent(4)) =>
      coverage({ billsAccount: acct, spendingAccount: null, bills: [b], txns, today: '2026-07-07', nextPayday: '2026-07-16', followingPayday: '2026-07-30', essentialsMonthly: 0 }).bills!;
    expect(cov([]).dueBeforePayday).toBe(900);
    expect(cov([], { ...rent(4), paidThrough: '2026-07-01' }).dueBeforePayday).toBe(0);
    const venmo = { id: 't', date: '2026-07-05', amount: -900, description: 'VENMO PAYMENT', merchant: 'Venmo', category: 'p2p' } as Transaction;
    expect(cov([venmo]).dueBeforePayday).toBe(0);
  });
  it('puts the send day on the calendar', () => {
    const ics = billsCalendar([rent(4)], '2026-07-03');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260705');
    expect(ics).toContain('BYMONTHDAY=5');
  });
});

describe('goal dates and the savings graph agree', () => {
  it('a goal is never ready before the savings hold its amount', () => {
    const goals = [
      { id: 'em', name: 'Bedrock', target: 5300, isEmergency: true, priority: 3, createdAt: 0 },
      { id: 'trip', name: 'Trip', target: 800, targetDate: '2027-03-10', mustHit: true, priority: 2, createdAt: 1 },
    ] as Goal[];
    const f = forecastGoals({ goals, contributions: [], savingsPerCheck: 150, perCheckAt: (k) => (k % 2 ? 260 : 90), cap: Infinity, monthlyNeeds: 1800, payday: '2027-01-01', apy: 3.5 });
    const ready = f.byGoal.get('em')!.ready!;
    expect(ready).toBeTruthy();
    expect(f.series.find((p) => p.date === ready)!.balance).toBeGreaterThanOrEqual(5299);
  });
});
