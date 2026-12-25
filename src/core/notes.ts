// Field notes that are there every week: what last week looked like, what's coming, and how the month is going.
import { addDays, addMonths, diffDays, fmtDay, fmtMonth, fmtShort, monthKey } from './dates';
import { categoryOf } from './categories';
import { paysKnownBill } from './analytics';
import { cashDates } from './budget';
import { cashAmount } from './coverage';
import { cleanMerchant } from './statements';
import { isPartnerBill } from './household';
import { exactUsd, usd } from './money';
import type { Insight } from './insights';
import type { Bill, Contribution, Goal, ISODate, Receipt, Transaction } from './types';

export interface NoteInput {
  txns: Transaction[];
  bills: Bill[];
  goals: Goal[];
  contributions: Contribution[];
  receipts: Receipt[];
  asOf: ISODate;
  /** still to come out: bill names Pebbles already counts as paid are left out */
  isPaid: (b: Bill, due: ISODate) => boolean;
  nextGoal?: { name: string; date: ISODate } | null;
  tight?: { payday: ISODate; left: number; perCheck: number; checks: number } | null;
  debt?: { total: number; paidThisMonth: number; freeDate: ISODate | null } | null;
}

const EVERYDAY = ['groceries', 'gas'];
const everyday = (t: Transaction) => t.amount < 0 && !t.excluded && !t.dupOf && (categoryOf(t.category).group === 'personal' || EVERYDAY.includes(t.category));
const total = (list: Transaction[]) => Math.round(list.reduce((s, t) => s - t.amount, 0) * 100) / 100;
const nameOf = (t: Transaction) => t.merchant || cleanMerchant(t.description);
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

