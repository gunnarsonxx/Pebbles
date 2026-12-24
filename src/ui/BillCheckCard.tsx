import { ListChecks } from 'lucide-react';
import type { AppData } from '../data/useData';
import { addDays, fmtShort } from '../core/dates';
import { billDueDates } from '../core/budget';
import { billPaid, cashAmount, earlyWindow, paidByHand } from '../core/coverage';
import { dismissInsight, saveBill } from '../data/actions';
import { store } from '../data/store';
import { usd } from '../core/money';
import { FoldCard } from './components';

/** Around payday: the bills Pebbles counts as paid since the payday before, each one a tap to correct. */
export function BillCheckCard({ data }: { data: AppData }) {
  const pay = data.lastPayday;
  const id = `billcheck:${pay}`;
  const t = data.today;
  if (t > addDays(pay, 6) || store.get('dismissed', id)) return null;
  const rows = data.bills
    .filter((b) => b.active)
    .flatMap((b) =>
      billDueDates(b, addDays(pay, -14), addDays(t, earlyWindow(b) + 1)).map((due) => ({ b, due, amount: cashAmount(b, data.bills, due), paid: billPaid(b, due, data.txns, t, data.bills) })),
    )
    .filter((x) => x.due < t || x.paid)
    .sort((a, b) => a.due.localeCompare(b.due));
  if (!rows.length) return null;
  const flip = ({ b, due, paid }: (typeof rows)[number]) =>
    void saveBill(!paid ? { ...b, paidThrough: due, notPaidFor: null } : paidByHand(b, due) ? { ...b, paidThrough: addDays(due, -1), notPaidFor: due } : { ...b, notPaidFor: due });
  const not = rows.filter((x) => !x.paid).length;
  return (
    <div className="mt">
      <FoldCard
        icon={<ListChecks />}
        tone="var(--sapphire)"
        title="Payday Bill Check"
        summary={not ? `${rows.length - not} paid · ${not} not seen yet` : `${rows.length} bill${rows.length === 1 ? '' : 's'} counted as paid`}
        defaultOpen={not > 0}
      >
        <div className="list">
          {rows.map((x) => (
            <div key={x.b.id + x.due} className="row between" style={{ padding: '7px 0' }}>
              <span style={{ minWidth: 0 }}>
                <span className="ellipsis" style={{ display: 'block' }}>
                  {x.b.name}
                </span>
                <span className="tiny muted">
                  Due {fmtShort(x.due)} · {usd(x.amount)}
                </span>
              </span>
              <button className={`pill-toggle${x.paid ? ' on' : ''}`} aria-pressed={x.paid} onClick={() => flip(x)}>
                {x.paid ? 'Paid' : 'Not Paid'}
              </button>
            </div>
          ))}
        </div>
        <button className="btn small mt" onClick={() => void dismissInsight(id)}>
          Looks Right
        </button>
      </FoldCard>
    </div>
  );
}
