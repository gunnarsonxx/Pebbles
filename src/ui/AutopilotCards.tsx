import { useMemo, useState, type ReactNode } from 'react';
import {
  Check,
  Pencil,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Landmark,
  ShoppingBasket,
  Smile,
  Circle,
  PiggyBank,
  TriangleAlert,
  CircleCheck,
  CircleDot,
  SlidersHorizontal,
  ChevronUp,
} from 'lucide-react';
import { SavingsGraph, SplitBar } from './charts';
import { WhyLine } from './WhyLine';
import { WaysOut } from './WaysOut';
import { isPartnerBill } from '../core/household';
import { Field, GemIcon, NumberInput, Segmented, Sheet, useToast } from './components';
import { store } from '../data/store';
import { saveBill, saveSettings } from '../data/actions';
import { paidByHand } from '../core/coverage';
import { setGoalSplit } from '../core/savingsAccount';
import { exactUsd, round2, yourMoney } from '../core/money';
import { actualView } from '../core/actual';
import type { Account, Goal } from '../core/types';
import type { AppData } from '../data/useData';
import { setBonusMove, setMove } from '../data/autopilot';
import { addDays, fmtDay, fmtDayOrd, fmtShort } from '../core/dates';
import { pebbles, usd } from '../core/money';
import { minimumAdvance } from '../core/dailypay';
import { COMMUNITY, MARCUS_REFERRAL } from '../core/edition';
import { SavingsPick } from './SavingsPick';
import { desktop, platformKind } from '../platform';
import { Browser } from '@capacitor/browser';
import type { Standing } from '../core/guidelines';

