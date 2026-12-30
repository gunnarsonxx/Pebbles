import { useMemo, useState } from 'react';
import { Field, NumberInput, Sheet, GemIcon, useToast } from '../components';
import { SplitBar } from '../charts';
import { buildPlan } from '../../core/budget';
import { addDays, fmtDay } from '../../core/dates';
import { pebbles, usd } from '../../core/money';
import { receivePaycheck } from '../../data/actions';
import type { AppData } from '../../data/useData';
import type { PaycheckEstimate } from '../../core/paycheck';

/** Payday! Confirm what landed and drop the savings into your goals. */
export function ReceiveSheet({ data, estimate, onClose }: { data: AppData; estimate: PaycheckEstimate; onClose: () => void }) {
  const toast = useToast();
  const rec = data.paychecks.get(estimate.period.start);
  const [actual, setActual] = useState<number | null>(rec?.actualNet ?? estimate.net);
  const [savingsOverride, setSavingsOverride] = useState<number | null>(rec?.savingsOverride ?? null);
  const nextPayday = addDays(estimate.period.payday, 14);

  // the same bills and debt amounts as the Plan page, when it's the check the plan is for
  const same = estimate.period.start === data.upcoming.period.start ? data.plan : null;

  const plan = useMemo(
    () =>
      buildPlan({
        settings: data.settings,
        net: actual ?? estimate.net,
        payday: estimate.period.payday,
        nextPayday,
        bills: same ? data.planBills : data.bills,
        billsTopUp: same?.billsTopUp ? same.bills : null,
        debt: same && same.debt > 0 ? { min: same.debt, extra: 0 } : null,
        essentials: data.essentials,
        // ignore this paycheck's earlier contributions so re-recording is stable
        goals: data.goals,
        contributions: data.contributions.filter((c) => c.paycheckId !== estimate.period.start),
        savingsOverride,
      }),
    [actual, estimate, data, nextPayday, savingsOverride, same],
  );

  const goalName = (id: string) => data.goals.find((g) => g.id === id);
  // with a pay stub, what that stub's own hours should pay (the same comparison as Home and Pay)
  const expected = rec?.note === 'From pay stub' ? rec.estimatedNet : estimate.net;
  const diff = (actual ?? 0) - expected;

  return (
    <Sheet
      title={`Payday · ${fmtDay(estimate.period.payday)}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Not Yet
          </button>
          <button
            className="btn primary"
            disabled={actual == null || actual <= 0}
            onClick={async () => {
              await receivePaycheck({
                period: estimate.period,
                estimatedNet: estimate.net,
                estimatedNetRaw: estimate.withholding.net,
                estimatedGross: estimate.gross.gross,
                actualNet: actual ?? estimate.net,
                split: { bills: plan.bills, essentials: plan.essentials, savings: plan.savings, personal: plan.personal, debt: plan.debt },
                allocations: plan.allocations,
              });
              toast(plan.savings > 0 ? `+${pebbles(plan.savings)} pebbles added to your savings` : 'Paycheck recorded');
              onClose();
            }}
          >
            Split My Paycheck
          </button>
        </>
      }
    >
      <div className="col gap-l">
        <Field label="What Landed in Your Account" hint={`Pebbles estimated ${usd(expected)}`}>
          <NumberInput value={actual} onChange={setActual} prefix="$" autoFocus ariaLabel="Actual take-home" />
        </Field>
        {actual != null && Math.abs(diff) >= 1 && (
          <p className="small ink2">
            {diff > 0 ? 'A little more' : 'A little less'} than estimated ({usd(Math.abs(diff))}). Pebbles learns from your last few paychecks and adjusts future estimates automatically.
          </p>
        )}
        <SplitBar
          total={plan.net}
          parts={[
            { key: 'bills', label: 'Bills', value: plan.bills, color: 'var(--sapphire)' },
            { key: 'you', label: 'Your Money', value: plan.essentials + Math.max(0, plan.personal), color: 'var(--amethyst)' },
            { key: 'save', label: 'Savings', value: plan.savings, color: 'var(--jade)' },
            ...(plan.debt > 0 ? [{ key: 'debt', label: 'Debt', value: plan.debt, color: 'var(--spend)' }] : []),
          ]}
        />
        <Field label="Savings from This Check">
          <input
            className="range"
            type="range"
            min={0}
            max={Math.max(0, Math.floor(plan.available))}
            step={5}
            value={plan.savings}
            onChange={(e) => setSavingsOverride(Number(e.target.value))}
            aria-label="Savings amount"
          />
        </Field>
        {plan.allocations.length > 0 ? (
          <div className="card tint" style={{ padding: 14 }}>
            <div className="eyebrow" style={{ marginBottom: 8 }}>
              Pebbles Going To
            </div>
            {plan.allocations.map((a) => {
              const g = goalName(a.goalId);
              return (
                <div key={a.goalId} className="row" style={{ padding: '5px 0' }}>
                  {g && <GemIcon gem={g.gem} size={18} />}
                  <div className="grow">
                    <div className="strong">{g?.name}</div>
                    <div className="tiny muted">{a.reason}</div>
                  </div>
                  <div className="amount">+{pebbles(a.amount)}</div>
                </div>
              );
            })}
          </div>
        ) : (
          plan.savings > 0 && <p className="small muted">Add a savings goal to send these pebbles somewhere specific.</p>
        )}
        {plan.notes.map((n) => (
          <p key={n} className="small ink2">
            {n}
          </p>
        ))}
      </div>
    </Sheet>
  );
}
