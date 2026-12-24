import { useState } from 'react';
import { Undo2, Upload } from 'lucide-react';
import type { AppData } from '../data/useData';
import { ImportSheet } from './sheets/ImportSheet';
import { undoImport } from '../data/actions';
import { fmtShort } from '../core/dates';

/** Bring in bank statements by file (Settings → Connections, and first-time setup), and undo one. */
export function ImportCard({ data, plain }: { data: AppData; plain?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={plain ? undefined : 'card'}>
      {!plain && <h2 style={{ margin: '0 0 6px' }}>Import Statements</h2>}
      <p className="small ink2" style={{ marginTop: 0 }}>
        For a bank you don’t want to connect: download a statement from its website (CSV, QFX/OFX or PDF) and Pebbles sorts it all into categories.
      </p>
      <button className="btn" onClick={() => setOpen(true)}>
        <Upload /> Import Statements
      </button>
      {data.imports.length > 0 && (
        <div className="mt">
          <div className="eyebrow" style={{ marginBottom: 6 }}>
            Imported Files
          </div>
          <div className="list">
            {data.imports.slice(0, 12).map((i) => (
              <div key={i.id} className="list-item">
                <div className="grow">
                  <div className="strong ellipsis">{i.fileName}</div>
                  <div className="tiny muted">
                    {data.accounts.find((a) => a.id === i.accountId)?.name ?? 'Account'} · {i.count} transactions
                    {i.from ? ` · ${fmtShort(i.from)} – ${fmtShort(i.to ?? i.from)}` : ''}
                  </div>
                </div>
                <button className="btn ghost small" onClick={() => void undoImport(i.id)}>
                  <Undo2 /> Undo
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {open && <ImportSheet data={data} onClose={() => setOpen(false)} />}
    </div>
  );
}
