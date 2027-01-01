import { useState } from 'react';
import { Field, NumberInput, Sheet } from '../components';
import { allRates, rateOn, shiftSplit } from '../../core/pay';
import { addDays, fmtDay, fmtShort } from '../../core/dates';
import { usd } from '../../core/money';
import { saveRaises, undoRaises } from '../../data/actions';
import type { AppData } from '../../data/useData';

/** A raise from a date on: shifts before it keep the old rate. */
export function RaiseSheet({ data, onClose }: { data: AppData; onClose: () => void }) {
  const rates = allRates(data.settings.pay, data.rates);
  const [from, setFrom] = useState(data.today);
  const [edits, setEdits] = useState<Record<string, { was?: number; now?: number }>>({});
  // what each rate is on each side of the date, until you change it
  const rows = rates.map((r) => {
    const was = edits[r.id]?.was ?? rateOn(r, addDays(from, -1));
    return { id: r.id, name: r.name, was, now: edits[r.id]?.now ?? rateOn(r, from) };
  });
  const changes = rows.filter((r) => r.was > 0 && r.now > 0 && Math.abs(r.was - r.now) > 0.001);
  const set = (id: string, v: { was?: number; now?: number }) => setEdits({ ...edits, [id]: { ...edits[id], ...v } });
  const past = [...new Set(rates.flatMap((r) => (r.rateBefore ?? []).map((x) => x.before)))].sort().reverse();
  return (
    <Sheet
      title="Got a Raise"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!from || !changes.length}
            onClick={async () => {
              await saveRaises(from, changes);
              onClose();
            }}
          >
            Save
          </button>
        </>
      }
    >
      <div className="col gap-l">
        <Field label="Starts On" hint={`From midnight${shiftSplit(data.settings.pay).overnight ? ', so a shift that crosses it gets both rates' : ''}. Earlier shifts keep the old rate.`}>
          <input className="input" type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </Field>
        {rows.map((r) => (
          <div key={r.id}>
            {rows.length > 1 && (
              <div className="strong small" style={{ marginBottom: 6 }}>
                {r.name}
              </div>
            )}
            <div className="form-grid two">
              <Field label="Old Rate">
                <NumberInput value={r.was} onChange={(v) => set(r.id, { was: v ?? 0 })} prefix="$" suffix="/hr" ariaLabel={`${r.name} old rate`} />
              </Field>
              <Field label="New Rate">
                <NumberInput value={r.now} onChange={(v) => set(r.id, { now: v ?? 0 })} prefix="$" suffix="/hr" ariaLabel={`${r.name} new rate`} />
              </Field>
            </div>
          </div>
        ))}
        {past.length > 0 && (
          <div>
            <div className="eyebrow">Past Raises</div>
            <div className="list">
              {past.map((d) => (
                <div key={d} className="list-item">
                  <div className="grow">
                    <div className="strong">{fmtDay(d)}</div>
                    {rates
                      .filter((r) => r.rateBefore?.some((x) => x.before === d))
                      .map((r) => (
                        <div key={r.id} className="tiny muted">
                          {r.name}: {usd(rateOn(r, addDays(d, -1)))} → {usd(rateOn(r, d))}
                        </div>
                      ))}
                  </div>
                  <button className="link-btn small" onClick={() => void undoRaises(d)} aria-label={`Remove the ${fmtShort(d)} raise`}>
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
