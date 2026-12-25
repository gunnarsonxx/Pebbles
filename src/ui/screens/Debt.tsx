import { useState } from 'react';
import { CreditCard, FileWarning, HandCoins, Landmark, Minus, Pencil, Plus } from 'lucide-react';
import { debtSettings, type AppData } from '../../data/useData';
import { Empty, Field, NumberInput, Progress, Segmented, Sheet, TextInput, useConfirm } from '../components';
import { saveSettings } from '../../data/actions';
import { store } from '../../data/store';
import { debtPlan, ownPayments, owedNow } from '../../core/debt';
import { diffDays, fmtMonth, fmtShort, today } from '../../core/dates';
import { uid, usd } from '../../core/money';
import type { Debt, DebtSettings } from '../../core/types';

const KIND = {
  card: { label: 'Card', icon: CreditCard },
  loan: { label: 'Loan', icon: Landmark },
  collections: { label: 'Collections', icon: FileWarning },
  other: { label: 'Other', icon: HandCoins },
} as const;

const newDebt = (): Debt => ({ id: uid('d_'), name: '', kind: 'card', balance: 0, balanceDate: today(), apr: 0, minPayment: 0, createdAt: Date.now() });
const month = (d: string) => fmtMonth(d.slice(0, 7));
const cents = (v: number) => usd(v, Number.isInteger(v));

