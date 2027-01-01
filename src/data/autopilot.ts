import { round2 } from '../core/money';
import { normalizeSettings } from '../core/defaults';
import { saveSettings } from './actions';
import { computeWithholding } from '../core/tax';
import { rulesForYear } from '../core/taxrules';
import { deductionsFromStub, stubHours } from '../core/paystub';
// Autopilot: keeps your goals and paychecks in step with the bank, so the only
// thing you do is move the money Pebbles tells you to.
import { store } from './store';
import { emergencyGoalUpdate } from '../core/emergency';
import { looksVariable } from '../core/billPrompt';
import { baseName, cleanItemName, fullName, plainNameFor } from '../core/groceries';
import { balanceBefore, knownTotal, paypalPurchases, type BalancePoint } from '../core/paypal';
import { computeData, effectiveRules, type AppData } from './useData';
import { fitPayments } from '../core/debt';
import { changesBetween, mergeChanges, type Snapshot } from '../core/why';
import { yourAmount } from '../core/budget';
import { today } from '../core/dates';
import { dedupePaypal, refundAndPayLaterNotes } from '../core/paypal';
import { findPaycheckDeposit, findSavingsTransfer, moveId, type MoveKey } from '../core/moves';
import { goalsAccount, interestContributions, splitByWeights, syncGoalsWithAccount, type Weight } from '../core/savingsAccount';
import { addDays, diffDays } from '../core/dates';
import { periodByIndex, periodContaining } from '../core/pay';
import { planFinished, type Allocation, type PaycheckPlan } from '../core/budget';
import type { Period } from '../core/pay';
import type { Contribution, PaycheckRecord } from '../core/types';

function snapshotOf(d: AppData): Snapshot {
  const b = d.settings.budget;
  const rec = d.paychecks.get(d.upcoming.period.start);
  return {
    payday: d.upcoming.period.payday,
    billsAmt: d.plan.bills,
    savings: d.plan.savings,
    net: d.plan.net,
    hours: d.upcoming.gross.workedHours + d.upcoming.gross.leaveHours,
    paid: rec?.actualNet != null,
    debt: d.plan.debt,
    topUp: d.coverage.bills?.steady?.catchUp?.perCheck ?? 0,
    mode: b.billsAccountId && b.billsMode === 'even' ? 'even' : 'due',
    // (as it'll be once the last check's money is where it goes, so moving it around isn't a change)
    balance: d.coverage.bills ? round2(d.coverage.bills.balance + (d.lastBills ? d.lastBills.left - d.lastBills.out : 0)) : null,
    accountName: d.coverage.bills?.account.name ?? 'the Bills account',
    bills: Object.fromEntries(
      d.bills
        .filter((x) => x.active && !planFinished(x, today()))
        .map((x) => [
          x.id,
          {
            ...(x.installments ? { temp: true } : {}),
            n: x.name,
            amt: yourAmount(x),
            day: x.dueDay,
            late: x.sendDaysLate ?? 0,
            ...(x.sendMoves?.length ? { mv: x.sendMoves.map((m) => `${m.due}+${m.days}`).join(',') } : {}),
          },
        ]),
    ),
    goals: Object.fromEntries(d.goals.filter((g) => !g.archived && !g.completedAt).map((g) => [g.id, { n: g.name, t: g.target, d: g.targetDate, b: g.boost ?? 0 }])),
    partner: d.home?.theirBillsPerCheck ?? 0,
    prefs: [b.savingsTargetPct, b.minSavingsPct, b.wantsMaxPct, b.personalFloorPct, b.roundTo, rec?.savingsOverride ?? ''].join(','),
  };
}

export function paycheckContributions(period: Period, allocations: Allocation[], date: string): Contribution[] {
  return allocations
    .filter((a) => a.amount > 0)
    .map((a) => ({ id: `pc|${period.start}|${a.goalId}`, goalId: a.goalId, amount: a.amount, date, note: 'From paycheck', paycheckId: period.start, kind: 'deposit' as const }));
}

