import { describe, expect, it } from 'vitest';
import { allocateSavings, cashDates, forecastGoals } from './budget';
import { mustHitPlan } from './goalpace';
import { splitByWeights } from './savingsAccount';
import { findUpdate, parseReleases } from './updates';
import { billsLedger, comingOut, coverage, steadyBillsPlan } from './coverage';
import { billsCalendar } from './ics';
import { addDays } from './dates';
import { detectRecurring, summarizeMonth, withRentAsBill } from './analytics';
import { debtPlan, fitPayments, owedNow, withBillPayments } from './debt';
import { householdPlan, withPartner } from './household';
import { tightCheck } from './tight';
import { changeLine, changesBetween, mergeChanges, type Snapshot } from './why';
import { regularNotes } from './notes';
import { retireNow } from './retire';
import type { Bill, Debt, Goal, SharedHousehold, Transaction } from './types';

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
    ] as unknown as Goal[];
    const f = forecastGoals({ goals, contributions: [], savingsPerCheck: 150, perCheckAt: (k) => (k % 2 ? 260 : 90), cap: Infinity, monthlyNeeds: 1800, payday: '2027-01-01', apy: 3.5 });
    const ready = f.byGoal.get('em')!.ready!;
    expect(ready).toBeTruthy();
    expect(f.series.find((p) => p.date === ready)!.balance).toBeGreaterThanOrEqual(5299);
  });
});

const debt = (id: string, balance: number, apr: number, minPayment: number, more: Partial<Debt> = {}): Debt => ({
  id,
  name: id,
  kind: 'card',
  balance,
  balanceDate: '2026-12-01',
  apr,
  minPayment,
  createdAt: 0,
  ...more,
});

describe('debt payoff', () => {
  const list = [debt('Card', 1000, 24, 26), debt('Medical', 200, 0, 0, { kind: 'collections' })];
  it('puts minimums first, then everything on the front of the line, and pays exactly what is owed', () => {
    const p = debtPlan(list, [], { extraPerCheck: 50, order: 'small' }, '2027-01-08');
    expect(p.order).toEqual(['Medical', 'Card']);
    expect(p.checks[0]).toEqual({
      payday: '2027-01-08',
      direct: 62,
      byDebt: [
        { id: 'Card', amount: 12 },
        { id: 'Medical', amount: 50 },
      ],
    });
    expect(p.done.get('Medical')).toBe('2027-02-19');
    const paid = p.checks.reduce((s, c) => s + c.direct, 0);
    expect(paid).toBeCloseTo(p.total + p.interest, 1);
    expect(p.checks.at(-1)!.direct).toBeLessThanOrEqual(62);
    expect(debtPlan(list, [], { extraPerCheck: 50, order: 'rate' }, '2027-01-08').interest).toBeLessThan(p.interest);
    expect(debtPlan(list, [], { extraPerCheck: 75, order: 'small' }, '2027-01-08').freeDate! < p.freeDate!).toBe(true);
  });
  it('never sets a minimum aside twice when it is already a bill', () => {
    const p = debtPlan([{ ...list[0], billId: 'x' }], [], { extraPerCheck: 20, order: 'small' }, '2027-01-08');
    expect(p.checks[0].direct).toBe(20);
    expect(p.minimums).toBe(0);
  });
  it('says so when it would never be paid off, and handles payments, settlements and connected cards', () => {
    expect(debtPlan([debt('Big', 10000, 29, 5)], [], { extraPerCheck: 0, order: 'small' }, '2027-01-08').freeDate).toBeNull();
    expect(owedNow(debt('c', 900, 0, 0, { settleFor: 400, payments: [{ id: 'p', date: '2026-12-10', amount: 100 }] }), [])).toBe(300);
    expect(owedNow(debt('c', 900, 0, 0, { accountId: 'a' }), [{ id: 'a', name: 'V', type: 'credit', balance: 512.5 }])).toBe(512.5);
  });
});

