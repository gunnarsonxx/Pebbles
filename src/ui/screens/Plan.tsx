import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Settings as SettingsIcon } from 'lucide-react';
import { isCanada } from '../../core/canada';
import type { AppData } from '../../data/useData';
import type { GoTo } from '../App';
import { SplitBar } from '../charts';
import { CategoryIcon, GemIcon } from '../components';
import { CoverageCard, PastPlanCard } from '../AutopilotCards';
import { useEffect, useRef, useState } from 'react';
import { planShown, wantedPlan } from '../planJump';
import { isPartnerBill } from '../../core/household';
import { RoommateCard } from '../RoommateCard';
import { HouseholdCard } from '../HouseholdCard';
import { WhyLine } from '../WhyLine';
import { TightCard } from '../TightCard';
import { periodByIndex } from '../../core/pay';
import { monthlyBillsTotal, perCheckOf } from '../../core/budget';
import { detectRecurring } from '../../core/analytics';
import { fmtDay, fmtShort, addDays } from '../../core/dates';
import { FOOD_PLAN_LABEL } from '../../core/food';
import { exactUsd, usd, pebbles, yourMoney } from '../../core/money';
import { setSavingsOverride } from '../../data/actions';

export function PlanScreen({ data, go }: { data: AppData; go: GoTo }) {
  const [back, setBack] = useState(() => (wantedPlan() === 'last' ? 1 : 0)); // looking at an earlier paycheck's plan
  const [ahead, setAhead] = useState(() => wantedPlan() === 'next'); // the next paycheck's stretch, opened
  const planRef = useRef<HTMLDivElement>(null);
  // from Home's Details: go straight to that paycheck's plan
  useEffect(() => {
    if (!wantedPlan()) return;
    const t = setTimeout(() => {
      planRef.current?.scrollIntoView({ block: 'start' });
      planShown();
    }, 60);
    return () => clearTimeout(t);
  }, []);
  const { plan, essentials, upcoming } = data;
  const recurring = detectRecurring(data.txns, data.bills, data.today, { thorough: true, dismissed: new Set([...data.dismissed].filter((d) => d.startsWith('bill:')).map((d) => d.slice(5))) }).slice(
    0,
    15,
  );
  const monthly = monthlyBillsTotal(data.planBills);
  const override = data.paychecks.get(upcoming.period.start)?.savingsOverride ?? null;

  if (back > 0)
    return (
      <div>
        <PastPlanCard data={data} back={back} setBack={setBack} />
      </div>
    );

  const lastPayday = periodByIndex(data.settings.pay, upcoming.period.index - 1).payday;
  const mine = yourMoney(plan.essentials, plan.personal);
  const isPayday = data.coverage.nextPayday === data.today;
  const planCard = (
    <div className="card jump-to" ref={planRef}>
      <div className="card-head">
        <div>
          <div className="eyebrow">Paycheck Plan · {fmtDay(upcoming.period.payday)}</div>
          <div className="small muted">
            {usd(plan.net)} {data.paychecks.get(upcoming.period.start)?.actualNet != null ? 'take-home from your stub' : 'expected take-home'}
          </div>
        </div>
        <button className="btn ghost small" onClick={() => setBack(1)} aria-label="Earlier paychecks">
          <ChevronLeft /> Earlier
        </button>
      </div>
      <SplitBar
        total={plan.net}
        parts={[
          {
            key: 'bills',
            label: 'Bills',
            value: plan.bills,
            color: 'var(--sapphire)',
            hint: plan.billsTopUp
              ? `Into ${data.coverage.bills?.account.name ?? 'your Bills Account'} · covers bills through ${fmtShort(data.coverage.followingPayday)}`
              : data.settings.budget.billsMode === 'due_dates'
                ? `Due by ${fmtShort(addDays(data.afterUpcoming.payday, -1))}`
                : 'Even share of monthly bills',
          },
          {
            key: 'you',
            label: 'Your Money',
            value: plan.essentials + Math.max(0, plan.personal),
            color: 'var(--amethyst)',
            hint: `${usd(mine.basics, true)} groceries, gas & basics · ${usd(mine.enjoy, true)} to enjoy`,
          },
          { key: 'save', label: 'Savings', value: plan.savings, color: 'var(--jade)', hint: `${pebbles(plan.savings)} pebbles · ${Math.round(plan.savingsRate * 100)}%` },
          ...(plan.debt > 0 ? [{ key: 'debt', label: 'Debt', value: plan.debt, color: 'var(--spend)' }] : []),
        ]}
      />
      {plan.available > 0 && (
        <div className="mt-l">
          <div className="row between small">
            <span className="strong">Savings This Check</span>
            <span className="num">
              {exactUsd(plan.savings)}
              {override != null && (
                <button className="btn ghost small" onClick={() => void setSavingsOverride(upcoming.period, upcoming.net, upcoming.gross.gross, null)}>
                  Use suggestion ({exactUsd(plan.savingsSuggested)})
                </button>
              )}
            </span>
          </div>
          <input
            className="range"
            type="range"
            min={0}
            max={Math.max(0, Math.floor(plan.available))}
            step={1}
            value={plan.savings}
            aria-label="Savings this paycheck"
            onChange={(e) => void setSavingsOverride(upcoming.period, upcoming.net, upcoming.gross.gross, Number(e.target.value))}
          />
          <div className="row between tiny muted">
            <span>More for you</span>
            <span>More pebbles</span>
          </div>
        </div>
      )}
      {plan.notes.map((n) => (
        <p key={n} className="small ink2 mt">
          {n}
        </p>
      ))}
      <WhyLine data={data} only={data.coverage.bills ? ['savings'] : ['bills', 'savings']} />
      {plan.allocations.length > 0 && (
        <div className="mt">
          <div className="eyebrow" style={{ marginBottom: 4 }}>
            Savings Goes To
          </div>
          {plan.allocations.map((a) => {
            const g = data.goals.find((x) => x.id === a.goalId);
            return (
              <div key={a.goalId} className="row" style={{ padding: '5px 0' }}>
                {g && <GemIcon gem={g.gem} size={16} />}
                <span className="grow">
                  {g?.name} <span className="tiny muted">· {a.reason}</span>
                </span>
                <span className="amount small">+{pebbles(a.amount)}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div>
      {isPayday ? (
        <>
          <CoverageCard data={data} />
          <RoommateCard data={data} />
          <HouseholdCard data={data} />
          <TightCard data={data} />
          <div className="mt" />
          {planCard}
        </>
      ) : (
        <>
          <CoverageCard data={data} part="now" />
          <button className="link-btn small mt" onClick={() => setBack(1)}>
            See the Plan for Your {fmtShort(lastPayday)} Paycheck
          </button>
          <RoommateCard data={data} />
          <HouseholdCard data={data} />
          <TightCard data={data} />
          <button className="card mt row between" style={{ width: '100%', textAlign: 'left' }} onClick={() => setAhead(!ahead)} aria-expanded={ahead}>
            <div>
              <div className="eyebrow">
                Look Ahead · {fmtShort(data.coverage.nextPayday)} → {fmtShort(data.coverage.followingPayday)}
              </div>
              <div className="small muted">The next paycheck: what goes to bills, savings and you</div>
            </div>
            {ahead ? <ChevronUp size={18} className="muted" /> : <ChevronDown size={18} className="muted" />}
          </button>
          {ahead && (
            <>
              <CoverageCard data={data} part="ahead" />
              <div className="mt" />
              {planCard}
            </>
          )}
        </>
      )}

      <div className="grid two mt">
        <button className="card action-card" onClick={() => go('budget', 'bills')}>
          <span className="list-icon" style={{ background: 'color-mix(in srgb, var(--sapphire) 14%, var(--card))', color: 'var(--sapphire)' }}>
            <CalendarDays />
          </span>
          <div className="grow">
            <div className="eyebrow">Bills</div>
            <div className="strong">
              {usd(monthly)} a month · {usd(perCheckOf(monthly))} per paycheck
            </div>
            <div className="tiny muted">
              {plan.billsDue.length
                ? `This check covers ${plan.billsDue
                    .filter((x) => !isPartnerBill(x.bill))
                    .slice(0, 3)
                    .map((x) => x.bill.name)
                    .join(', ')}${plan.billsDue.length > 3 ? '…' : ''}`
                : 'Calendar, suggestions and roommate split'}
              {recurring.length ? ` · ${recurring.length} possible new bill${recurring.length === 1 ? '' : 's'}` : ''}
            </div>
          </div>
          <ChevronRight size={18} className="muted" />
        </button>

        <div className="card">
          <div className="card-head" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <div>
              <div className="eyebrow">Groceries, Gas & Basics</div>
              <div className="small muted">
                Part of your money · {usd(essentials.totalMonthly)} a month, {usd(essentials.perPaycheck)} per paycheck
              </div>
            </div>
            <button className="icon-btn" onClick={() => go('settings', 'budget')} aria-label="Household settings">
              <SettingsIcon />
            </button>
          </div>
          <div className="list">
            <div className="list-item">
              <CategoryIcon id="groceries" size={34} />
              <div className="grow">
                <div className="strong">Groceries</div>
                <div className="tiny muted">{essentials.groceriesReason}</div>
                <div className="tiny muted">
                  {isCanada(data.settings.stateTax.state) ? 'Canada’s Food Price Report' : 'USDA'} {FOOD_PLAN_LABEL[data.settings.household.foodPlan]}{' '}
                  {isCanada(data.settings.stateTax.state) ? 'level' : 'plan'}: {usd(essentials.groceriesPlan, true)}
                  {essentials.groceriesActualAvg > 0 && ` · you average ${usd(essentials.groceriesActualAvg, true)}`}
                </div>
              </div>
              <div className="amount">{usd(essentials.groceriesMonthly, true)}</div>
            </div>
            <div className="list-item">
              <CategoryIcon id="gas" size={34} />
              <div className="grow">
                <div className="strong">Gas</div>
                <div className="tiny muted">{essentials.gasReason}</div>
                {essentials.gasActualAvg > 0 && <div className="tiny muted">you average {usd(essentials.gasActualAvg, true)}</div>}
              </div>
              <div className="amount">{usd(essentials.gasMonthly, true)}</div>
            </div>
            <div className="list-item">
              <CategoryIcon id="household" size={34} />
              <div className="grow">
                <div className="strong">Other Basics</div>
                <div className="tiny muted">Toiletries, cleaning, pet food… (Settings → Budget)</div>
              </div>
              <div className="amount">{usd(essentials.otherMonthly, true)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
