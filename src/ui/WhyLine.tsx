import { useState } from 'react';
import type { AppData } from '../data/useData';
import { changeLine, NAMES } from '../core/why';
import { addDays, fmtDay } from '../core/dates';
import type { Change } from '../core/types';
import { Sheet } from './components';

/** One line saying why a number moved, while it's news. Tap it for the earlier ones. */
export function WhyLine({ data, only, payday }: { data: AppData; only: Change['key'][]; payday?: string }) {
  const [open, setOpen] = useState(false);
  const mine = data.changes.filter((c) => only.includes(c.key));
  // (on a card about one check, only news about that check)
  // only while it still ends at the number on screen
  const now = { bills: data.plan.bills, savings: data.plan.savings, pay: data.plan.net };
  const news = mine.find((c) => c.date >= addDays(data.today, -6) && Math.abs(c.to - now[c.key]) < 1);
  if (!news || (payday && news.payday !== payday)) return null;
  return (
    <>
      <button className="why-line" onClick={() => setOpen(true)}>
        <span>
          {only.length > 1 ? `${NAMES[news.key]}: ` : ''}
          {changeLine(news)}
        </span>
      </button>
      {open && (
        <Sheet title="Why Did This Change?" onClose={() => setOpen(false)}>
          <div className="list">
            {mine.slice(0, 20).map((c) => (
              <div key={c.id} className="list-item">
                <div>
                  <div className="tiny muted">
                    {fmtDay(c.date)} · {NAMES[c.key]}
                  </div>
                  <div className="small">{changeLine(c)}</div>
                </div>
              </div>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}