describe('shared household', () => {
  const h: SharedHousehold = { on: true, name: 'Sam', netPerCheck: 1500, frequency: 'biweekly', nextPayday: '2026-07-10', split: 'even', savingsPerCheck: 50 };
  it('is invisible when off', () => {
    expect(householdPlan({ ...h, on: false }, [rent()], 1500)).toBeNull();
    expect(withPartner([rent()], null, null, '2026-07-01')).toEqual([rent()]);
  });
  it('splits the bills and every bill still gets paid from both paychecks', () => {
    const p = householdPlan(h, [rent()], 1500)!;
    expect(p.sharePct).toBe(50);
    expect(p.theirBillsPerCheck).toBe(208); // 900 × 12 ÷ 26 ÷ 2, rounded up
    expect(householdPlan({ ...h, split: 'income', netPerCheck: 500 }, [rent()], 1500)!.sharePct).toBe(25);
    const all = withPartner([rent()], h, p, '2026-06-28');
    const solo = steadyBillsPlan({ balance: 900, bills: [rent()], txns: [], today: '2026-06-28', paydays });
    const both = steadyBillsPlan({ balance: 900, bills: all, txns: [], today: '2026-06-28', paydays });
    expect(both.base).toBeLessThan(solo.base * 0.55);
    // play a year forward with real deposits and withdrawals: the account never goes under
    const l = billsLedger({ balance: 900, bills: all, txns: [], today: '2026-06-28', paydays, mode: 'even', perCheck: both.perCheck, steady: both });
    expect(Math.min(...l.map((c) => c.after))).toBeGreaterThanOrEqual(0);
  });
});

describe('tight checks', () => {
  const row = (payday: string, bills: number, names: string[] = []) => ({ payday, net: 1400, bills, essentials: 240, debt: 0, names });
  it('finds the check and what the ones before it can hold back', () => {
    const t = tightCheck([row('2027-01-08', 500), row('2027-01-22', 500), row('2027-01-29', 1160, ['Rent', 'Car Insurance'])], 10)!;
    expect(t).toMatchObject({ payday: '2027-01-29', left: 0, need: 140, checks: 2, perCheck: 70, names: ['Rent', 'Car Insurance'] });
    expect(tightCheck([row('a', 500), row('b', 600)], 10)).toBeNull();
    expect(tightCheck([row('a', 1160), row('b', 1160)], 10)!.checks).toBe(0);
  });
});

describe('why did this change', () => {
  const snap = (o: Partial<Snapshot> = {}): Snapshot => ({
    payday: 'p',
    billsAmt: 650,
    savings: 300,
    net: 1400,
    hours: 80,
    paid: false,
    debt: 0,
    topUp: 0,
    mode: 'even',
    balance: 500,
    accountName: 'USAA Bills',
    bills: { u: { n: 'Utilities', amt: 130, day: 20, late: 0 } },
    goals: {},
    partner: 0,
    prefs: '',
    ...o,
  });
  it('names the bill that moved the number', () => {
    const c = changesBetween(snap(), snap({ billsAmt: 660, bills: { u: { n: 'Utilities', amt: 150, day: 20, late: 0 } } }), '2027-01-01');
    expect(changeLine(c[0])).toBe('Up $10 to $660: Utilities went from $130 to $150.');
  });
  it('explains pay and savings, and stays quiet when nothing really moved', () => {
    const c = changesBetween(snap(), snap({ net: 1250, hours: 72, savings: 250 }), '2027-01-01');
    expect(c.map(changeLine)).toEqual(['Down $150 to $1,250: your hours went from 80 to 72.', 'Down $50 to $250: take-home went from $1,400 to $1,250.']);
    expect(changesBetween(snap(), snap({ balance: 200 }), '2027-01-01')).toEqual([]);
    expect(changesBetween(snap(), snap({ payday: 'q', net: 1700, savings: 500 }), '2027-01-01')).toEqual([]);
  });
});

