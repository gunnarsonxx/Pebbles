import { useState } from 'react';
import { Link2, Pencil, Plus, Sprout } from 'lucide-react';
import type { AppData } from '../data/useData';
import { Field, NumberInput, Sheet, TextInput, useConfirm, useToast } from './components';
import { cancelConnect, connectBank, plaidCreds } from '../data/bank';
import { store } from '../data/store';
import { fmtShort, today } from '../core/dates';
import { uid, usd } from '../core/money';
import type { RetireAccount } from '../core/types';

const LOOKS_LIKE = /secure\s*savings|roth|\bira\b|vestwell|sumday|retire/i;

/** Your retirement accounts and what's in them: connected, or a balance you check now and then. */
export function RetireAccounts({ data }: { data: AppData }) {
  const toast = useToast();
  const [editing, setEditing] = useState<RetireAccount | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  // the paycheck deduction for it, if a stub showed one
  const ded = data.settings.deductions.find((d) => d.kind === 'post_tax' && d.mode === 'fixed' && LOOKS_LIKE.test(d.name));
  const colorado = data.settings.stateTax.state === 'CO';
  const add = () =>
    setEditing({ id: uid('r_'), name: data.retire.length ? '' : colorado ? 'Colorado SecureSavings Roth IRA' : '', balance: 0, asOf: today(), perCheck: ded?.amount ?? 0, createdAt: Date.now() });
  const connect = async () => {
    try {
      const names = await connectBank(setStatus, undefined, true);
      toast(names.length ? `${names.join(', ')} connected` : 'Nothing was connected');
    } catch (e) {
      toast((e as Error).message);
    }
    setStatus(null);
  };
  return (
    <div className="card">
      <div className="eyebrow">Your Retirement Accounts</div>
      {data.retire.length ? (
        <div className="list mt-s">
          {data.retire.map((r) => (
            <button key={r.account.id} className="list-item settings-link" onClick={() => setEditing(r.account)}>
              <span className="list-icon" style={{ background: 'color-mix(in srgb, var(--jade) 16%, var(--card))', color: 'var(--jade)' }}>
                <Sprout />
              </span>
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="strong" style={{ display: 'block' }}>
                  {r.account.name}
                </span>
                <span className="tiny muted">
                  {r.live ? 'Connected' : r.added > 0 ? `${usd(r.account.balance)} on ${fmtShort(r.account.asOf)}, plus ${usd(r.added)} from paychecks` : `Entered ${fmtShort(r.account.asOf)}`}
                </span>
              </span>
              <span className="amount">{usd(r.balance)}</span>
              <Pencil size={15} className="muted" />
            </button>
          ))}
        </div>
      ) : (
        <p className="small ink2" style={{ margin: '6px 0 0' }}>
          See what’s in your Roth IRA or 401(k) here, and count it in your retirement plan.
        </p>
      )}
      {status ? (
        <div className="row mt">
          <span className="sync-dot syncing" />
          <span className="small grow">{status}</span>
          <button className="btn small" onClick={cancelConnect}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="row wrap mt" style={{ gap: 8 }}>
          {plaidCreds() && (
            <button className="btn small" onClick={() => void connect()}>
              <Link2 /> Connect
            </button>
          )}
          <button className="btn small" onClick={add}>
            <Plus /> Enter a Balance
          </button>
        </div>
      )}
      {editing && <RetireSheet start={editing} isNew={!data.retire.some((r) => r.account.id === editing.id)} onClose={() => setEditing(null)} />}
    </div>
  );
}

function RetireSheet({ start, isNew, onClose }: { start: RetireAccount; isNew: boolean; onClose: () => void }) {
  const ask = useConfirm();
  const [r, setR] = useState(start);
  return (
    <Sheet
      title={isNew ? 'Add a Retirement Account' : r.name}
      onClose={onClose}
      footer={
        <>
          {!isNew && (
            <button
              className="btn danger"
              onClick={async () => {
                if (await ask({ title: `Remove ${start.name}?`, body: 'It’s only removed from Pebbles.', confirm: 'Remove', danger: true })) {
                  await store.remove('retire', start.id);
                  onClose();
                }
              }}
            >
              Remove
            </button>
          )}
          <button
            className="btn primary"
            disabled={!r.name.trim()}
            onClick={async () => {
              // a new balance starts the count of paychecks over
              await store.put('retire', { ...r, name: r.name.trim(), asOf: isNew || r.balance !== start.balance ? today() : r.asOf });
              onClose();
            }}
          >
            Save
          </button>
        </>
      }
    >
      <div className="col gap-l">
        <Field label="Name">
          <TextInput value={r.name} onChange={(name) => setR({ ...r, name })} placeholder="Roth IRA, 401(k)…" />
        </Field>
        <div className="form-grid two">
          {!r.accountId && (
            <Field label="Balance Now" hint={isNew ? 'From the provider’s site or app' : `Last entered ${fmtShort(start.asOf)}`}>
              <NumberInput value={r.balance || null} allowEmpty onChange={(v) => setR({ ...r, balance: Math.max(0, v ?? 0) })} prefix="$" />
            </Field>
          )}
          <Field label="From Each Paycheck" hint="Pebbles adds it every payday until you update the balance">
            <NumberInput value={r.perCheck || null} allowEmpty onChange={(v) => setR({ ...r, perCheck: Math.max(0, v ?? 0) })} prefix="$" />
          </Field>
        </div>
      </div>
    </Sheet>
  );
}
