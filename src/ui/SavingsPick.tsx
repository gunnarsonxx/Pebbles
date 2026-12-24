import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Field, NumberInput, TextInput, useToast } from './components';
import { store } from '../data/store';
import { today } from '../core/dates';
import { uid } from '../core/money';
import { COMMUNITY } from '../core/edition';
import type { Account } from '../core/types';
import type { AppData } from '../data/useData';

const label = (a: Account) => `${a.institution && !a.name.includes(a.institution) ? `${a.institution} ` : ''}${a.name}${a.mask ? ` ••${a.mask}` : ''}`;

/** Only one account holds your goals: mark this one and unmark the rest. */
async function holdGoalsIn(id: string | null) {
  const all = store.list('accounts');
  const changed = all.filter((a) => (a.id === id) !== !!a.holdsGoals).map((a) => ({ ...a, holdsGoals: a.id === id }));
  if (changed.length) await store.putMany('accounts', changed);
}

/**
 * The savings account your goals live in, at any bank (Marcus, Ally, SoFi, a credit union…), and its interest rate.
 * Pick a connected or imported account, or add one by hand with its balance.
 */
export function SavingsPick({ data }: { data: AppData }) {
  const toast = useToast();
  const current = data.goalsAccount;
  const choices = data.accounts.filter((a) => a.type !== 'credit' && a.type !== 'retirement');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [bank, setBank] = useState('');
  const [balance, setBalance] = useState<number | null>(null);
  const [apy, setApy] = useState<number | null>(null);

  const add = async () => {
    const acct: Account = {
      id: uid('a_'),
      name: name.trim(),
      type: 'savings',
      institution: bank.trim() || undefined,
      balance,
      balanceDate: balance != null ? today() : null,
      apy,
      holdsGoals: true,
    };
    await store.put('accounts', acct);
    await holdGoalsIn(acct.id);
    setAdding(false);
    toast(`Your goals now live in ${acct.name}`);
  };

  return (
    <div className="col" style={{ gap: 10 }}>
      <label className="row between small" style={{ gap: 8 }}>
        <span className="ink2">Savings Account</span>
        <select
          className="input coverage-pick"
          aria-label="Savings Account"
          value={adding ? 'new' : (current?.id ?? '')}
          onChange={(e) => {
            if (e.target.value === 'new') return setAdding(true);
            setAdding(false);
            void holdGoalsIn(e.target.value || null);
          }}
        >
          <option value="">None yet</option>
          {choices.map((a) => (
            <option key={a.id} value={a.id}>
              {label(a)}
            </option>
          ))}
          <option value="new">Add One by Hand…</option>
        </select>
      </label>
      {current && !adding && (
        <label className="row between small" style={{ gap: 8 }}>
          <span className="ink2">Its Interest Rate (APY)</span>
          <span style={{ width: 140 }}>
            <NumberInput value={current.apy ?? null} allowEmpty suffix="%" ariaLabel="Savings APY" onChange={(v) => void store.put('accounts', { ...current, apy: v })} />
          </span>
        </label>
      )}
      {current && !adding && current.source !== 'plaid' && (
        <label className="row between small" style={{ gap: 8 }}>
          <span className="ink2">Balance Now</span>
          <span style={{ width: 140 }}>
            <NumberInput
              value={current.balance ?? null}
              allowEmpty
              prefix="$"
              ariaLabel="Savings balance"
              onChange={(v) => void store.put('accounts', { ...current, balance: v, balanceDate: today() })}
            />
          </span>
        </label>
      )}
      {adding && (
        <div className="card tint col" style={{ padding: 12, gap: 10 }}>
          <div className="form-grid two">
            <Field label="Account Name">
              <TextInput value={name} onChange={setName} placeholder="Online Savings" autoFocus />
            </Field>
            <Field label="Bank (Optional)">
              <TextInput value={bank} onChange={setBank} placeholder={COMMUNITY ? 'Ally, SoFi, a credit union…' : 'Marcus, Ally, SoFi…'} />
            </Field>
            <Field label="Balance Now">
              <NumberInput value={balance} onChange={setBalance} allowEmpty prefix="$" />
            </Field>
            <Field label="Interest Rate (APY)">
              <NumberInput value={apy} onChange={setApy} allowEmpty suffix="%" />
            </Field>
          </div>
          <p className="tiny muted" style={{ margin: 0 }}>
            Not connected to the bank, so update the balance now and then (or connect it under Budget → Accounts and pick it here instead).
          </p>
          <div className="row gap-s">
            <button className="btn small" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button className="btn primary small" disabled={!name.trim()} onClick={() => void add()}>
              <Plus /> Add and Use It
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