describe('field notes, retirement and missed bills', () => {
  const tx = (date: string, amount: number, category: string, merchant: string) =>
    ({ id: date + merchant + amount, accountId: 'a', date, description: merchant, merchant, amount, category, importId: null, excluded: false, note: '' }) as Transaction;
  it('has something every week, and dismissing one week does not hide the next', () => {
    const txns = Array.from({ length: 60 }, (_, k) => tx(addDays('2026-12-24', -k), k === 6 ? -90 : -20, 'groceries', 'King Soopers'));
    const at = (asOf: string) => regularNotes({ txns, bills: [rent()], goals: [], contributions: [], receipts: [], asOf, isPaid: () => false });
    const a = at('2026-12-24');
    expect(a.find((n) => n.id.startsWith('week:'))!.title).toBe('Last Week: $210, $70 More than Usual');
    expect(a.length).toBeGreaterThanOrEqual(3);
    // rent sent by Venmo last week changes nothing
    const withRent = regularNotes({
      txns: [...txns, tx('2026-12-15', -760, 'p2p', 'VENMO PAYMENT')],
      bills: [rent()],
      goals: [],
      contributions: [],
      receipts: [],
      asOf: '2026-12-24',
      isPaid: () => false,
    });
    expect(withRent.find((n) => n.id.startsWith('week:'))!.title).toBe('Last Week: $210, $70 More than Usual');
    expect(at('2026-12-31').some((n) => a.some((x) => x.id === n.id && x.when === 'week'))).toBe(false);
  });
  it('grows a typed-in retirement balance by each paycheck since', () => {
    const r = { id: 'r', name: 'Roth', balance: 500, asOf: '2026-12-01', perCheck: 40, createdAt: 0 };
    expect(retireNow([r], [], '2026-12-26', '2026-12-25')[0]).toMatchObject({ balance: 580, added: 80, live: false });
    expect(retireNow([{ ...r, accountId: 'x' }], [{ id: 'x', name: 'R', type: 'retirement', balance: 612 }], '2026-12-26', '2026-12-25')[0].balance).toBe(612);
  });
  it('puts a bill you marked Not Paid back in the plan after its due date', () => {
    const b = bill('Discord', 10, 24, { notPaidFor: '2026-12-24' });
    expect(comingOut(b, '2026-12-28', '2027-01-10')).toEqual([{ due: '2026-12-24', date: '2026-12-28', overdue: true }]);
    expect(comingOut({ ...b, notPaidFor: null }, '2026-12-28', '2027-01-10')).toEqual([]);
  });
});

describe('new bills are only ones you do not have', () => {
  const tx = (date: string, amount: number, description: string, category: string) =>
    ({ id: date + description + amount, accountId: 'a', date, description, merchant: '', amount, category, importId: null, excluded: false, note: '' }) as Transaction;
  const months = ['2026-09', '2026-10', '2026-11', '2026-12'];
  const txns = months.flatMap((m) => [
    tx(`${m}-01`, -740, 'VENMO PAYMENT', 'p2p'),
    tx(`${m}-12`, -9, 'LEMONADE INS', 'insurance'),
    tx(`${m}-20`, -14, 'LEMONADE INS', 'insurance'),
    tx(`${m}-17`, -11.99, 'SPOTIFY USA', 'subscriptions'),
  ]);
  const scan = (bills: Bill[]) => detectRecurring(txns, bills, '2026-12-24', { thorough: true }).map((r) => `${r.name} ${r.amount}`);
  it('skips rent sent by Venmo and both Lemonade bills, and still finds Spotify', () => {
    expect(scan([rent(), bill('Lemonade', 9, 12), { ...bill('Lemonade', 14, 20), id: 'l2' }]).map((x) => x.split(' ')[0])).toEqual(['Spotify']);
  });
  it('still offers the second Lemonade bill when only one is entered', () => {
    expect(scan([rent(), bill('Lemonade', 9, 12)]).some((x) => /Lemonade.* 14$/.test(x))).toBe(true);
  });
});

describe('rent sent by Venmo in Spending', () => {
  const tx = (amount: number, category = 'p2p', description = 'VENMO PAYMENT') =>
    ({ id: `${description}${amount}${category}`, accountId: 'a', date: '2026-12-01', description, merchant: '', amount, category, importId: null, excluded: false, note: '' }) as Transaction;
  it('counts under bills, and nothing else moves', () => {
    const raw = [tx(-740), tx(-25), tx(-800, 'dining'), tx(-60, 'groceries', 'KING SOOPERS')];
    const s = summarizeMonth(withRentAsBill(raw, [rent()]), '2026-12');
    expect(s.byCategory).toEqual({ housing: 740, p2p: 25, dining: 800, groceries: 60 });
    expect(s.byGroup.bills).toBe(740);
    expect(s.spending).toBe(summarizeMonth(raw, '2026-12').spending);
    expect(withRentAsBill(raw, [bill('Rent', 900, 1)])).toEqual(raw);
  });
});

