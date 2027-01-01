import { useState } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import type { AppData } from '../data/useData';
import { saveBill, saveSettings } from '../data/actions';
import { canWait } from '../core/budget';
import { addDays, fmtShort, ordinal, parts } from '../core/dates';
import type { WayOut } from '../core/flex';
import { usd } from '../core/money';
import { Sheet, useToast } from './components';

const year = (d: string, today: string) => (parts(d).y === parts(today).y ? '' : ` ’${d.slice(2, 4)}`);

/** One line on the Bills card when there's a top-up or a shortfall: bills that could wait instead. */
export function WaysOut({ data }: { data: AppData }) {
  const [open, setOpen] = useState(false);
  const b = data.coverage.bills;
  const shortNow = b?.shortNow ?? 0;
  const found = shortNow > 0 || b?.steady?.catchUp ? data.waysOut() : [];
  // with money missing before payday, a way that helps with that comes first
  const covers = shortNow > 0 && found.some((w) => w.after.short < shortNow - 0.5);
  const ways = covers ? found.filter((w) => w.after.short < shortNow - 0.5) : found;
  if (!b || !ways.length) return null;
  const all = ways.some((w) => (covers ? w.after.short < 0.5 : w.clears));
  const title = covers ? (all ? 'Cover It by Moving a Bill' : 'Cover Part by Moving a Bill') : all ? 'Skip the Top-Up' : 'Shrink the Top-Up';
  return (
    <>
      <button className="btn small mt-s" onClick={() => setOpen(true)}>
        {title} <ChevronRight size={14} />
      </button>
      {open && <WaysSheet data={data} ways={ways} title={title} onClose={() => setOpen(false)} />}
    </>
  );
}

function WaysSheet({ data, ways, title, onClose }: { data: AppData; ways: WayOut[]; title: string; onClose: () => void }) {
  const toast = useToast();
  const st = data.coverage.bills?.steady ?? null;
  const short = data.coverage.bills?.shortNow ?? 0;
  const use = async (w: WayOut) => {
    const before = data.bills.find((x) => x.id === w.bill.id);
    const topUp = data.settings.budget.billsTopUp ?? null;
    await saveBill(w.bill);
    await saveSettings((x) => ({ ...x, budget: { ...x.budget, billsTopUp: null } }));
    onClose();
    toast(w.kind === 'wait' ? `${w.name} will wait for payday` : `${w.name} moved to the ${ordinal(w.day!.to)}`, {
      label: 'Undo',
      run: () => {
        if (before) void saveBill(before);
        void saveSettings((x) => ({ ...x, budget: { ...x.budget, billsTopUp: topUp } }));
      },
    });
  };
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="col gap-l">
        {ways.map((w) => (
          <div key={w.kind + w.bill.id} className="card tint" style={{ padding: 14 }}>
            <div className="strong">{w.kind === 'wait' ? `Send ${w.name} on Payday When It’s Tight` : `Move ${w.name} to the ${ordinal(w.day!.to)}`}</div>
            <div className="tiny muted">
              {w.kind === 'wait'
                ? `Only ${w.waits.length === 1 ? 'this month' : `these ${w.waits.length} months`}. Every other month goes out on time, and it’s always before late fees.`
                : `Every month, instead of the ${ordinal(w.day!.from)}. Ask them to change your due date first.`}
            </div>
            {w.waits.length > 0 && (
              <div className="coverage-math mt-s">
                {w.waits.slice(0, 4).map((x) => (
                  <div key={x.due} className="row between small">
                    <span className="row gap-s num">
                      {fmtShort(x.due)}
                      {year(x.due, data.today)} <ArrowRight size={13} /> {fmtShort(x.to)}
                    </span>
                    <span className="muted tiny">fees start {fmtShort(addDays(x.due, canWait(w.bill) + 1))}</span>
                  </div>
                ))}
                {w.waits.length > 4 && <div className="tiny muted">and {w.waits.length - 4} more after that</div>}
              </div>
            )}
            <div className="coverage-math mt-s">
              {short > 0 && w.after.short < short - 0.5 && (
                <div className="row between small">
                  <span>Short before payday</span>
                  <span className="num">
                    {usd(short)} → <strong className={w.after.short < 0.5 ? 'good' : ''}>{usd(w.after.short)}</strong>
                  </span>
                </div>
              )}
              {st && (
                <>
                  <div className="row between small">
                    <span>Top-up</span>
                    <span className="num">
                      {st.catchUp ? `${usd(st.catchUp.perCheck)} × ${st.catchUp.checks}` : 'None'} →{' '}
                      <strong className={w.after.topUp ? '' : 'good'}>{w.after.topUp ? `${usd(w.after.topUp.perCheck)} × ${w.after.topUp.checks}` : 'None'}</strong>
                    </span>
                  </div>
                  <div className="row between small">
                    <span>To bills each check</span>
                    <span className="num">
                      {usd(st.perCheck)} → <strong>{usd(w.after.perCheck)}</strong>
                    </span>
                  </div>
                </>
              )}
            </div>
            <button className="btn primary small mt" onClick={() => void use(w)}>
              {w.kind === 'wait' ? 'Use This' : 'They Moved It'}
            </button>
          </div>
        ))}
      </div>
    </Sheet>
  );
}
