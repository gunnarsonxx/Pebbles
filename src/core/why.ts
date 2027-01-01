// "Why did this change?" Pebbles keeps what a number was worked out from; when it moves, the difference is the reason.
import { fmtShort } from './dates';
import { usd } from './money';
import type { Change, ISODate } from './types';

export interface Snapshot {
  payday: ISODate; // the check these numbers are for
  billsAmt: number; // what the check puts toward bills
  savings: number;
  net: number;
  hours: number;
  paid: boolean; // the real deposit or stub replaced the estimate
  debt: number;
  topUp: number;
  mode: string;
  balance: number | null; // the Bills account
  accountName: string;
  bills: Record<string, { n: string; amt: number; day: number; late: number; mv?: string; temp?: boolean }>;
  goals: Record<string, { n: string; t: number; d: string | null; b: number }>;
  partner: number;
  prefs: string; // the budget sliders
}

const m = (v: number) => usd(v, Number.isInteger(v));

function billReasons(a: Snapshot, b: Snapshot): string[] {
  const out: string[] = [];
  for (const [id, x] of Object.entries(b.bills)) {
    const was = a.bills[id];
    if (!was) out.push(`${x.n} (${m(x.amt)}) was added`);
    else if (Math.abs(was.amt - x.amt) >= 0.01) out.push(`${x.n} went from ${m(was.amt)} to ${m(x.amt)}`);
    else if (was.day !== x.day) out.push(`${x.n} moved to a different due date`);
    else if (was.late !== x.late) out.push(x.late ? `${x.n} is now sent ${x.late} day${x.late === 1 ? '' : 's'} after it’s due` : `${x.n} is sent on its due date again`);
    else if ((was.mv ?? '') !== (x.mv ?? '')) out.push(x.mv ? `${x.n} waits for payday in the tight months` : `${x.n} goes out on its usual day again`);
  }
  for (const [id, x] of Object.entries(a.bills)) if (!b.bills[id]) out.push(x.temp ? `${x.n} is all paid off` : `${x.n} (${m(x.amt)}) is gone`);
  if (a.partner !== b.partner) out.push(b.partner ? `the shared household part is now ${m(b.partner)} a paycheck` : 'the shared household is off');
  if (a.mode !== b.mode) out.push('you changed how bills are set aside');
  return out;
}

const FINISHED = 'the top-up is finished';

/** Reasons from two changes on the same day, as one: "went from A to B" and "B to C" is "A to C", and nothing that's no longer so. */
function joinReasons(was: string[], now: string[]): string[] {
  const out: string[] = [];
  const at = new Map<string, number>(); // where each "X went from…" is
  for (const r of [...was.filter((x) => x !== FINISHED || now.includes(FINISHED)), ...now]) {
    const g = /^(.+) went from (\S+) to (\S+)$/.exec(r);
    if (!g) {
      if (!out.includes(r)) out.push(r);
      continue;
    }
    const i = at.get(g[1]);
    if (i == null) {
      at.set(g[1], out.length);
      out.push(r);
    } else out[i] = `${g[1]} went from ${/ went from (\S+) to /.exec(out[i])![1]} to ${g[3]}`;
  }
  const real = out.filter((r) => {
    const g = / went from (\S+) to (\S+)$/.exec(r);
    return !g || g[1] !== g[2];
  });
  return (real.length ? real : now).slice(0, 4);
}