describe('debt payments that do not go exactly to plan', () => {
  const list = [debt('Card', 1000, 0, 26), debt('Medical', 200, 0, 0, { kind: 'collections' })];
  it('a check short on room pays every minimum first and trims the extra', () => {
    const p = debtPlan(list, [], { extraPerCheck: 50, order: 'small' }, '2027-01-08');
    expect(fitPayments(p.checks[0], p.order, 62)).toEqual(p.checks[0].byDebt);
    const cut = fitPayments(p.checks[0], p.order, 30);
    expect(cut.reduce((s, x) => s + x.amount, 0)).toBeCloseTo(30);
    expect(cut.find((x) => x.id === 'Card')!.amount).toBe(12);
    expect(fitPayments(undefined, [], 30)).toEqual([]);
  });
  it('a minimum paid through a bill lowers the balance you typed in, once per due date', () => {
    const d = debt('Card', 500, 0, 40, { billId: 'Card bill' });
    const b = bill('Card bill', 40, 10);
    expect(owedNow(withBillPayments(d, [b], '2027-01-15'), [])).toBe(420);
    expect(owedNow(withBillPayments(withBillPayments(d, [b], '2027-01-15'), [b], '2027-01-15'), [])).toBe(420);
    expect(owedNow(withBillPayments(d, [{ ...b, notPaidFor: '2027-01-10' }], '2027-01-15'), [])).toBe(460);
  });
});

describe('several changes in one day', () => {
  const c = (from: number, to: number, date = '2026-12-25') => ({ id: `bills|${date}|${from}|${to}`, key: 'bills' as const, date, payday: '2027-01-08', from, to, reasons: [`r${to}`] });
  it('are one line, or none when the number came back', () => {
    const r = mergeChanges([c(650, 660)], [c(660, 680)]);
    expect(r.remove).toEqual([c(650, 660).id]);
    expect(r.put).toMatchObject([{ from: 650, to: 680, reasons: ['r660', 'r680'] }]);
    expect(mergeChanges([c(650, 660)], [c(660, 650)]).put).toEqual([]);
    expect(mergeChanges([c(650, 660, '2026-12-20')], [c(660, 680)]).remove).toEqual([]);
    expect(mergeChanges([c(650, 660, '2026-12-20')], [c(650, 660)]).put).toEqual([]);
  });
});

it('counts a bill a week from today, and rent as what you really send', () => {
  const bills = [bill('Rent', 900, 1, { toRoommate: true }), bill('Internet', 100, 14, { yourSharePct: 50, fromRent: true })];
  const n = regularNotes({ txns: [], bills, goals: [], contributions: [], receipts: [], asOf: '2026-12-25', isPaid: () => false }).find((x) => x.id.startsWith('ahead-bills'))!;
  expect(n.title).toBe('1 Bill in the Next 7 Days: $850');
});