/** The steps for a paycheck: what to move where, checked off by you or by your bank. */
export function MovesList({ data, m }: { data: AppData; m: Pick<NonNullable<AppData['movesFor']>, 'period' | 'plan' | 'moves'> }) {
  const { period, plan, moves } = m;
  return (
    <div className="list">
      {moves.map((mv) => (
        <div key={mv.key} className="list-item" style={{ alignItems: 'flex-start' }}>
          {!mv.checkable && mv.done ? (
            <div className="icon-btn" style={{ marginTop: -6, cursor: 'default' }}>
              <CircleCheck style={{ color: 'var(--good)' }} />
            </div>
          ) : mv.checkable ? (
            <button
              className="icon-btn"
              style={{ marginTop: -6 }}
              aria-label={mv.done ? 'Mark not done' : 'Mark done'}
              onClick={() => {
                if (mv.key === 'bonus') {
                  const g = data.goals.find((x) => !x.archived && !x.completedAt && !x.isEmergency) ?? data.goals.find((x) => !x.archived);
                  void setBonusMove(period, mv.amount, g?.id ?? null, !mv.done);
                } else void setMove(period, plan, mv.key, !mv.done, false, mv.key === 'sweep' && data.goalsAccount?.source === 'plaid');
              }}
            >
              {mv.done ? <CircleCheck style={{ color: 'var(--good)' }} /> : <Circle />}
            </button>
          ) : (
            <div className="icon-btn" style={{ marginTop: -6, cursor: 'default' }}>
              <CircleDot style={{ color: 'var(--ink-3)' }} />
            </div>
          )}
          <div className="grow">
            <div className="strong" style={mv.done && mv.checkable ? { textDecoration: 'line-through', color: 'var(--ink-3)' } : undefined}>
              {mv.title}
            </div>
            {mv.detail && <div className="small muted">{mv.detail}</div>}
            {mv.done && mv.auto && (
              <div className="tiny good row gap-s">
                <Check size={12} /> Spotted in your bank, checked off for you
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Home: the paycheck plan and the steps to carry it out, in one card. */
export function PaydayCard({ data, onDetails }: { data: AppData; onDetails: () => void }) {
  const m = data.movesFor;
  const plan = m?.plan ?? data.plan;
  const payday = m?.period.payday ?? data.upcoming.period.payday;
  // once it's known where the money went, this shows that, not the plan
  const h = m?.happened ?? null;
  const shown = h ?? { bills: plan.bills, savings: plan.savings, debt: plan.debt, essentials: plan.essentials, enjoy: Math.max(0, plan.personal) };
  const net = h?.net ?? plan.net;
  const mine = yourMoney(shown.essentials, shown.enjoy);
  const waiting = !h && data.lastBills?.payday === payday && data.lastBills.behind;
  const [entering, setEntering] = useState(false);
  const steps = m?.moves.filter((x) => x.checkable) ?? [];
  const left = steps.filter((x) => !x.done).length;
  const here = payday <= data.today; // it has landed: this is when there's something to do
  const [open, setOpen] = useState<boolean | null>(null);
  const showing = open ?? (here && left > 0);
  return (
    <div className="card mt">
      <div className="card-head">
        <div>
          <div className="eyebrow">
            {h ? 'Your Check' : 'Payday Plan'} · {fmtDay(payday)}
          </div>
          <div className="small muted">{h ? `Where ${usd(net, true)} went` : here && steps.length > 0 && !left ? 'All done until next payday' : `How ${usd(net, true)} splits up`}</div>
        </div>
        <button className="btn ghost small" onClick={onDetails}>
          Details <ChevronRight />
        </button>
      </div>
      <SplitBar
        total={net}
        parts={[
          {
            key: 'bills',
            label: 'Bills',
            value: shown.bills,
            color: 'var(--sapphire)',
            hint: plan.billsTopUp && shown.bills > 0 ? `${h ? 'In' : 'Into'} ${data.coverage.bills?.account.name ?? 'your Bills account'}` : undefined,
          },
          {
            key: 'you',
            label: 'Your Money',
            value: shown.essentials + shown.enjoy,
            color: 'var(--amethyst)',
            hint: `${usd(mine.basics, true)} groceries & gas · ${usd(mine.enjoy, true)} to enjoy`,
          },
          { key: 'save', label: 'Savings', value: shown.savings, color: 'var(--jade)', hint: `${net > 0 ? Math.round((shown.savings / net) * 100) : 0}% of take-home` },
          ...(shown.debt > 0 ? [{ key: 'debt', label: 'Debt', value: shown.debt, color: 'var(--spend)' }] : []),
        ]}
      />
      {waiting && (
        <div className="mt-s">
          <p className="tiny muted" style={{ margin: '0 0 6px' }}>
            This is still the plan, not what happened.
          </p>
          <button className="btn small" onClick={() => setEntering(true)}>
            Enter What Happened
          </button>
        </div>
      )}
      {entering && m && <ActualSheet data={data} period={m.period} planNet={plan.net} start={{ net: plan.net, bills: plan.bills, savings: plan.savings }} onClose={() => setEntering(false)} />}
      <WhyLine data={data} only={['bills', 'savings']} payday={payday} />
      {data.advances && data.advances.taken > 0 && payday === data.upcoming.period.payday && (
        <p className="tiny muted mt-s">
          {usd(data.advances.taken)} already taken early with DailyPay{data.advances.fees ? ` (+${usd(data.advances.fees)} fees)` : ''}, so this check is that much smaller.
        </p>
      )}
      {!h && plan.shortfall > 0 && <p className="small bad mt">Short by {usd(plan.shortfall)} this check. See Details for ideas.</p>}
      {m && (h ? steps.length > 0 : m.moves.length > 0) && (
        <>
          <button className="fold-head mt" style={{ minHeight: 44, borderTop: '1px solid var(--line)', paddingTop: 10 }} onClick={() => setOpen(!showing)} aria-expanded={showing}>
            <span className="strong small">What to Do {here ? 'Now' : 'on Payday'}</span>
            <span className="tiny muted grow" style={{ textAlign: 'right' }}>
              {steps.length ? (left ? `${left} step${left === 1 ? '' : 's'}${left < steps.length ? ' left' : ''}` : 'Done') : ''}
            </span>
            <ChevronDown size={18} className="fold-chev" style={{ marginLeft: 0, transform: showing ? 'rotate(180deg)' : undefined }} />
          </button>
          {showing && <MovesList data={data} m={m} />}
        </>
      )}
    </div>
  );
}

type Span = '6 Months' | '1 Year' | '2 Years';
const SPANS: Record<Span, number> = { '6 Months': 14, '1 Year': 27, '2 Years': 53 };

/** Savings: the real account your goals live in (e.g. Marcus) and its interest. */
export function SavingsAccountCard({ data }: { data: AppData }) {
  const acct = data.goalsAccount;
  const balance = acct?.balance ?? data.saved;
  const apy = acct?.apy ?? null;
  // the next 12 months, from every future check's own plan, at three pay levels; swipe or tap to switch
  const [level, setLevel] = useState<Level>('average');
  const fc = useMemo(() => (acct ? data.savingsForecasts() : null), [data, acct]);
  const f = fc?.[level] ?? data.forecast;
  const pts = f.series.slice(0, 27);
  const end = pts[pts.length - 1];
  const yearEnd = pts[pts.length - 1]?.date ?? data.today;
  const outs = f.withdrawals.filter((w) => w.date <= yearEnd);
  const proj = apy != null && end ? end : null;
  const [span, setSpan] = useState<Span>('1 Year');
  const nameOf = (id: string) => data.goals.find((g) => g.id === id)?.name ?? 'A goal';
  // the emergency fund's date is for the step it's on, until it's on the last one
  const stepOf = (id: string) => {
    const g = data.goals.find((x) => x.id === id);
    const e = data.emergency;
    return g && e?.goalId === id && g.autoTarget !== false && (e.levels[e.levels.length - 1]?.amount ?? 0) > g.target * 1.02 ? g.target : null;
  };
  const marks = [
    ...[...f.byGoal].filter(([, v]) => v.ready).map(([id, v]) => ({ date: v.ready!, label: stepOf(id) ? `${nameOf(id)} reaches ${exactUsd(stepOf(id)!)}` : `${nameOf(id)} fully saved` })),
    ...f.withdrawals.map((w) => ({ date: w.date, label: `${exactUsd(w.amount)} spent on ${nameOf(w.goalId)}` })),
  ];
  const rec = data.reconcile;
  const [splitting, setSplitting] = useState(false);
  const [showMath, setShowMath] = useState(false);
  if (!acct) {
    return (
      <div className="card tint mt">
        <div className="row">
          <PiggyBank style={{ color: 'var(--jade)' }} />
          <div className="grow small ink2">
            Keep your goals in a high-yield savings account{COMMUNITY ? ' at any bank' : ' like Marcus'}? Pick it below (or connect it under Budget → Accounts). Pebbles keeps your goals equal to its
            balance, splits every deposit between goals, and adds the interest to your pile.
          </div>
        </div>
        <div className="mt-s">
          <SavingsPick data={data} />
        </div>
        {MARCUS_REFERRAL && <MarcusSignUp />}
      </div>
    );
  }
  return (
    <div className="card mt">
      <div className="card-head">
        <div>
          <div className="eyebrow">{acct.name}</div>
          <div className="small muted">{apy ? `${apy}% APY · interest compounds daily, paid monthly` : 'Add the APY under Budget → Accounts to project interest'}</div>
        </div>
        <PiggyBank style={{ color: 'var(--jade)' }} />
      </div>
      <div className="grid three">
        <div>
          <div className="small muted">Balance</div>
          <div className="big-number">{usd(balance)}</div>
          {acct.balanceDate && <div className="tiny muted">as of {fmtShort(acct.balanceDate)}</div>}
        </div>
        <div>
          <div className="small muted">Interest next month</div>
          <div className="big-number good">+{usd(data.interestMonthly)}</div>
          <div className="tiny muted">added to your goals automatically</div>
        </div>
        {proj && (
          <div>
            <div className="small muted">In 12 months</div>
            <div className="big-number">{usd(proj.balance)}</div>
            <div className="tiny muted">
              incl. about {usd(proj.interest)} interest{proj.spent > 0 ? `, after ${usd(proj.spent)} spent on goals` : ''}
            </div>
          </div>
        )}
      </div>
      {proj && (
        <>
          <div className="mt-s" style={{ maxWidth: 360 }}>
            <Segmented value={level} options={LEVELS.map((l) => ({ value: l, label: LEVEL_NAME[l] }))} onChange={setLevel} />
          </div>
          <SavingsGraph key={span} points={f.series.slice(0, SPANS[span])} marks={marks} />
          <div className="row" style={{ justifyContent: 'center', marginTop: 4 }}>
            <Segmented value={span} options={(Object.keys(SPANS) as Span[]).map((k) => ({ value: k, label: k }))} onChange={setSpan} />
          </div>
        </>
      )}
      {proj && apy != null && (
        <>
          <button className="link-btn small mt-s" onClick={() => setShowMath(!showMath)}>
            {showMath ? 'Hide the Math' : 'How the 12-Month Number Is Figured'}
          </button>
          {showMath && (
            <div className="coverage-math mt-s">
              <div className="row between small">
                <span>{acct.name} now</span>
                <span className="num strong">{usd(balance)}</span>
              </div>
              <div className="row between small">
                <span>
                  + Deposits: each paycheck’s planned savings at {LEVEL_LONG[level]}, {pts.length - 1} paychecks (about {usd(proj.deposits / Math.max(1, pts.length - 1))} each)
                </span>
                <span className="num">+{usd(proj.deposits)}</span>
              </div>
              <div className="row between small">
                <span>+ Interest: {apy}% APY on the balance as it grows and shrinks</span>
                <span className="num">+{usd(proj.interest)}</span>
              </div>
              {outs.map((w) => (
                <div key={w.goalId} className="row between small">
                  <span>
                    − {data.goals.find((g) => g.id === w.goalId)?.name ?? 'A goal'} on {fmtDay(w.date)}
                  </span>
                  <span className="num">−{usd(w.amount)}</span>
                </div>
              ))}
              <div className="divider" style={{ margin: '6px 0' }} />
              <div className="row between small">
                <span className="strong">In 12 months</span>
                <span className="num strong">{usd(proj.balance)}</span>
              </div>
              <div className="row wrap tiny muted mt-s" style={{ gap: 12 }}>
                {[7, 13, 20].map((k) => (
                  <span key={k}>
                    {Math.round(((k - 1) * 14) / 30.4)} months: {usd(pts[k]?.balance ?? 0)}
                  </span>
                ))}
              </div>
              <p className="tiny muted" style={{ margin: '6px 0 0' }}>
                Every check’s deposit is that check’s own plan from the Bills look-ahead, worked out at {LEVEL_LONG[level]}: what’s left for savings after its bills (with the Bills account played
                forward), groceries, gas and basics. Goals for things are spent on their dates. The rate is assumed to stay at {apy}%.
              </p>
            </div>
          )}
        </>
      )}
      {acct.balance != null && (
        <div className="row between mt" style={{ gap: 10 }}>
          <p className="small ink2" style={{ margin: 0 }}>
            {rec && Math.abs(rec.difference) < 1
              ? `Your goals add up to your ${acct.name} balance. Each deposit is split the way that paycheck’s plan split it.`
              : `Matching your goals to ${acct.name}…`}
          </p>
          <button className="btn small" onClick={() => setSplitting(true)}>
            <SlidersHorizontal /> Adjust Split
          </button>
        </div>
      )}
      {splitting && <SplitSheet account={acct} data={data} onClose={() => setSplitting(false)} />}
    </div>
  );
}

function SplitSheet({ account, data, onClose }: { account: Account; data: AppData; onClose: () => void }) {
  const toast = useToast();
  const goals = data.goals.filter((g) => !g.archived);
  const [vals, setVals] = useState<Map<string, number>>(() => new Map(goals.map((g) => [g.id, round2(data.balances.get(g.id) ?? 0)])));
  const total = round2([...vals.values()].reduce((s, v) => s + v, 0));
  const target = account.balance ?? 0;
  const off = round2(target - total);
  const fill = (g: Goal) => setVals(new Map(vals).set(g.id, round2((vals.get(g.id) ?? 0) + off)));
  return (
    <Sheet
      title={`Split ${account.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={Math.abs(off) >= 0.01}
            onClick={async () => {
              await store.putMany('contributions', setGoalSplit(account, vals, data.contributions, data.today));
              toast('Goals updated');
              onClose();
            }}
          >
            Save
          </button>
        </>
      }
    >
      <div className="col gap-l">
        <p className="small ink2" style={{ margin: 0 }}>
          How much of your {usd(target)} belongs to each goal. New deposits keep splitting by your plan.
        </p>
        {goals.map((g) => (
          <div key={g.id} className="row" style={{ gap: 10 }}>
            <GemIcon gem={g.gem} size={22} />
            <div className="grow strong small">{g.name}</div>
            <div style={{ width: 150 }}>
              <NumberInput value={vals.get(g.id) ?? 0} onChange={(v) => setVals(new Map(vals).set(g.id, v ?? 0))} prefix="$" ariaLabel={`${g.name} amount`} />
            </div>
          </div>
        ))}
        <div className={`small ${Math.abs(off) < 0.01 ? 'good' : 'warn'}`}>
          {Math.abs(off) < 0.01 ? 'Adds up to your balance.' : off > 0 ? `${usd(off)} left to place.` : `${usd(-off)} more than your balance.`}
          {Math.abs(off) >= 0.01 && goals.length > 0 && (
            <>
              {' '}
              <button className="btn ghost small" onClick={() => fill(goals[0])}>
                Put it in {goals[0].name}
              </button>
            </>
          )}
        </div>
      </div>
    </Sheet>
  );
}

type Level = 'average' | 'base' | 'projected';
const LEVELS: Level[] = ['average', 'base', 'projected'];
const LEVEL_NAME: Record<Level, string> = { average: 'Average', base: '80 h Base', projected: 'Projected' };
const LEVEL_LONG: Record<Level, string> = { average: 'your average take-home', base: '80 hours at your base rate', projected: 'your projected pay (from your Shifts)' };

const STANDING: Record<Standing, { icon: typeof Check; color: string; label: string }> = {
  good: { icon: CircleCheck, color: 'var(--good)', label: 'On Track' },
  close: { icon: CircleDot, color: 'var(--warn)', label: 'Getting There' },
  off: { icon: TriangleAlert, color: 'var(--bad)', label: 'Needs Attention' },
};

/** Plan: how your split compares to what the experts broadly agree on. */
export function GuidelinesCard({ data }: { data: AppData }) {
  return (
    <div className="card mt">
      <div className="card-head">
        <div>
          <div className="eyebrow">How You Compare to the Experts</div>
          <div className="small muted">Pebbles follows these automatically when it plans each paycheck</div>
        </div>
      </div>
      <div className="list">
        {data.guidelineChecks.map((c) => {
          const s = STANDING[c.standing];
          return (
            <div key={c.id} className="list-item" style={{ alignItems: 'flex-start' }}>
              <s.icon size={20} style={{ color: s.color, flexShrink: 0, marginTop: 2 }} aria-label={s.label} />
              <div className="grow">
                <div className="row between">
                  <span className="strong">{c.label}</span>
                  <span className="num small">
                    <strong>{c.yours}</strong> <span className="muted">· aim {c.target}</span>
                  </span>
                </div>
                <div className="small muted">{c.note}</div>
              </div>
            </div>
          );
        })}
      </div>
      <details className="mt">
        <summary className="small strong" style={{ cursor: 'pointer' }}>
          Where these come from
        </summary>
        <ul className="small ink2" style={{ paddingLeft: 18 }}>
          {data.guidelines.consensus.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <ul className="tiny muted" style={{ paddingLeft: 18 }}>
          {data.guidelines.sources.map((s) => (
            <li key={s.name}>
              <strong>{s.name}</strong> ({s.by}): {s.summary}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

/** Before payday: is what's in checking enough for the bills still due, plus groceries and gas? */

/** The week of payday: how much of the check that came in is for bills, and what's still to move. */
function LastCheckBills({ data, l, account }: { data: AppData; l: NonNullable<AppData['lastBills']>; account: string }) {
  const up = data.upcoming.period;
  const finish = async () => {
    const { period, plan } = data.planFor(up.payday === l.payday ? up.index : up.index - 1);
    await setMove(period, plan, 'bills', true);
  };
  const direct = l.check != null;
  const went = direct ? round2(l.check! - l.moved) : l.moved;
  const h = data.movesFor?.period.payday === l.payday ? data.movesFor.happened : null;
  return (
    <div style={{ marginBottom: 14 }}>
      <div className="eyebrow">From Your {fmtShort(l.payday)} Check</div>
      <div className="coverage-math mt-s">
        {h ? (
          <div className="row between small">
            <span className="strong">{direct ? `Left in ${account}` : `Went to ${account}`}</span>
            <span className="num strong">{exactUsd(h.bills)}</span>
          </div>
        ) : (
          <div className="row between small">
            <span className="strong">{direct ? `Leave in ${account}` : `Move to ${account}`}</span>
            <span className="num strong">{exactUsd(l.planned)}</span>
          </div>
        )}
        {!h && went > 0 && (
          <div className="row between small">
            <span>{direct ? 'Moved out so far' : 'Moved in so far'}</span>
            <span className="num">{usd(went)}</span>
          </div>
        )}
        {l.unseen ? (
          <div className="tiny muted">Your bank hasn’t listed your transfers yet, so this goes by your balance.</div>
        ) : l.left > 0 || l.out > 0 ? (
          <div className="row between small">
            <span>{l.out > 0 ? 'Still to move out' : direct ? 'Move back in' : 'Still to move in'}</span>
            <span className="num warn">{usd(l.out || l.left)}</span>
          </div>
        ) : (
          <div className="tiny good row gap-s">
            <Check size={12} /> All set
          </div>
        )}
        {(l.unseen || l.left > 0 || l.out > 0) && (
          <button className="btn small mt-s" onClick={() => void finish()}>
            I’m Done Moving Money
          </button>
        )}
      </div>
    </div>
  );
}

/** The Bills card. `part` 'now': today until the next paycheck; 'ahead': from the next paycheck to the one after. */
export function CoverageCard({ data, part }: { data: AppData; part?: 'now' | 'ahead' }) {
  const showNow = part !== 'ahead';
  const showAhead = part !== 'now';
  const [open, setOpen] = useState(false);
  const c = data.coverage;
  const b = c.bills;
  const sp = c.spending;
  if (!b) return null;
  const chosen = !!data.settings.budget.billsAccountId;
  const isToday = c.nextPayday === data.today;
  const next = isToday ? 'Today' : fmtDay(c.nextPayday);
  // "Fri, Nov 20th’s check" — the day reads as a date, the rest follows the sentence
  const nextCheck = isToday ? 'today’s' : `${fmtDayOrd(c.nextPayday)}’s`;
  const NextCheck = isToday ? 'Today’s' : nextCheck;
  const through = fmtDay(c.followingPayday);
  // "Same amount every check" can put in a bit more than the bare top-up, to smooth out rent; show what the plan says
  const st = chosen ? (b.steady ?? null) : null;
  const planned = chosen && data.plan.billsTopUp && data.upcoming.period.payday === c.nextPayday ? data.plan.bills : b.topUp;
  const ahead = round2(planned - b.topUp);
  const before = b.bills.filter((x) => x.beforePayday && !x.paid && !isPartnerBill(x.bill));
  const after = b.bills.filter((x) => !x.beforePayday && !x.paid && !isPartnerBill(x.bill));
  const shown = b.bills.filter((x) => (part === 'now' ? x.beforePayday : part === 'ahead' ? !x.beforePayday : true));
  const mineShown = shown.filter((x) => !isPartnerBill(x.bill)).length;
  const tone = part === 'now' ? (b.shortNow > 0 ? 'bad' : 'good') : b.status === 'short' ? 'bad' : b.status === 'topup' ? 'warn' : 'good';
  const name = (a: Account) => `${a.institution && !a.name.includes(a.institution) ? `${a.institution} ` : ''}${a.name}`;
  const cover = b.shortNow;
  // DailyPay, only as a last resort and only the minimum: what's short after what the Spending account can give
  const dp = data.settings.pay.dailyPay?.enabled ? data.settings.pay.dailyPay : null;
  const dpBills = dp ? minimumAdvance(b.shortNow - Math.max(0, sp ? sp.balance : 0)) : 0;
  // PayPal purchases the bank hasn't taken out yet are already subtracted; say so under that account
  const fl = data.inFlight;
  const flNote = (a: Account) => {
    if (!fl || fl.accountId !== a.id) return null;
    const raw = data.accounts.find((x) => x.id === a.id);
    const bank = raw ? (raw.available ?? raw.balance) : null;
    const what = fl.txns.length === 1 ? `${fl.txns[0].merchant || 'a PayPal purchase'} (${usd(fl.amount)})` : `${fl.txns.length} PayPal purchases (${usd(fl.amount)})`;
    return (
      <div className="tiny muted" style={{ marginTop: -2 }}>
        {bank != null ? `Bank shows ${usd(bank)}; ` : ''}
        {what} went through PayPal and hasn’t reached {a.name} yet, so it’s already taken off.{' '}
        <button
          className="link-btn tiny"
          onClick={() =>
            void store.putMany(
              'transactions',
              fl.txns.map((t) => ({ ...t, bankHas: true })),
            )
          }
          title="Your bank already shows it: stop taking it off"
        >
          Already Taken Out
        </button>
      </div>
    );
  };
  return (
    <div className={`card coverage cov-${tone} mt`}>
      {showNow && data.lastBills && <LastCheckBills data={data} l={data.lastBills} account={b.account.name} />}
      <div className="eyebrow">{part === 'now' ? `Bills Until ${next}` : st ? 'Bills · Same Every Check' : `Bills Through ${through}`}</div>
      <div className={`strong ${b.status === 'short' ? 'bad' : ''}`} style={{ fontSize: 17, marginTop: 2 }}>
        {part === 'now'
          ? b.shortNow > 0
            ? `Short ${usd(b.shortNow)} for Bills Before ${next}`
            : before.length
              ? `${b.account.name} Covers Every Bill Until ${next}`
              : `No More Bills Until ${next}`
          : b.status === 'short'
            ? `Short ${usd(b.shortNow)} for Bills Before ${next}`
            : st
              ? `${usd(st.perCheck, true)} to ${b.account.name} Every Check`
              : b.status === 'topup'
                ? `Move ${usd(planned, true)} to ${b.account.name} From ${NextCheck} Check`
                : `${b.account.name} Covers Every Bill Through ${through}`}
      </div>
      {((showNow && b.shortNow > 0) || (showAhead && b.shortNow <= 0)) && <WaysOut data={data} />}
      {showAhead && <WhyLine data={data} only={['bills']} />}
      {showAhead && st && b.status !== 'short' && <SteadyBreakdown st={st} balance={b.balance} />}
      {showAhead && st?.stillShort && b.status !== 'short' && (
        <p className="small" style={{ margin: '8px 0 0' }}>
          To keep the top-up small, {st.stillShort.name} on {fmtShort(st.stillShort.date)} would still be <strong>{usd(st.stillShort.amount, true)}</strong> short. Move that in from{' '}
          {data.goalsAccount?.name ?? 'savings'} or Spending before then, or tap Already Paid below if it’s been taken out.
        </p>
      )}
      <div className="coverage-math mt-s">
        <div className="row between small">
          <span>{name(b.account)} now</span>
          <span className="num strong">{usd(b.balance)}</span>
        </div>
        {flNote(b.account)}
        {b.reserved > 0 && (
          <div className="row between small">
            <span>Still to move out</span>
            <span className="num">−{usd(b.reserved)}</span>
          </div>
        )}
        {showNow && !(isToday && !before.length) && (
          <div className="row between small">
            <span>
              {isToday ? `Bills still due before today` : `Bills before ${next}`} ({before.length})
            </span>
            <span className="num">{b.dueBeforePayday ? `−${usd(b.dueBeforePayday)}` : usd(0)}</span>
          </div>
        )}
        {showAhead && (
          <div className="row between small">
            <span>
              Bills {isToday ? 'today' : next} → {through} ({after.length})
            </span>
            <span className="num">{b.dueNextCycle ? `−${usd(b.dueNextCycle)}` : usd(0)}</span>
          </div>
        )}
        <div className="divider" style={{ margin: '6px 0' }} />
        {part === 'now' ? (
          b.shortNow > 0 ? (
            <div className="row between small">
              <span className="strong">Needed before {next}</span>
              <span className="num strong bad">{usd(b.shortNow)}</span>
            </div>
          ) : (
            <div className="row between small">
              <span className="strong">Left after them</span>
              <span className="num strong good">{usd(round2(b.balance - b.reserved - b.dueBeforePayday))}</span>
            </div>
          )
        ) : b.status === 'ok' ? (
          <div className="row between small">
            <span className="strong">Extra in the account</span>
            <span className="num strong good">{usd(b.extra)}</span>
          </div>
        ) : (
          <>
            {b.shortNow > 0 && (
              <div className="row between small">
                <span className="strong">Needed before {next}</span>
                <span className="num strong bad">{usd(b.shortNow)}</span>
              </div>
            )}
            {b.topUp > 0 && (
              <div className="row between small">
                <span className="strong">From {nextCheck} check</span>
                <span className="num strong">{usd(planned, true)}</span>
              </div>
            )}
          </>
        )}
      </div>
      {showNow && b.status === 'short' && dp && dpBills > 0 && (
        <p className="small" style={{ margin: '8px 0 0' }}>
          <strong>Last resort, if it’s due before a transfer would land:</strong> take just <strong>{usd(dpBills)}</strong> from DailyPay, the least that covers it (about {usd(dp.fee)} fee; it comes
          out of your next check).
        </p>
      )}
      {showNow && b.status === 'short' && (
        <p className="small ink2" style={{ margin: '8px 0 0' }}>
          {sp && sp.balance >= cover
            ? `Move ${usd(cover, true)} from ${sp.account.name} to ${b.account.name} now so nothing bounces. `
            : (data.goalsAccount?.balance ?? 0) >= cover
              ? `Move ${usd(cover, true)} from ${data.goalsAccount?.name ?? 'savings'} to ${b.account.name} now. Pebbles will rebuild your goals from the next checks. `
              : `Move what you can into ${b.account.name}, and if a bill allows it, pay it the day after payday. `}
        </p>
      )}
      {showAhead && !st && b.status === 'topup' && b.shortNow === 0 && (
        <p className="small ink2" style={{ margin: '8px 0 0' }}>
          {before.length ? `Everything due before ${next} is covered. ` : ''}
          {!chosen ? (
            'Confirm your accounts below and the payday plan will use this amount.'
          ) : (
            <>
              The payday plan puts {usd(planned, true)} of {isToday ? 'today’s' : 'that'} check into {b.account.name}
              {ahead > 0 ? ` (${usd(ahead, true)} of it toward later bills, since you set bills to the same amount every check)` : ''}, and the rest is planned for savings and you.
            </>
          )}
        </p>
      )}
      {showAhead && !st && b.status === 'ok' && (
        <p className="small ink2" style={{ margin: '8px 0 0' }}>
          Nothing from {nextCheck} check has to go to bills, so the payday plan leaves it for savings and you.
        </p>
      )}

      {showNow && sp && (
        <>
          <div className="eyebrow mt">{isToday ? 'Spending Before Today’s Check' : `Spending Until ${next}`}</div>
          <div className="coverage-math mt-s">
            <div className="row between small">
              <span>{name(sp.account)} now</span>
              <span className="num strong">{usd(sp.balance)}</span>
            </div>
            {flNote(sp.account)}
          </div>
          <p className="small ink2" style={{ margin: '8px 0 0' }}>
            {sp.balance < 0
              ? `${sp.account.name} is overdrawn. Move ${usd(-sp.balance, true)} in to bring it back to $0.`
              : isToday
                ? 'Your share of today’s check goes on top of this.'
                : `All yours until ${next}, groceries and gas included. Buy them whenever you need to.`}
          </p>
        </>
      )}

      {shown.length > 0 && (
        <>
          <button className="link-btn small mt" onClick={() => setOpen(!open)}>
            {open ? 'Hide Bills' : `Show the ${mineShown} Bill${mineShown === 1 ? '' : 's'}`}
          </button>
          {open && (
            <div className="list mt-s">
              {shown.map((x) => (
                <div key={`${x.bill.id}${x.due}`} className="row between small" style={{ padding: '4px 0', opacity: x.paid ? 0.55 : 1 }}>
                  <span>
                    {x.paid ? '✓ ' : ''}
                    {x.bill.name} · {fmtDay(x.date)}
                    {x.bill.toRoommate ? ' · to roommate' : ''}
                  </span>
                  <span className="row" style={{ gap: 8 }}>
                    <span className="num">{x.paid ? 'paid' : x.amount < 0 ? `+${usd(-x.amount)}` : usd(x.amount)}</span>
                    {!isPartnerBill(x.bill) && (
                      <button
                        className="link-btn tiny"
                        onClick={() =>
                          void saveBill(
                            !x.paid
                              ? { ...x.bill, paidThrough: x.due, notPaidFor: null }
                              : paidByHand(x.bill, x.due)
                                ? { ...x.bill, paidThrough: addDays(x.due, -1) }
                                : { ...x.bill, notPaidFor: x.due },
                          )
                        }
                        aria-label={x.paid ? `${x.bill.name} isn’t paid yet` : `${x.bill.name} is already paid`}
                      >
                        {!x.paid ? 'Already Paid' : paidByHand(x.bill, x.due) ? 'Undo' : 'Not Paid'}
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {!chosen && <AccountPicks data={data} />}
      <p className="tiny muted" style={{ margin: '8px 0 0' }}>
        {b.asOf ? `Balances as of ${fmtShort(b.asOf)}. ` : ''}Uses the available balance, so pending charges are already out.
      </p>
    </div>
  );
}

/** Community build: open a Marcus account through Pebbles' link. */
function MarcusSignUp() {
  const [why, setWhy] = useState(false);
  const open = () => {
    if (desktop) void desktop.openExternal(MARCUS_REFERRAL);
    else if (platformKind === 'android') void Browser.open({ url: MARCUS_REFERRAL });
    else window.open(MARCUS_REFERRAL, '_blank');
  };
  return (
    <div className="mt-s">
      <button className="btn primary small" onClick={open}>
        <PiggyBank /> Open a Marcus Account
      </button>
      <button className="tour-skip" style={{ display: 'block', marginTop: 8 }} onClick={() => setWhy(!why)} aria-expanded={why}>
        Why sign up through Pebbles?
      </button>
      {why && (
        <p className="tiny ink2" style={{ margin: '6px 0 0' }}>
          It’s a referral link: you get an extra 1% APY on top of Marcus’s regular rate for your first 3 months, and so does the person who shared Pebbles. Nothing else changes, it’s the same free
          account, and you can always sign up on marcus.com instead.
        </p>
      )}
    </div>
  );
}

/** An earlier paycheck's plan: what it was split into, where savings went, and the moves (you can still check them off). */
export function PastPlanCard({ data, back, setBack }: { data: AppData; back: number; setBack: (n: number) => void }) {
  const p = data.planFor(data.upcoming.period.index - back);
  const { plan, period } = p;
  const a = p.actual;
  const [editing, setEditing] = useState(false);
  // once you've said (or the bank shows) what really happened, the top shows that instead of the plan
  const shown = a
    ? actualView(plan, a)
    : { net: plan.net, bills: plan.bills, savings: plan.savings, essentials: plan.essentials, debt: plan.debt, enjoy: Math.max(0, plan.personal), allocations: plan.allocations };
  const mine = yourMoney(shown.essentials, shown.enjoy);
  return (
    <>
      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <button className="icon-btn" onClick={() => setBack(back + 1)} aria-label="Earlier paycheck">
            <ChevronLeft />
          </button>
          <div className="center">
            <div className="eyebrow">{back === 1 ? 'Last Paycheck' : `${back} Paychecks Ago`}</div>
            <div className="strong">Paid {fmtDay(period.payday)}</div>
          </div>
          <button className="icon-btn" onClick={() => setBack(back - 1)} aria-label="Later paycheck">
            <ChevronRight />
          </button>
        </div>
        <div className="hero-number center" style={{ margin: '4px 0' }}>
          {usd(shown.net)}
        </div>
        <div className="small ink2 center">
          {p.received ? 'Take-home that came in' : 'Expected take-home (no deposit recorded)'}
          {data.paychecks.get(period.start)?.depositPending ? ' · pending' : ''}
        </div>
        <div className="mt">
          <SplitBar
            total={shown.net}
            parts={[
              { key: 'bills', label: 'Bills', value: shown.bills, color: 'var(--sapphire)', hint: plan.billsTopUp ? 'Into your Bills account' : 'Bills' },
              {
                key: 'you',
                label: 'Your Money',
                value: shown.essentials + shown.enjoy,
                color: 'var(--amethyst)',
                hint: `${usd(mine.basics, true)} groceries, gas & basics · ${usd(mine.enjoy, true)} to enjoy`,
              },
              { key: 'save', label: 'Savings', value: shown.savings, color: 'var(--jade)', hint: `${pebbles(shown.savings)} pebbles` },
              ...(shown.debt > 0 ? [{ key: 'debt', label: 'Debt', value: shown.debt, color: 'var(--spend)' }] : []),
            ]}
          />
          {a && <div className="tiny muted mt-s">What actually happened{a.source === 'you' ? ', as you entered it' : ', from your bank'}. The plan is in the table below.</div>}
        </div>
        {shown.allocations.length > 0 && (
          <div className="mt">
            <div className="eyebrow" style={{ marginBottom: 4 }}>
              Savings Went To
            </div>
            {shown.allocations.map((a) => {
              const g = data.goals.find((x) => x.id === a.goalId);
              return (
                <div key={a.goalId} className="row" style={{ padding: '4px 0' }}>
                  {g && <GemIcon gem={g.gem} size={16} />}
                  <span className="grow small">{g?.name ?? 'A goal'}</span>
                  <span className="amount small">+{pebbles(a.amount)}</span>
                </div>
              );
            })}
          </div>
        )}
        <div className="mt">
          <div className="row between">
            <div className="eyebrow">What Actually Happened</div>
            <button className="btn ghost small" onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </button>
          </div>
          {a ? (
            <>
              <div className="coverage-math mt-s">
                <div className="row between tiny muted">
                  <span />
                  <span style={{ display: 'flex', gap: 18 }}>
                    <span style={{ width: 70, textAlign: 'right' }}>Planned</span>
                    <span style={{ width: 70, textAlign: 'right' }}>Actual</span>
                  </span>
                </div>
                {[
                  { k: 'Take-home', p: plan.net, v: a.net },
                  { k: 'To bills', p: plan.bills, v: a.bills },
                  { k: 'To savings', p: plan.savings, v: a.savings },
                  { k: 'Left for you', p: round2(plan.net - plan.bills - plan.savings), v: round2(a.net - a.bills - a.savings) },
                ].map((r) => (
                  <div key={r.k} className="row between small">
                    <span>{r.k}</span>
                    <span style={{ display: 'flex', gap: 18 }}>
                      <span className="num muted" style={{ width: 70, textAlign: 'right' }}>
                        {usd(r.p, true)}
                      </span>
                      <span className={`num strong ${Math.abs(r.v - r.p) >= 1 ? (r.k === 'Left for you' ? (r.v < r.p ? 'good' : 'warn') : '') : ''}`} style={{ width: 70, textAlign: 'right' }}>
                        {usd(r.v, true)}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
              <p className="tiny muted" style={{ margin: '6px 0 0' }}>
                {a.source === 'bank'
                  ? 'Filled in from your bank: what landed in your Bills account and savings between this payday and the next. Edit it if something was different.'
                  : 'As you entered it.'}
              </p>
            </>
          ) : (
            <p className="small muted" style={{ margin: '4px 0 0' }}>
              Nothing from your bank yet for this check. Tap Edit to enter what you moved.
            </p>
          )}
        </div>
        <p className="tiny muted" style={{ margin: '10px 0 0' }}>
          {p.saved ? 'The plan as Pebbles had it when this check came in.' : 'Rebuilt from your bills and goals today; Pebbles didn’t save a plan for this check.'}{' '}
          <button className="tour-skip" onClick={() => setBack(0)}>
            Back to the next paycheck
          </button>
        </p>
      </div>
      <div className="card mt">
        <div className="eyebrow">Payday Moves · {fmtDay(p.period.payday)}</div>
        <MovesList data={data} m={p} />
      </div>
      {editing && <ActualSheet data={data} period={period} planNet={plan.net} start={a ?? { net: plan.net, bills: plan.bills, savings: plan.savings }} onClose={() => setEditing(false)} />}
    </>
  );
}

/** Enter what really happened with a past check: take-home, what went to bills, what went to savings. */
function ActualSheet({
  data,
  period,
  planNet,
  start,
  onClose,
}: {
  data: AppData;
  period: { start: string; payday: string };
  planNet: number;
  start: { net: number; bills: number; savings: number };
  onClose: () => void;
}) {
  const toast = useToast();
  const [net, setNet] = useState<number | null>(start.net);
  const [bills, setBills] = useState<number | null>(start.bills);
  const [savings, setSavings] = useState<number | null>(start.savings);
  const rec = data.paychecks.get(period.start);
  const save = async (clear = false) => {
    const base = rec ?? {
      id: period.start,
      periodStart: period.start,
      payday: period.payday,
      estimatedNet: planNet,
      estimatedGross: 0,
      actualNet: null,
      actualGross: null,
      received: true,
      savingsOverride: null,
      split: null,
      goalAllocations: [],
      note: 'Entered by you',
    };
    await store.put(
      'paychecks',
      clear ? { ...base, actual: null } : { ...base, actualNet: net ?? base.actualNet, received: true, actual: { net: net ?? planNet, bills: bills ?? 0, savings: savings ?? 0, by: 'you' } },
    );
    toast(clear ? 'Back to what your bank shows' : 'Saved what happened');
    onClose();
  };
  return (
    <Sheet
      title={`What Happened · ${fmtDay(period.payday)}`}
      onClose={onClose}
      footer={
        <>
          {rec?.actual && (
            <button className="btn" onClick={() => void save(true)}>
              Use the Bank’s Numbers
            </button>
          )}
          <button className="btn primary" onClick={() => void save()}>
            Save
          </button>
        </>
      }
    >
      <div className="col gap-l">
        <p className="small ink2" style={{ margin: 0 }}>
          What really came in and where it went. Pebbles uses this for your history and averages; your goals keep following your savings account’s balance.
        </p>
        <div className="form-grid two">
          <Field label="Take-Home That Came In">
            <NumberInput value={net} onChange={setNet} prefix="$" money allowEmpty />
          </Field>
          <Field label="Went to Bills">
            <NumberInput value={bills} onChange={setBills} prefix="$" money allowEmpty />
          </Field>
          <Field label="Went to Savings">
            <NumberInput value={savings} onChange={setSavings} prefix="$" money allowEmpty />
          </Field>
          <Field label="Left for You">
            <div className="big-number num">{usd((net ?? 0) - (bills ?? 0) - (savings ?? 0))}</div>
          </Field>
        </div>
      </div>
    </Sheet>
  );
}

/** Which account is for bills, which for spending, and where PayPal pulls from (Settings → Budget, and first-time setup). */
export function AccountPicks({ data, inSettings }: { data: AppData; inSettings?: boolean }) {
  const c = data.coverage;
  const b = c.bills;
  const sp = c.spending;
  const pickable = data.accounts.filter((a) => (a.type === 'checking' || a.type === 'savings') && !a.holdsGoals && (a.available ?? a.balance) != null);
  if (!pickable.length) return inSettings ? <p className="small muted">Connect your bank (Budget → Accounts) to pick your bills and spending accounts.</p> : null;
  const chosen = !!data.settings.budget.billsAccountId;
  const name = (a: Account) => `${a.institution && !a.name.includes(a.institution) ? `${a.institution} ` : ''}${a.name}`;
  const hasPaypal = data.accounts.some((a) => /paypal/i.test(`${a.name} ${a.institution ?? ''}`));
  const pick = (key: 'billsAccountId' | 'spendingAccountId', id: string) =>
    void saveSettings((s) => ({
      ...s,
      budget: { ...s.budget, billsAccountId: s.budget.billsAccountId ?? b?.account.id ?? null, spendingAccountId: s.budget.spendingAccountId ?? sp?.account.id ?? null, [key]: id || null },
    }));
  const select = (key: 'billsAccountId' | 'spendingAccountId', value: string, label: string, allowNone: boolean) => (
    <label className="row between small" style={{ gap: 8 }}>
      <span className="ink2">{label}</span>
      <select className="input coverage-pick" value={value} aria-label={label} onChange={(e) => pick(key, e.target.value)}>
        {allowNone && <option value="">None</option>}
        {pickable.map((a) => (
          <option key={a.id} value={a.id}>
            {name(a)}
            {a.mask ? ` ••${a.mask}` : ''}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className={inSettings ? 'col' : 'coverage-accounts mt'} style={inSettings ? { gap: 10 } : undefined}>
      {!chosen && (
        <p className="small ink2" style={{ margin: '0 0 6px' }}>
          Which account is only for bills? Once you pick it, the payday plan counts what’s already in it and only tops it up.
        </p>
      )}
      {select('billsAccountId', b?.account.id ?? '', 'Bills Account', false)}
      {select('spendingAccountId', sp?.account.id ?? '', 'Spending Account', true)}
      {hasPaypal && (
        <label className="row between small" style={{ gap: 8 }}>
          <span className="ink2">PayPal Pays From</span>
          <select
            className="input coverage-pick"
            value={data.settings.budget.paypalFromAccountId ?? data.paypalFrom?.id ?? 'paypal-balance'}
            aria-label="PayPal Pays From"
            onChange={(e) => void saveSettings((s) => ({ ...s, budget: { ...s.budget, paypalFromAccountId: e.target.value } }))}
          >
            {pickable.map((a) => (
              <option key={a.id} value={a.id}>
                {name(a)}
                {a.mask ? ` ••${a.mask}` : ''}
              </option>
            ))}
            <option value="paypal-balance">PayPal Balance</option>
          </select>
        </label>
      )}
      {!chosen && b && (
        <button className="btn small mt-s" onClick={() => pick('billsAccountId', b.account.id)}>
          Use These Accounts
        </button>
      )}
    </div>
  );
}

/**
 * Home: three numbers at a glance. Bills (what's left in the Bills account once its bills are paid), groceries,
 * gas & basics until payday, and guilt-free money. Tap to see how each is figured.
 */
export function MoneyGlance({ data }: { data: AppData }) {
  const [open, setOpen] = useState(false);
  const c = data.coverage;
  const b = c.bills;
  const sp = c.spending;
  const plan = data.plan;
  // bills: after what's due before payday; if that's covered, after next check's move and the bills until the one after
  let billsLeft: number | null = null;
  if (b) {
    const before = round2(b.balance - b.reserved - b.dueBeforePayday);
    const planned = data.settings.budget.billsAccountId && plan.billsTopUp && data.upcoming.period.payday === c.nextPayday ? plan.bills : b.topUp;
    billsLeft = before < 0 ? before : round2(before + planned - b.dueNextCycle);
  }
  // groceries/gas/basics and guilt-free: from the Spending account when there is one, else this check's plan
  const basics = plan.essentials;
  const free = sp ? sp.balance : plan.personal;
  const tone = (v: number) => (v < 0 ? 'bad' : 'good');
  const tiles = [
    b && billsLeft != null ? { key: 'bills', icon: <Landmark />, value: billsLeft, color: 'var(--sapphire)', label: 'Bills account after its bills', tone: tone(billsLeft) } : null,
    sp ? null : { key: 'basics', icon: <ShoppingBasket />, value: basics, color: 'var(--citrine)', label: 'Groceries, gas & basics this check', tone: '' },
    { key: 'free', icon: <Smile />, value: free, color: 'var(--amethyst)', label: sp ? `${sp.account.name} until payday (groceries & gas included)` : 'Guilt-free this check', tone: tone(free) },
  ].filter(Boolean) as { key: string; icon: ReactNode; value: number; color: string; label: string; tone: string }[];
  return (
    <>
      <button className="card mt glance" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Hide the details' : 'Show the details'}>
        <div className="glance-row">
          {tiles.map((t) => (
            <div key={t.key} className="glance-tile" title={t.label}>
              <span className="glance-icon" style={{ background: `color-mix(in srgb, ${t.color} 16%, var(--card))`, color: t.color }}>
                {t.icon}
              </span>
              <span className={`glance-num num ${t.tone}`}>
                {t.value < 0 ? '−' : ''}
                {usd(Math.abs(t.value), true)}
              </span>
              {open && <span className="tiny muted center">{t.label}</span>}
            </div>
          ))}
          <ChevronDown className="glance-chev" style={{ transform: open ? 'rotate(180deg)' : undefined }} />
        </div>
      </button>
      {open && <CoverageCard data={data} />}
    </>
  );
}

/** Exactly how the "same every check" amount is worked out. */

type Steady = NonNullable<NonNullable<AppData['coverage']['bills']>['steady']>;

/** Under the Bills number: what's in it, the short version of the math, and a way to see all of it. */
function SteadyBreakdown({ st, balance }: { st: Steady; balance: number }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const cu = st.catchUp;
  const after = cu ? st.cycles[cu.checks]?.payday : null;
  return (
    <div className="mt-s">
      <button className="link-btn small row gap-s" onClick={() => setOpen(!open)} aria-expanded={open}>
        What’s in {usd(st.perCheck, true)} {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {open && (
        <div className="coverage-math mt-s">
          <div className="row between small">
            <span>Bills</span>
            <span className="num">{usd(st.base, true)}</span>
          </div>
          {cu && (
            <div className="row between small">
              <span>
                Buffer top-up · {cu.checks} check{cu.checks === 1 ? '' : 's'}
              </span>
              <span className="num">+{usd(cu.perCheck, true)}</span>
            </div>
          )}
          <div className="divider" style={{ margin: '6px 0' }} />
          <div className="row between small">
            <span className="strong">Each check</span>
            <span className="num strong">{usd(st.perCheck, true)}</span>
          </div>
          {cu && after && (
            <div className="tiny muted">
              Then {usd(st.base, true)} from {fmtShort(after)}
            </div>
          )}

          <div className="eyebrow mt">The Math</div>
          <div className="row between tiny">
            <span>Bills a year ÷ 26.07 paydays</span>
            <span className="num">
              {usd(st.yearBills, true)} ÷ 26.07 = {usd(st.base)}
            </span>
          </div>
          {cu ? (
            <>
              <div className="row between tiny">
                <span>Buffer needed now · has</span>
                <span className="num">
                  {usd(st.shouldHave, true)} · {usd(balance + st.incoming, true)}
                </span>
              </div>
              <div className="row between tiny">
                <span>Short · top-up</span>
                <span className="num">
                  {usd(cu.total, true)} · {usd(cu.perCheck, true)} × {cu.checks}
                </span>
              </div>
            </>
          ) : st.ahead >= 1 ? (
            <div className="row between tiny">
              <span>Buffer needed now · has</span>
              <span className="num good">
                {usd(st.shouldHave, true)} · {usd(balance + st.incoming, true)}
              </span>
            </div>
          ) : null}
          <div className="row between tiny">
            <span>Lowest it gets</span>
            <span className="num">
              {usd(st.lowest)}
              {st.lowestDate ? ` · ${fmtShort(st.lowestDate)}` : ''}
            </span>
          </div>
          <button className="link-btn small mt-s" onClick={() => setAll(true)}>
            See All the Math
          </button>
        </div>
      )}
      {all && <SteadyMathSheet st={st} balance={balance} onClose={() => setAll(false)} />}
    </div>
  );
}

/** Every number behind the Bills amount: the year of bills, the buffer, and the account check by check. */
function SteadyMathSheet({ st, balance, onClose }: { st: Steady; balance: number; onClose: () => void }) {
  const [more, setMore] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const cu = st.catchUp;
  const rows = more ? st.cycles : st.cycles.slice(0, 26);
  const lowestAt = st.cycles.reduce((m, c) => (c.lowest < m ? c.lowest : m), Infinity);
  const grid = { display: 'grid', gridTemplateColumns: '1.1fr 0.9fr 1fr 1fr', gap: 6, alignItems: 'baseline' } as const;
  return (
    <Sheet title={`How ${usd(st.perCheck, true)} Is Figured`} onClose={onClose}>
      <div className="col gap-l">
        <section>
          <div className="eyebrow">1 · Your Bills for a Year</div>
          <div className="coverage-math mt-s">
            {st.perBill.map((x) => (
              <div key={x.name} className="row between tiny">
                <span>{x.name}</span>
                <span className="num">
                  {usd(x.amount)} × {x.timesAYear} = {usd(x.perYear)}
                </span>
              </div>
            ))}
            <div className="divider" style={{ margin: '6px 0' }} />
            <div className="row between small">
              <span>A year of bills</span>
              <span className="num">{usd(st.yearBills)}</span>
            </div>
            <div className="row between small">
              <span className="strong">÷ 26.07 paydays (one every 14 days)</span>
              <span className="num strong">{usd(st.base)}</span>
            </div>
          </div>
        </section>

        <section>
          <div className="eyebrow">2 · The Buffer</div>
          <p className="tiny muted" style={{ margin: '4px 0 0' }}>
            Most months have two paydays and some have three, so with the same amount every check the account has to carry a buffer for the stretches with only two.
          </p>
          <div className="coverage-math mt-s">
            {st.bufferFor && (
              <div className="row between small">
                <span>Tightest point at {usd(st.base, true)} alone</span>
                <span className="num">{fmtShort(st.bufferFor)}</span>
              </div>
            )}
            <div className="row between small">
              <span>Needed in the account now{st.cushion > 0 ? ` (keeps ${usd(st.cushion, true)} then)` : ''}</span>
              <span className="num">{usd(st.shouldHave)}</span>
            </div>
            <div className="row between small">
              <span>In the account</span>
              <span className="num">{usd(balance)}</span>
            </div>
            <OnItsWay st={st} />
            <div className="divider" style={{ margin: '6px 0' }} />
            {cu ? (
              <>
                <div className="row between small">
                  <span>Short</span>
                  <span className="num warn">{usd(cu.total)}</span>
                </div>
                <div className="row between small">
                  <span className="strong">Top-up</span>
                  <span className="num strong">
                    {usd(cu.perCheck, true)} × {cu.checks} = {usd(cu.perCheck * cu.checks, true)}
                  </span>
                </div>
                <p className="tiny muted" style={{ margin: '4px 0 0' }}>
                  This has every bill in the table below paid on its due date{st.cushion > 0 ? ` with the ${usd(st.cushion, true)} cushion` : ', with nothing extra'}. Move the {usd(cu.total)} in at
                  once and the top-up goes away.
                </p>
              </>
            ) : (
              <div className="row between small">
                <span>{st.ahead >= 1 ? 'Ahead by' : 'Top-up'}</span>
                <span className="num good">{st.ahead >= 1 ? usd(st.ahead) : 'None needed'}</span>
              </div>
            )}
          </div>
        </section>

        {st.shortWhy && cu && <ShortWhy st={st} />}

        <section>
          <div className="eyebrow">{st.shortWhy && cu ? '4' : '3'} · Check by Check</div>
          <p className="tiny muted" style={{ margin: '4px 0 0' }}>
            Every payday’s deposit and the bills until the next one. Tap a row for its bills.
          </p>
          <div className="coverage-math mt-s">
            <div className="tiny muted" style={grid}>
              <span>Payday</span>
              <span className="num">In</span>
              <span className="num">Bills</span>
              <span className="num">After</span>
            </div>
            {st.startBills.length > 0 && (
              <div className="tiny" style={grid}>
                <span>Now ({usd(balance + st.incoming, true)})</span>
                <span className="num">—</span>
                <span className="num">−{usd(st.startBills.reduce((t, e) => t + e.amount, 0))}</span>
                <span className="num">{usd(balance + st.incoming - st.startBills.reduce((t, e) => t + e.amount, 0))}</span>
              </div>
            )}
            {rows.map((c) => {
              const out = c.bills.reduce((t, e) => t + e.amount, 0);
              const isLow = c.lowest === lowestAt;
              return (
                <div key={c.payday}>
                  <button
                    className="tiny"
                    style={{ ...grid, width: '100%', background: 'none', border: 0, padding: '3px 0', color: 'inherit', textAlign: 'left' }}
                    onClick={() => setOpenRow(openRow === c.payday ? null : c.payday)}
                  >
                    <span className={isLow ? 'warn' : ''}>{fmtShort(c.payday)}</span>
                    <span className="num">+{usd(c.deposit, true)}</span>
                    <span className="num">{out ? `−${usd(out)}` : '—'}</span>
                    <span className={`num ${isLow ? 'warn' : ''}`}>{usd(c.after)}</span>
                  </button>
                  {openRow === c.payday && (
                    <div className="tiny muted" style={{ padding: '0 0 6px 10px' }}>
                      {c.bills.length ? c.bills.map((e) => `${fmtShort(e.date)} ${e.name} ${usd(e.amount)}`).join(' · ') : 'No bills until the next payday'}
                      {c.lowest < c.after ? ` · lowest ${usd(c.lowest)}` : ''}
                    </div>
                  )}
                </div>
              );
            })}
            {st.cycles.length > 26 && (
              <button className="link-btn tiny mt-s" onClick={() => setMore(!more)}>
                {more ? 'Show the First Year' : `Show All ${st.cycles.length} Checks (Two Years)`}
              </button>
            )}
          </div>
        </section>
      </div>
    </Sheet>
  );
}

const monthName = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: '2-digit' }).replace(' ', ' ’');

/** This payday's money, counted before it's moved. */
function OnItsWay({ st }: { st: Steady }) {
  if (!st.incoming) return null;
  return (
    <div className="row between small">
      <span>{st.incoming > 0 ? '+ Still to move in' : '− Still to move out'}</span>
      <span className="num">
        {st.incoming > 0 ? '+' : '−'}
        {usd(Math.abs(st.incoming))}
      </span>
    </div>
  );
}

/** Where the shortfall comes from: the account at the bills amount alone, from now to the tightest point. */
function ShortWhy({ st }: { st: Steady }) {
  const w = st.shortWhy!;
  const short = round2(st.cushion - w.landsAt);
  const lowEnd = Math.min(...w.months.map((m) => m.end));
  const two = w.months.find((m) => m.paydays === 2);
  const grid = { display: 'grid', gridTemplateColumns: '0.9fr 0.5fr 1fr 1fr 1fr', gap: 6, alignItems: 'baseline' } as const;
  return (
    <section>
      <div className="eyebrow">3 · Where the Shortfall Comes From</div>
      <p className="tiny muted" style={{ margin: '4px 0 0' }}>
        The account played out at {usd(st.base, true)} a check alone, no top-up, from today to {fmtShort(w.date)}, when it runs lowest.
      </p>
      <div className="coverage-math mt-s">
        <div className="row between small">
          <span>In the account now</span>
          <span className="num">{usd(w.start - st.incoming)}</span>
        </div>
        <OnItsWay st={st} />
        <div className="row between small">
          <span>
            + {w.paydays} paychecks × {usd(st.base, true)}
          </span>
          <span className="num">+{usd(w.deposits)}</span>
        </div>
        <div className="row between small">
          <span>
            − {w.bills} bills through {fmtShort(w.date)}
          </span>
          <span className="num">−{usd(w.billsTotal)}</span>
        </div>
        <div className="divider" style={{ margin: '6px 0' }} />
        <div className="row between small">
          <span className="strong">Right after {fmtShort(w.date)}’s bills</span>
          <span className={`num strong ${w.landsAt < 0 ? 'bad' : ''}`}>{usd(w.landsAt)}</span>
        </div>
        {st.cushion > 0 && (
          <div className="row between small">
            <span>Cushion to keep</span>
            <span className="num">{usd(st.cushion)}</span>
          </div>
        )}
        <div className="row between small">
          <span className="strong">Short{st.cushion > 0 ? ` (${usd(st.cushion, true)} − ${usd(w.landsAt)})` : ''}</span>
          <span className="num strong warn">{usd(short)}</span>
        </div>
      </div>

      <div className="small strong mt">Month by month</div>
      <div className="coverage-math mt-s">
        <div className="tiny muted" style={grid}>
          <span>Month</span>
          <span className="num">Checks</span>
          <span className="num">In</span>
          <span className="num">Bills</span>
          <span className="num">End</span>
        </div>
        {w.months.map((m) => (
          <div key={m.month} className="tiny" style={grid}>
            <span className={m.paydays >= 3 ? 'good' : ''}>{monthName(m.month)}</span>
            <span className={`num ${m.paydays >= 3 ? 'good' : ''}`}>{m.paydays}</span>
            <span className="num">+{usd(m.deposits, true)}</span>
            <span className="num">−{usd(m.bills, true)}</span>
            <span className={`num ${m.end === lowEnd ? 'warn' : ''}`}>{usd(m.end, true)}</span>
          </div>
        ))}
      </div>
      <p className="tiny muted" style={{ margin: '6px 0 0' }}>
        {two ? `A two-check month brings in ${usd(two.deposits, true)}; your bills run about ${usd(st.yearBills / 12, true)} a month. ` : ''}
        Three-check months (in green) catch up, but they don’t come evenly, so the balance drifts down through the two-check stretches. That gap, not money spent, is usually what the top-up covers.
        Money taken out of the account adds to it.
      </p>
    </section>
  );
}