export function DebtView({ data }: { data: AppData }) {
  const [editing, setEditing] = useState<Debt | null>(null);
  const p = data.debts;
  const s = debtSettings(data.settings);
  const set = (patch: Partial<DebtSettings>) => void saveSettings((x) => ({ ...x, budget: { ...x.budget, debt: { ...debtSettings(x), ...patch } } }));
  const first = data.upcoming.period.payday;

  if (!p || !data.debtList.length)
    return (
      <div className="card">
        <Empty icon={<HandCoins className="big" />} title="Pay off what you owe">
          Add cards, loans and anything in collections. Pebbles works out when each one is gone and sets the payments aside from every check.
        </Empty>
        <div className="center">
          <button className="btn primary" onClick={() => setEditing(newDebt())}>
            <Plus /> Add a Debt
          </button>
        </div>
        {editing && <DebtSheet debt={editing} data={data} onClose={() => setEditing(null)} />}
      </div>
    );

  const more = debtPlan(data.debtList, data.accounts, { ...s, extraPerCheck: s.extraPerCheck + 25 }, first, data.bills);
  const sooner = p.freeDate && more.freeDate ? Math.round(diffDays(p.freeDate, more.freeDate) / 30.4) : null;
  const saves = Math.max(0, p.interest - more.interest);
  const byId = new Map(data.debtList.map((d) => [d.id, d]));
  const paid = data.debtList.filter((d) => owedNow(d, data.accounts) <= 0);
  const wanted = Math.round((p.minimums + s.extraPerCheck) * 100) / 100;
  const nextDirect = p.checks[0]?.direct ?? 0;
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="card">
        <div className="eyebrow">What You Owe</div>
        <div className="hero-number" style={{ margin: '6px 0 2px' }}>
          {usd(p.total)}
        </div>
        <div className={`strong ${p.freeDate ? 'good' : ''}`}>{!p.total ? 'All paid off' : p.freeDate ? `Debt-free ${month(p.freeDate)}` : 'Set an amount per check to see when it’s gone'}</div>
        {p.interest > 0 && p.freeDate && <div className="small muted">About {usd(p.interest, true)} in interest on the way</div>}
        {p.total > 0 && (
          <>
            <div className="divider" />
            <div className="row between">
              <div>
                <div className="strong">Extra Each Paycheck</div>
                <div className="tiny muted">{p.minimums > 0 ? `On top of ${cents(p.minimums)} for minimums` : 'On top of any minimums'}</div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button className="icon-btn" aria-label="Less" disabled={s.extraPerCheck <= 0} onClick={() => set({ extraPerCheck: Math.max(0, s.extraPerCheck - 5) })}>
                  <Minus />
                </button>
                <span className="big-number num" style={{ minWidth: 62, textAlign: 'center' }} aria-live="polite">
                  {usd(s.extraPerCheck, true)}
                </span>
                <button className="icon-btn" aria-label="More" onClick={() => set({ extraPerCheck: s.extraPerCheck + 5 })}>
                  <Plus />
                </button>
              </div>
            </div>
            {data.plan.debt < Math.min(wanted, nextDirect) - 0.5 && (
              <p className="small warn mt-s">
                The {fmtShort(first)} check only has room for {cents(data.plan.debt)} of this.
              </p>
            )}
            {more.freeDate && (
              <p className="small ink2 mt-s">
                {!p.freeDate
                  ? `$25 a check would clear it by ${month(more.freeDate)}.`
                  : sooner
                    ? `$25 more a check: done ${sooner} month${sooner === 1 ? '' : 's'} sooner${saves >= 1 ? `, and ${usd(saves, true)} less interest` : ''}.`
                    : null}
              </p>
            )}
            <div className="mt">
              <Segmented
                value={s.order}
                options={[
                  { value: 'small', label: 'Smallest First' },
                  { value: 'rate', label: 'Highest Rate First' },
                ]}
                onChange={(order) => set({ order })}
              />
            </div>
          </>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <div className="eyebrow">Your Debts, in Order</div>
          <button className="btn small" onClick={() => setEditing(newDebt())}>
            <Plus /> Add
          </button>
        </div>
        <div className="list">
          {[...p.order.map((id) => byId.get(id)!), ...paid].map((d) => {
            const left = owedNow(d, data.accounts);
            const K = KIND[d.kind];
            const start = d.settleFor && d.settleFor > 0 ? Math.min(d.settleFor, d.balance) : d.balance;
            const next = p.checks[0]?.byDebt.find((x) => x.id === d.id)?.amount;
            const done = p.done.get(d.id);
            return (
              <button key={d.id} className="list-item settings-link" onClick={() => setEditing(d)}>
                <span className="list-icon" style={{ background: 'color-mix(in srgb, var(--spend) 16%, var(--card))', color: 'var(--spend)' }}>
                  <K.icon />
                </span>
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="row between">
                    <span className="strong ellipsis">{d.name}</span>
                    <span className="amount">{left > 0 ? usd(left) : 'Paid off'}</span>
                  </span>
                  {left > 0 && (
                    <>
                      <span style={{ display: 'block', margin: '6px 0' }}>
                        <Progress value={start > 0 ? Math.max(0, 1 - left / start) : 0} color="var(--spend)" />
                      </span>
                      <span className="tiny muted" style={{ display: 'block' }}>
                        {[done ? `Gone ${month(done)}` : null, next ? `${cents(next)} next check` : null, d.apr > 0 ? `${d.apr}% APR` : null, d.settleFor ? 'settlement amount' : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </>
                  )}
                </span>
                <Pencil size={15} className="muted" />
              </button>
            );
          })}
        </div>
      </div>
      {editing && <DebtSheet debt={editing} data={data} onClose={() => setEditing(null)} />}
    </div>
  );
}

function DebtSheet({ debt, data, onClose }: { debt: Debt; data: AppData; onClose: () => void }) {
  const ask = useConfirm();
  const isNew = !data.debtList.some((d) => d.id === debt.id);
  const [d, setD] = useState<Debt>(() => ({ ...debt, balance: isNew ? 0 : debt.accountId ? owedNow(debt, data.accounts) : debt.balance }));
  const [paid, setPaid] = useState<number | null>(null);
  const cards = data.accounts.filter((a) => a.type === 'credit');
  const acct = d.accountId ? data.accounts.find((a) => a.id === d.accountId) : null;
  const save = async () => {
    const balance = acct?.balance ?? d.balance;
    // a new balance already has your earlier payments in it
    const fresh = isNew || balance !== debt.balance;
    const payments = [...(fresh ? [] : ownPayments(d)), ...(paid ? [{ id: uid('pay_'), date: today(), amount: paid }] : [])];
    // what only fits another kind of debt doesn't follow it over
    const only = d.kind === 'collections' ? { apr: 0 } : { settleFor: null };
    await store.put('debts', { ...d, ...only, name: d.name.trim(), balance, balanceDate: fresh ? today() : d.balanceDate, payments });
    onClose();
  };
  return (
    <Sheet
      title={isNew ? 'Add a Debt' : 'Edit Debt'}
      onClose={onClose}
      footer={
        <>
          {!isNew && (
            <button
              className="btn danger"
              onClick={async () => {
                if (await ask({ title: `Remove ${debt.name}?`, body: 'It comes out of your payoff plan.', confirm: 'Remove', danger: true })) {
                  await store.remove('debts', debt.id);
                  onClose();
                }
              }}
            >
              Remove
            </button>
          )}
          <button className="btn primary" disabled={!d.name.trim() || !((acct?.balance ?? d.balance) > 0)} onClick={save}>
            Save
          </button>
        </>
      }
    >
      <div className="col gap-l">
        <Segmented value={d.kind} options={(Object.keys(KIND) as Debt['kind'][]).map((k) => ({ value: k, label: KIND[k].label }))} onChange={(kind) => setD({ ...d, kind })} />
        <Field label="Name">
          <TextInput value={d.name} onChange={(name) => setD({ ...d, name })} placeholder={d.kind === 'collections' ? 'Who you owe' : 'Card or lender'} autoFocus={isNew} />
        </Field>
        {cards.length > 0 && (
          <Field label="Follow a Connected Card" hint="Its balance keeps itself up to date">
            <select className="input" value={d.accountId ?? ''} onChange={(e) => setD({ ...d, accountId: e.target.value || null })}>
              <option value="">No, I’ll enter it</option>
              {cards.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="form-grid two">
          {!acct && (
            <Field label="Balance" hint={isNew ? undefined : `As of ${fmtShort(debt.balanceDate)}`}>
              <NumberInput value={d.balance || null} allowEmpty onChange={(v) => setD({ ...d, balance: v ?? 0 })} prefix="$" />
            </Field>
          )}
          {d.kind === 'collections' ? (
            <Field label="Settle For (Optional)" hint="If they agreed to take less. Get it in writing before you pay">
              <NumberInput value={d.settleFor ?? null} allowEmpty onChange={(v) => setD({ ...d, settleFor: v && v > 0 ? v : null })} prefix="$" />
            </Field>
          ) : (
            <Field label="Interest Rate (APR)">
              <NumberInput value={d.apr || null} allowEmpty onChange={(v) => setD({ ...d, apr: Math.max(0, v ?? 0) })} suffix="%" />
            </Field>
          )}
          <Field label="Minimum Payment" hint="A month. Leave empty if there isn’t one">
            <NumberInput value={d.minPayment || null} allowEmpty onChange={(v) => setD({ ...d, minPayment: Math.max(0, v ?? 0) })} prefix="$" suffix="/mo" />
          </Field>
        </div>
        {d.minPayment > 0 && data.bills.some((b) => b.active) && (
          <Field label="Is That Minimum Already One of Your Bills?" hint="So it isn’t set aside twice">
            <select className="input" value={d.billId ?? ''} onChange={(e) => setD({ ...d, billId: e.target.value || null })}>
              <option value="">No</option>
              {data.bills
                .filter((b) => b.active && !b.toRoommate)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    Yes: {b.name} ({usd(b.amount)})
                  </option>
                ))}
            </select>
          </Field>
        )}
        {!isNew && !acct && (
          <Field
            label="Made a Payment?"
            hint={(d.payments ?? []).length ? `${usd((d.payments ?? []).reduce((t, x) => t + x.amount, 0))} paid since ${fmtShort(d.balanceDate)}` : 'Outside of your payday steps'}
          >
            <NumberInput value={paid} allowEmpty onChange={setPaid} prefix="$" />
          </Field>
        )}
      </div>
    </Sheet>
  );
}