export function regularNotes(i: NoteInput): Insight[] {
  const out: Insight[] = [];
  const { txns, asOf } = i;
  const note = (n: Omit<Insight, 'monthlyImpact'>) => out.push({ monthlyImpact: 0, ...n });
  // weeks run Sunday to Saturday, like the calendar in Pebbles
  const sunday = addDays(asOf, -new Date(`${asOf}T12:00:00`).getDay());
  // rent sent by Venmo is a bill, not a week's spending
  const spend = txns.filter((t) => everyday(t) && !i.bills.some((b) => paysKnownBill(t, b)));
  const week = (k: number) => spend.filter((t) => t.date >= addDays(sunday, -7 * k) && t.date < addDays(sunday, -7 * (k - 1)));
  const oldest = txns.reduce((m, t) => (t.date < m ? t.date : m), asOf);
  const last = week(1);
  const wk = addDays(sunday, -7);

  if (oldest <= wk) {
    // how last week compared with the weeks before it
    const before = [2, 3, 4, 5, 6, 7].filter((k) => addDays(sunday, -7 * k) >= oldest).map((k) => total(week(k)));
    const now = total(last);
    const usual = before.length ? before.reduce((a, b) => a + b, 0) / before.length : null;
    const range = `${fmtShort(wk)} – ${fmtShort(addDays(sunday, -1))}`;
    if (now > 0 || usual) {
      const d = usual != null ? now - usual : 0;
      const same = usual == null || Math.abs(d) < Math.max(10, usual * 0.1);
      note({
        id: `week:${wk}`,
        when: 'week',
        kind: same ? 'keep' : d > 0 ? 'heads_up' : 'win',
        title: `Last Week: ${usd(now, true)}${same ? '' : `, ${usd(Math.abs(d), true)} ${d > 0 ? 'More' : 'Less'} than Usual`}`,
        body: `${range}, on groceries, gas and fun.${usual != null ? ` Your usual week is about ${usd(usual, true)}.` : ''}`,
        priority: 90,
      });
    }
    const big = [...last].sort((a, b) => a.amount - b.amount)[0];
    if (big && -big.amount >= 20)
      note({ id: `week-big:${wk}`, when: 'week', kind: 'info', title: `Biggest Buy Last Week: ${nameOf(big)}`, body: `${usd(-big.amount)} on ${fmtDay(big.date)}.`, priority: 88 });
    if (last.length) {
      const days = new Set(last.map((t) => t.date));
      const quiet = 7 - days.size;
      if (quiet >= 2) note({ id: `week-quiet:${wk}`, when: 'week', kind: 'keep', title: `${quiet} Days You Didn’t Spend Anything`, body: `Last week, ${range}.`, priority: 86 });
    }
  }

  // this month so far, against the same days of last month
  const month = monthKey(asOf);
  const day = asOf.slice(8);
  if (Number(day) >= 7 && oldest <= `${addMonths(month, -1)}-01`) {
    const now = total(spend.filter((t) => monthKey(t.date) === month && t.date <= asOf));
    const then = total(spend.filter((t) => monthKey(t.date) === addMonths(month, -1) && t.date.slice(8) <= day));
    const d = now - then;
    if (then > 0 && Math.abs(d) >= 15)
      note({
        id: `pace:${sunday}`,
        when: 'month',
        kind: d > 0 ? 'heads_up' : 'win',
        title: `${fmtMonth(month).split(' ')[0]} Is Running ${usd(Math.abs(d), true)} ${d > 0 ? 'Higher' : 'Lower'}`,
        body: `${usd(now, true)} so far on groceries, gas and fun. By this day last month it was ${usd(then, true)}.`,
        priority: 60,
      });
  }

  // what's coming
  const due = i.bills
    .filter((b) => b.active && !isPartnerBill(b))
    .flatMap((b) => cashDates(b, asOf, addDays(asOf, 8)).map((x) => ({ b, ...x })))
    .filter((x) => !i.isPaid(x.b, x.due))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (due.length)
    note({
      id: `ahead-bills:${sunday}`,
      when: 'ahead',
      kind: 'heads_up',
      title: `${due.length} Bill${due.length === 1 ? '' : 's'} in the Next 7 Days: ${usd(
        due.reduce((s, x) => s + cashAmount(x.b, i.bills, x.due), 0),
        true,
      )}`,
      body: `${list(due.map((x) => `${x.b.name} ${fmtShort(x.date)}`))}.`,
      priority: 84,
    });
  else if (i.bills.some((b) => b.active)) note({ id: `ahead-bills:${sunday}`, when: 'ahead', kind: 'win', title: 'No Bills in the Next 7 Days', body: 'Nothing is due this week.', priority: 50 });
  if (i.tight)
    note({
      id: `ahead-tight:${i.tight.payday}`,
      when: 'ahead',
      kind: 'heads_up',
      title: `The ${fmtShort(i.tight.payday)} Check Will Be Tight`,
      body: `${i.tight.left >= 0 ? `It leaves about ${usd(i.tight.left, true)} after bills and basics.` : `It comes up ${usd(-i.tight.left, true)} short.`}${i.tight.checks ? ` Holding back ${usd(i.tight.perCheck, true)} from ${i.tight.checks === 1 ? 'the check before it' : `${i.tight.checks} checks before it`} covers it.` : ''}`,
      priority: 95,
    });
  if (i.nextGoal)
    note({
      id: `ahead-goal:${i.nextGoal.name}:${i.nextGoal.date}`,
      when: 'ahead',
      kind: 'save',
      title: `${i.nextGoal.name} Is Next to Fill Up`,
      body: `At this pace it’s fully saved on ${fmtDay(i.nextGoal.date)}.`,
      priority: 56,
    });

  // savings: this month against last
  const put = (m: string) => i.contributions.filter((c) => c.amount > 0 && c.kind !== 'interest' && monthKey(c.date) === m).reduce((s, c) => s + c.amount, 0);
  const saved = put(month);
  if (saved > 0) {
    const prev = put(addMonths(month, -1));
    note({
      id: `saved:${month}:${Math.round(saved)}`,
      when: 'month',
      kind: 'win',
      title: `${exactUsd(saved)} Saved in ${fmtMonth(month).split(' ')[0]}`,
      body: prev > 0 ? `Last month was ${exactUsd(prev)}.` : 'It all went toward your goals.',
      priority: 58,
    });
  }
  if (i.debt && i.debt.paidThisMonth > 0)
    note({
      id: `debt:${month}:${Math.round(i.debt.paidThisMonth)}`,
      when: 'month',
      kind: 'win',
      title: `${usd(i.debt.paidThisMonth, true)} of Debt Paid Off This Month`,
      body: `${usd(i.debt.total, true)} to go${i.debt.freeDate ? `, gone by ${fmtMonth(monthKey(i.debt.freeDate))}` : ''}.`,
      priority: 59,
    });

  // the same item, at the same store, for a different price than the time before
  const seen = new Map<string, { price: number; date: ISODate }>();
  let move: { name: string; store: string; from: number; to: number; date: ISODate } | null = null;
  for (const r of [...i.receipts].sort((a, b) => a.date.localeCompare(b.date)))
    for (const it of r.items) {
      if (!(it.price > 0) || !(it.qty > 0) || it.lowConfidence || it.deal) continue;
      const k = `${r.store}|${it.desc || it.key}|${it.pack ?? ''}`;
      const each = Math.round((it.price / it.qty) * 100) / 100;
      const was = seen.get(k);
      if (was && was.date < r.date && diffDays(asOf, r.date) <= 14 && Math.abs(each - was.price) >= Math.max(0.25, was.price * 0.08)) {
        if (!move || Math.abs(each - was.price) > Math.abs(move.to - move.from)) move = { name: it.name, store: r.store, from: was.price, to: each, date: r.date };
      }
      seen.set(k, { price: each, date: r.date });
    }
  if (move)
    note({
      id: `price:${move.name}:${move.date}`,
      when: 'week',
      kind: move.to > move.from ? 'heads_up' : 'win',
      title: `${move.name} Went ${move.to > move.from ? 'Up' : 'Down'} to ${usd(move.to)}`,
      body: `It was ${usd(move.from)} the time before at ${move.store}.`,
      priority: 48,
    });
  return out;
}
