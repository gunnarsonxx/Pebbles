import { TriangleAlert } from 'lucide-react';
import type { AppData } from '../data/useData';
import { fmtDay } from '../core/dates';
import { usd } from '../core/money';

/** A check coming up that won't leave much, and what fixes it now. */
export function TightCard({ data }: { data: AppData }) {
  const t = data.tight;
  if (!t) return null;
  return (
    <div className="card mt coverage cov-warn">
      <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
        <TriangleAlert size={20} className="warn" style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <div className="strong">The {fmtDay(t.payday)} Check Will Be Tight</div>
          <div className="small ink2" style={{ marginTop: 2 }}>
            {t.names.length ? `It has ${t.names.join(' and ')}, and ` : ''}
            {t.left >= 0 ? `leaves ${usd(t.left, true)} for savings and you.` : `comes up ${usd(-t.left, true)} short.`}{' '}
            {t.checks > 0
              ? t.checks === 1
                ? `Holding back ${usd(t.perCheck, true)} from the check before it covers it.`
                : `Holding back ${usd(t.perCheck, true)} from ${t.checks} checks before it covers it.`
              : 'The checks before it don’t have room to help, so look at moving a bill or a goal date.'}
          </div>
        </div>
      </div>
    </div>
  );
}