/** Check (or uncheck) a payday move. Checking "move to savings" drops the pebbles into your goals. */
export async function setMove(period: Period, plan: PaycheckPlan, key: MoveKey, done: boolean, auto = false, bankTracks = false): Promise<void> {
  const prev = store.get('moves', moveId(period, key));
  await store.put('moves', { id: moveId(period, key), done, at: Date.now(), auto, ...(prev?.amount != null ? { amount: prev.amount } : {}) });
  if (key === 'sweep') {
    // the leftover goes to the goals the same way this check's savings do (the bank's deposit takes over when it shows up)
    const ids = store
      .list('contributions')
      .filter((c) => c.id.startsWith(`sw|${period.start}|`))
      .map((c) => c.id);
    if (!done || bankTracks) {
      if (ids.length) await store.remove('contributions', ids);
      return;
    }
    const amount = prev?.amount ?? 0;
    const weights = plan.allocations.filter((a) => a.amount > 0);
    const total = weights.reduce((s2, a) => s2 + a.amount, 0);
    const goals = store.list('goals').filter((g) => !g.archived && !g.completedAt);
    const split =
      total > 0
        ? splitByWeights(
            amount,
            weights.map((a) => ({ goalId: a.goalId, w: a.amount })),
          )
        : goals.slice(0, 1).map((g) => ({ goalId: g.id, amount }));
    if (amount > 0 && !ids.length)
      await store.putMany(
        'contributions',
        split
          .filter((x) => x.amount > 0)
          .map((x) => ({
            id: `sw|${period.start}|${x.goalId}`,
            goalId: x.goalId,
            amount: x.amount,
            date: today(),
            note: 'Left over from last check',
            paycheckId: period.start,
            kind: 'deposit' as const,
          })),
      );
    return;
  }
  if (key === 'debt') {
    // what you paid comes off each debt (a connected card's balance updates itself)
    const d = computeData(store.version, today());
    const id = `chk|${period.start}`;
    const parts = fitPayments(d.debts?.checks[0], d.debts?.order ?? [], plan.debt);
    await store.put('moves', { id: moveId(period, key), done, at: Date.now(), auto, ...(done ? { amount: plan.debt } : {}) });
    for (const x of store.list('debts')) {
      const rest = (x.payments ?? []).filter((p) => p.id !== id);
      const part = done ? parts.find((p) => p.id === x.id) : undefined;
      const payments = part && !x.accountId ? [...rest, { id, date: today(), amount: part.amount }] : rest;
      if (JSON.stringify(payments) !== JSON.stringify(x.payments ?? [])) await store.put('debts', { ...x, payments });
    }
    return;
  }
  if (key !== 'save' && key !== 'bonus') return;
  const existing = store.list('contributions').filter((c) => c.paycheckId === period.start && c.kind !== 'interest');
  if (key === 'save') {
    const mine = existing.filter((c) => c.id.startsWith('pc|'));
    // when the bank shows the transfer, the real deposit fills the goals instead (see syncGoalsWithAccount)
    const fromBank = store.list('contributions').some((c) => c.paycheckId === period.start && c.id.startsWith('dep|'));
    if (done && !mine.length && !fromBank && !(auto && bankTracks))
      await store.putMany('contributions', paycheckContributions(period, plan.allocations, today() < period.payday ? period.payday : today()));
    if (!done && mine.length)
      await store.remove(
        'contributions',
        mine.map((c) => c.id),
      );
  }
}

export async function setBonusMove(period: Period, amount: number, goalId: string | null, done: boolean): Promise<void> {
  await store.put('moves', { id: moveId(period, 'bonus'), done, at: Date.now(), auto: false });
  const id = `bonus|${period.start}`;
  if (done && goalId && amount > 0) await store.put('contributions', { id, goalId, amount, date: today(), note: 'Bonus paycheck', paycheckId: period.start, kind: 'deposit' });
  if (!done && store.get('contributions', id)) await store.remove('contributions', id);
}

let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;

export function startAutopilot() {
  store.subscribe(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void runAutopilot(), 2500);
  });
  setTimeout(() => void runAutopilot(), 3000);
  // a new day (payday over) or a deposit can arrive while nothing else changes: look again every few minutes and on return
  setInterval(() => void runAutopilot(), 5 * 60_000);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void runAutopilot());
}