export function changesBetween(a: Snapshot, b: Snapshot, today: ISODate): Change[] {
  const out: Change[] = [];
  const add = (key: Change['key'], from: number, to: number, reasons: string[]) => {
    if (Math.abs(from - to) < 1) return;
    out.push({ id: `${key}|${today}|${from}|${to}`, key, date: today, payday: b.payday, from, to, reasons: reasons.slice(0, 4) });
  };
  const bills = billReasons(a, b);
  const billWhy = [...bills];
  if (Math.abs(a.topUp - b.topUp) >= 1) {
    if (!b.topUp) billWhy.push(FINISHED);
    else if (!bills.length && a.balance != null && b.balance != null && Math.abs(a.balance - b.balance) >= 1) billWhy.push(`${b.accountName} went from ${m(a.balance)} to ${m(b.balance)}`);
  }
  // bills are the same from check to check, so they're compared across paydays too
  if (a.payday === b.payday || (a.mode === 'even' && b.mode === 'even')) {
    if (!billWhy.length && Math.abs(a.topUp - b.topUp) >= 1) billWhy.push('the top-up was worked out again');
    if (!billWhy.length) billWhy.push(a.payday === b.payday ? `${b.accountName} went from ${m(a.balance ?? 0)} to ${m(b.balance ?? 0)}` : `it’s worked out for the ${fmtShort(b.payday)} check now`);
    add('bills', a.billsAmt, b.billsAmt, billWhy);
  }
  if (a.payday !== b.payday) return out; // a different check: its pay and savings are its own
  const payWhy: string[] = [];
  if (b.paid && !a.paid) payWhy.push('your real pay replaced the estimate');
  else if (a.hours !== b.hours) payWhy.push(`your hours went from ${a.hours} to ${b.hours}`);
  else payWhy.push('a pay, tax or deduction detail changed');
  add('pay', a.net, b.net, payWhy);
  const why: string[] = [];
  if (Math.abs(a.net - b.net) >= 1) why.push(`take-home went from ${m(a.net)} to ${m(b.net)}`);
  if (Math.abs(a.billsAmt - b.billsAmt) >= 1) why.push(`bills went from ${m(a.billsAmt)} to ${m(b.billsAmt)}`);
  if (Math.abs(a.debt - b.debt) >= 1) why.push(`debt payments went from ${m(a.debt)} to ${m(b.debt)}`);
  for (const [id, g] of Object.entries(b.goals)) {
    const was = a.goals[id];
    if (!was) why.push(`${g.n} was added`);
    else if (was.t !== g.t) why.push(`${g.n} went from ${m(was.t)} to ${m(g.t)}`);
    else if (was.d !== g.d) why.push(`${g.n} has a new date`);
    else if (was.b !== g.b) why.push(`${g.n}’s Reach It Sooner extra changed`);
  }
  for (const [id, g] of Object.entries(a.goals)) if (!b.goals[id]) why.push(`${g.n} is done or removed`);
  if (a.prefs !== b.prefs) why.push('you changed your savings settings');
  if (!why.length) why.push('your goals’ balances changed, so they need a different amount to be on time');
  add('savings', a.savings, b.savings, why);
  return out;
}

/**
 * Today's change next to what's already on record: a number that moved twice in a day is one change, one that came
 * back is none, and another device noticing the same change later isn't news.
 */
export function mergeChanges(have: Change[], fresh: Change[]): { put: Change[]; remove: string[] } {
  const put: Change[] = [];
  const remove: string[] = [];
  for (const c of fresh) {
    const old = have.filter((x) => x.key === c.key).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (old && old.from === c.from && old.to === c.to && old.payday === c.payday) continue;
    if (!old || old.date !== c.date || Math.abs(old.to - c.from) >= 1) {
      put.push(c);
      continue;
    }
    remove.push(old.id);
    if (Math.abs(old.from - c.to) >= 1) put.push({ ...c, id: `${c.key}|${c.date}|${old.from}|${c.to}`, from: old.from, reasons: joinReasons(old.reasons, c.reasons) });
  }
  return { put, remove };
}

export const NAMES: Record<Change['key'], string> = { bills: 'To bills', savings: 'To savings', pay: 'Take-home' };

/** "Up $10 to $660: Utilities went from $130 to $150." */
export function changeLine(c: Change): string {
  const d = c.to - c.from;
  return `${d > 0 ? 'Up' : 'Down'} ${m(Math.abs(Math.round(d * 100) / 100))} to ${m(c.to)}: ${c.reasons.join('; ')}.`;
}