describe('the last cents of a goal', () => {
  const trips = [
    { id: 't1', name: 'Trip 1', target: 1000, targetDate: '2027-02-11', mustHit: true, priority: 2, createdAt: 1 },
    { id: 't2', name: 'Trip 2', target: 1000, targetDate: '2027-05-13', mustHit: true, priority: 2, createdAt: 2 },
    { id: 'em', name: 'Bedrock', target: 5300, isEmergency: true, priority: 3, createdAt: 0 },
  ] as unknown as Goal[];
  // five goals like a real set: a trip $113.55 short, two more trips, a move and the emergency fund
  const real = [
    ...trips.slice(0, 2),
    { id: 't3', name: 'Trip 3', target: 1000, targetDate: '2027-08-19', mustHit: true, priority: 2, createdAt: 3 },
    { id: 'mv', name: 'Moving', target: 1500, targetDate: '2027-11-27', mustHit: true, priority: 2, createdAt: 4 },
    trips[2],
  ] as Goal[];
  const start = [
    ['t1', 886.45],
    ['t2', 28],
    ['em', 184.45],
  ].map(([goalId, amount]) => ({ id: `${goalId}`, goalId, amount, date: '2026-12-18', note: '', paycheckId: null })) as never[];
  it('get covered by the next checks, whatever each one saves: ready on time, first in line, at its whole cost', () => {
    const wrong: number[] = [];
    for (let save = 150; save <= 420; save++) {
      const f = forecastGoals({
        goals: real,
        contributions: start,
        firstAllocations: [
          { goalId: 't1', amount: 113, reason: '' },
          { goalId: 't2', amount: 96, reason: '' },
          { goalId: 'em', amount: 61, reason: '' },
        ],
        savingsPerCheck: save,
        perCheckAt: () => save,
        cap: Infinity,
        monthlyNeeds: 1850,
        payday: '2027-01-01',
        apy: 3.44,
        startBalance: 1098.9,
      });
      const a = f.byGoal.get('t1')!.ready;
      if (!a || a > '2027-02-11' || a > (f.byGoal.get('t2')!.ready ?? '9') || f.withdrawals[0].amount !== 1000) wrong.push(save);
      for (const w of f.withdrawals) {
        const g = real.find((x) => x.id === w.goalId)!;
        if (f.byGoal.get(g.id)!.ready && w.amount !== g.target) wrong.push(save);
      }
    }
    expect(wrong).toEqual([]);
  });
  it('a check that can finish the goal does, and the split still adds up', () => {
    const mh = mustHitPlan(real, (id) => ({ t1: 886.45, t2: 28 })[id] ?? 0, '2027-01-01').thisCheck;
    const al = allocateSavings(500, real, start, 1850, '2027-01-01', mh);
    expect(al.reduce((s, a) => s + a.amount, 0)).toBeCloseTo(500, 6);
    expect(al.find((a) => a.goalId === 't1')!.amount).toBe(113.55);
    // and the real transfer lands the same way
    const got = splitByWeights(
      500,
      al.map((a) => ({ goalId: a.goalId, w: a.amount })),
    );
    for (const a of al) expect(got.find((x) => x.goalId === a.goalId)!.amount).toBe(a.amount);
  });
  it('any mix of cents still adds up to the savings and never overfills a goal', () => {
    for (let c = 0; c < 400; c++) {
      const bal = { t1: 700 + ((c * 37.13) % 299), t2: (c * 71.77) % 999, em: (c * 13.31) % 900 } as Record<string, number>;
      const cs = Object.entries(bal).map(([goalId, v]) => ({ id: goalId, goalId, amount: Math.round(v * 100) / 100, date: '2026-12-18', note: '', paycheckId: null }));
      const amount = 20 + ((c * 17) % 500);
      const al = allocateSavings(amount, trips, cs, 1800, '2027-01-01', mustHitPlan(trips, (id) => cs.find((x) => x.goalId === id)!.amount, '2027-01-01').thisCheck);
      expect(al.reduce((s, a) => s + a.amount, 0)).toBeCloseTo(amount, 6);
      const dep = splitByWeights(
        amount,
        al.map((a) => ({ goalId: a.goalId, w: a.amount })),
      );
      for (const a of al) expect(dep.find((x) => x.goalId === a.goalId)!.amount).toBe(a.amount);
      for (const a of al) {
        const left = Math.round((trips.find((g) => g.id === a.goalId)!.target - cs.find((x) => x.goalId === a.goalId)!.amount - a.amount) * 100) / 100;
        expect(left).toBeGreaterThanOrEqual(0); // never a cent more than it needs
      }
    }
  });
});

it('the same build number with newer fixes counts as an update; the same copy does not', () => {
  const sha = (x: string) => x.repeat(40);
  const rel = (n: number, c: string) => ({
    tag_name: `build-${n}`,
    name: null,
    published_at: null,
    prerelease: true,
    draft: false,
    html_url: '',
    body: `Built from \`b\` at ${sha(c)}.`,
    assets: [{ name: 'Pebbles.apk', browser_download_url: 'u', size: 1 }],
  });
  const list = parseReleases([rel(100, 'b'), rel(99, 'a')], { apk: 'Pebbles.apk', exe: 'x' });
  expect(findUpdate(list, 100, 'android', sha('a'))?.build).toBe(100);
  expect(findUpdate(list, 100, 'android', sha('b'))).toBeNull();
  expect(findUpdate(list, 100, 'android')).toBeNull();
  expect(findUpdate(list, 101, 'android', sha('a'))).toBeNull();
});