export async function runAutopilot(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const d = computeData(store.version, today());
    if (!d.settings.onboarded) return;

    // 0) the Bills account top-up: remember the plan, so it stays the same from check to check while it works
    {
      const st = d.coverage.bills?.steady ?? null;
      const want = st?.catchUp && st.firstPayday ? { from: st.firstPayday, base: st.base, perCheck: st.catchUp.perCheck, checks: st.catchUp.checks } : null;
      const cur = d.settings.budget.billsTopUp ?? null;
      if (JSON.stringify(want) !== JSON.stringify(cur)) await saveSettings((s) => ({ ...s, budget: { ...s.budget, billsTopUp: want } }));
    }

    // 0a) utility bills change every month: ask for the amount on the 9th at 10am (once, as a starting point)
    if (!(await store.getMeta<boolean>('billPromptSetup:v1'))) {
      const util = d.bills.filter((b) => b.active && !b.installments && !b.amountReminder && looksVariable(b));
      if (util.length)
        await store.putMany(
          'bills',
          util.map((b) => ({ ...b, amountReminder: { day: 9, time: '10:00' } })),
        );
      await store.setMeta('billPromptSetup:v1', true);
    }

    // 0b) receipts and pantry items saved before plain names: "King Soopers City Market Vitamin D" → Milk
    if (!(await store.getMeta<boolean>('baseNames:v1'))) {
      const recs = store.list('receipts').flatMap((r) => {
        let changed = false;
        const items = r.items.map((i) => {
          const c = plainNameFor(i.name);
          if (!c) return i;
          changed = true;
          return { ...i, name: c.name, key: c.key };
        });
        return changed ? [{ ...r, items }] : [];
      });
      if (recs.length) await store.putMany('receipts', recs);
      const pan = store.list('pantry').flatMap((p) => {
        const c = plainNameFor(p.name);
        return c ? [{ ...p, name: c.name, key: c.key }] : [];
      });
      if (pan.length) await store.putMany('pantry', pan);
      await store.setMeta('baseNames:v1', true);
    }

    // 0a) pay stubs uploaded before: compare each with the hours and gross on the stub, not an 80-hour estimate
    if (!(await store.getMeta<boolean>('stubHours:v2'))) {
      const settings = normalizeSettings(store.get('settings', 'settings'));
      const fixes = store.list('paystubs').flatMap((st) => {
        if (st.gross == null) return [];
        const ref = st.periodStart ?? st.payDate;
        if (!ref) return [];
        const period = periodContaining(settings.pay, ref);
        const rec = store.get('paychecks', period.start);
        if (!rec) return [];
        const net = computeWithholding(st.gross, { ...settings, deductions: deductionsFromStub(st) }, rulesForYear(effectiveRules(), Number(period.payday.slice(0, 4))).rules).net;
        return [{ ...rec, estimatedNet: net, estimatedNetRaw: net, estimatedGross: st.gross, stubHours: stubHours(st)?.total ?? null }];
      });
      if (fixes.length) await store.putMany('paychecks', fixes);
      await store.setMeta('stubHours:v2', true);
    }

    // 0b2) coffee drinks and pods were read as plain "Coffee" before; and keep each line's full name
    if (!(await store.getMeta<boolean>('baseNames:v2'))) {
      const recs = store.list('receipts').flatMap((r) => {
        let changed = false;
        const items = r.items.map((i) => {
          const full = i.desc || fullName(i.raw || '');
          const again = full ? cleanItemName(full) : null;
          const fix = i.name === 'Coffee' && again && again.name !== 'Coffee' ? { name: again.name, key: again.key } : {};
          if (!Object.keys(fix).length && i.desc) return i;
          changed = true;
          return { ...i, ...fix, desc: i.desc || full || undefined };
        });
        return changed ? [{ ...r, items }] : [];
      });
      if (recs.length) await store.putMany('receipts', recs);
      await store.setMeta('baseNames:v2', true);
    }

    // 0b3) undo a mix-up: adding "Coffee" from a receipt could land on "Coffee Creamer" and give it the coffee's description
    if (!(await store.getMeta<boolean>('pantryDesc:v1'))) {
      const fix = store.list('pantry').filter((p) => {
        if (!p.desc) return false;
        const fromDesc = baseName(cleanItemName(p.desc).name);
        const own = baseName(p.name);
        return !!fromDesc && !!own && fromDesc !== own;
      });
      if (fix.length)
        await store.putMany(
          'pantry',
          fix.map((p) => ({ ...p, desc: undefined })),
        );
      await store.setMeta('pantryDesc:v1', true);
    }

    // 0b4) barcodes remembered under a too-short name (coffee FILTERS saved as "Coffee"): use the product's own name
    if (!(await store.getMeta<boolean>('barcodeNames:v1'))) {
      const fix = store.list('barcodes').flatMap((b) => {
        if (!b.product) return [];
        const now = cleanItemName(b.product).name;
        return baseName(b.name) && !baseName(cleanItemName(b.product).name.toUpperCase()) && now !== b.name ? [{ ...b, name: now }] : [];
      });
      if (fix.length) await store.putMany('barcodes', fix);
      await store.setMeta('barcodeNames:v1', true);
    }

    // 0) a PayPal purchase shows up at PayPal and at your bank: count it once
    const dups = [...dedupePaypal(d.txns, d.accounts), ...refundAndPayLaterNotes(d.txns, d.accounts)];
    if (dups.length) {
      const byId = new Map(d.txns.map((t) => [t.id, t]));
      await store.putMany(
        'transactions',
        dups.filter((u) => byId.has(u.id)).map((u) => ({ ...byId.get(u.id)!, ...u.patch })),
      );
    }

    // 0c) a new PayPal purchase: note the paying bank's balance now, to tell when the bank has taken it out
    if (d.paypalFrom) {
      const from = d.paypalFrom;
      const now = from.available ?? from.balance;
      const known = knownTotal(d.txns, from.id);
      // keep two weeks of the paying account's balance, to look back to before a purchase
      const histKey = `balHist:${from.id}`;
      const hist = ((await store.getMeta<BalancePoint[]>(histKey)) ?? []).filter((h) => Date.now() - h.at < 14 * 86_400_000);
      const last = hist[hist.length - 1];
      if (now != null && (!last || last.available !== now || last.known !== known || last.date !== d.today)) {
        hist.push({ at: Date.now(), date: d.today, available: now, known });
        await store.setMeta(histKey, hist.slice(-400));
      }
      const fresh = paypalPurchases(d.txns, d.accounts, d.today).filter((t) => !t.seenBank || t.seenBank.accountId !== from.id);
      if (fresh.length && now != null) {
        await store.putMany(
          'transactions',
          fresh.map((t) => {
            // the balance from before the purchase's day if we have it; otherwise right now
            const b = balanceBefore(hist, t.date);
            // the saved copy, not the one read at the start: step 0 may have just added a note (refund, Pay in 4)
            const cur = store.get('transactions', t.id) ?? t;
            return { ...cur, seenBank: { accountId: from.id, available: b?.available ?? now, known: b?.known ?? known } };
          }),
        );
      }
    }

    // 0d) what was left in the Spending account the day before payday: sweep it to savings
    {
      const spId = d.coverage.spending?.account.id;
      const raw = spId ? d.accounts.find((a) => a.id === spId) : null;
      const now = raw ? (raw.available ?? raw.balance) : null;
      if (raw && now != null) {
        const key = `balHist:${raw.id}`;
        const hist = ((await store.getMeta<BalancePoint[]>(key)) ?? []).filter((h) => Date.now() - h.at < 14 * 86_400_000);
        const known = knownTotal(d.txns, raw.id);
        const lastPt = hist[hist.length - 1];
        if (!lastPt || lastPt.available !== now || lastPt.date !== d.today) {
          hist.push({ at: Date.now(), date: d.today, available: now, known });
          await store.setMeta(key, hist.slice(-400));
        }
        const m = d.movesFor;
        if (m && m.period.payday <= d.today) {
          const id = moveId(m.period, 'sweep');
          const before = balanceBefore(hist, m.period.payday);
          if (!store.get('moves', id) && before) {
            // keep a little cushion
            const left = Math.floor(Math.max(0, before.available - 25));
            await store.put('moves', { id, done: false, at: Date.now(), auto: false, amount: left >= 10 ? left : 0 });
          }
        }
      }
    }

    // 1) interest paid into the goals account → pebbles in each goal
    const acct = goalsAccount(d.accounts);
    const interest = interestContributions(d.txns, acct, d.goals, d.contributions, d.balances);
    if (interest.length) await store.putMany('contributions', interest);

    // 1b) the goals account is the truth: deposits split by plan, goals add up to the balance
    if (acct) {
      const key = `goalsSyncSince:${acct.id}`;
      let since = await store.getMeta<string>(key);
      if (!since) {
        since = d.today;
        await store.setMeta(key, since);
      }
      const planWeights: Weight[] = d.plan.allocations.map((a) => ({ goalId: a.goalId, w: a.amount }));
      const fresh = computeData(store.version, today());
      const res = syncGoalsWithAccount({
        account: acct,
        txns: fresh.txns,
        goals: fresh.goals,
        contributions: fresh.contributions,
        since,
        planWeights,
        paycheckFor: (date) => {
          const base = periodContaining(fresh.settings.pay, date);
          for (const k of [0, -1, 1]) {
            const p = periodByIndex(fresh.settings.pay, base.index + k);
            if (date >= addDays(p.payday, -2) && date <= addDays(p.payday, 10)) {
              const rec = fresh.paychecks.get(p.start);
              return { periodStart: p.start, weights: (rec?.goalAllocations ?? []).map((a) => ({ goalId: a.goalId, w: a.amount })) };
            }
          }
          return null;
        },
      });
      if (res.remove.length) await store.remove('contributions', res.remove);
      if (res.put.length) await store.putMany('contributions', res.put);
    }

    // 1c) the Bedrock fund steps up on its own: starter month → full fund, following your expenses
    {
      const fresh = computeData(store.version, today());
      const em = fresh.emergency;
      const goal = em ? fresh.goals.find((g) => g.id === em.goalId) : undefined;
      const patch = goal && em ? emergencyGoalUpdate(goal, em) : null;
      if (goal && patch) await store.put('goals', { ...goal, ...patch });
    }

    // 2a) a paycheck recorded while its deposit was pending: once it posts, take the posted amount and drop the label
    for (const rec of d.paychecks.values()) {
      if (!rec.depositPending || diffDays(d.today, rec.payday) > 14) continue;
      const dep = findPaycheckDeposit(d.txns, rec.payday, rec.actualNet ?? rec.estimatedNet);
      if (dep && !dep.pending) await store.put('paychecks', { ...rec, actualNet: rec.note === 'From pay stub' ? rec.actualNet : dep.amount, depositPending: false });
    }

    // 2b) the check's own deposit, found by its exact amount: call it a paycheck, so later ones from there are known too
    for (const rec of d.paychecks.values()) {
      if (!rec.received || rec.actualNet == null || diffDays(d.today, rec.payday) > 14) continue;
      const dep = findPaycheckDeposit(d.txns, rec.payday, rec.actualNet);
      if (dep && dep.category !== 'paycheck' && Math.abs(dep.amount - rec.actualNet) < 0.005) await store.put('transactions', { ...dep, category: 'paycheck', excluded: false });
    }

    // 2) the paycheck landed → record it (direct deposit often shows up a day or two early)
    const m = d.movesFor;
    if (m && addDays(m.period.payday, -4) <= d.today) {
      const rec = d.paychecks.get(m.period.start);
      if (!rec?.received || !rec.split) {
        const stub = rec?.received && rec.actualNet != null && rec.note === 'From pay stub' ? rec : null; // its amount is already exact
        const deposit = rec?.received && !stub ? null : findPaycheckDeposit(d.txns, m.period.payday, stub?.actualNet ?? m.estimate.net);
        if (deposit) {
          const paycheck: PaycheckRecord = {
            id: m.period.start,
            periodStart: m.period.start,
            payday: m.period.payday,
            estimatedNet: m.estimate.net,
            estimatedNetRaw: m.estimate.withholding.net,
            estimatedGross: m.estimate.gross.gross,
            actualNet: deposit.amount,
            actualGross: rec?.actualGross ?? null,
            received: true,
            savingsOverride: rec?.savingsOverride ?? null,
            split: { bills: m.plan.bills, essentials: m.plan.essentials, savings: m.plan.savings, personal: m.plan.personal, debt: m.plan.debt },
            goalAllocations: m.plan.allocations.map((a) => ({ goalId: a.goalId, amount: a.amount })),
            note: 'Recorded automatically from your bank',
            depositPending: !!deposit.pending,
            ...(rec?.actual ? { actual: rec.actual } : {}),
            ...(stub
              ? { estimatedNet: stub.estimatedNet, estimatedNetRaw: stub.estimatedNetRaw, estimatedGross: stub.estimatedGross, actualNet: stub.actualNet, stubHours: stub.stubHours, note: stub.note }
              : {}),
          };
          await store.put('paychecks', paycheck);
        }
      }
      // 3) you moved the savings → check it off and fill the goals
      const saveState = store.get('moves', moveId(m.period, 'save'));
      if (!saveState?.done && m.plan.savings > 0) {
        const transfer = findSavingsTransfer(d.txns, m.period.payday, m.plan.savings, acct?.id ?? null);
        if (transfer) await setMove(m.period, m.plan, 'save', true, true, acct?.source === 'plaid' || transfer.accountId === acct?.id);
      }
    }

    // 4) "why did this change?": compare with what the numbers came from last time
    {
      const now = snapshotOf(computeData(store.version, today()));
      const was = await store.getMeta<Snapshot>('whySnapshot');
      if (JSON.stringify(now) !== JSON.stringify(was ?? null)) {
        if (was) {
          const { put, remove } = mergeChanges(store.list('changes'), changesBetween(was, now, today()));
          if (remove.length) await store.remove('changes', remove);
          if (put.length) await store.putMany('changes', put);
          const old = store.list('changes').filter((c) => diffDays(today(), c.date) > 60);
          if (old.length)
            await store.remove(
              'changes',
              old.map((c) => c.id),
            );
        }
        await store.setMeta('whySnapshot', now);
      }
    }
  } catch (e) {
    console.warn('autopilot', e);
  } finally {
    running = false;
  }
}
