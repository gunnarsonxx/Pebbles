import { House } from 'lucide-react';
import type { AppData } from '../data/useData';
import { usd } from '../core/money';
import { monthlyBillsTotal } from '../core/budget';
import { FoldCard } from './components';

/** Both paychecks and who puts in what. Only there when Shared Household is on. */
export function HouseholdCard({ data }: { data: AppData }) {
  const h = data.home;
  if (!h) return null;
  const every = { weekly: 'a week', biweekly: 'every 2 weeks', monthly: 'a month' }[data.settings.household.shared!.frequency];
  const all = monthlyBillsTotal(data.bills);
  const rows: [string, number, number][] = [
    ['Take-home', h.myMonthly, h.theirMonthly],
    ['Bills', all - h.theirBillsMonthly, h.theirBillsMonthly],
  ];
  return (
    <div className="mt">
      <FoldCard
        icon={<House />}
        tone="var(--amethyst)"
        title="Your Household"
        summary={`${h.name} puts in ${usd(h.theirBillsPerCheck, true)} ${every} for bills${h.theirSavingsPerCheck ? ` and ${usd(h.theirSavingsPerCheck, true)} for goals` : ''}`}
      >
        <table className="table">
          <thead>
            <tr>
              <th>A month</th>
              <th className="r">You</th>
              <th className="r">{h.name}</th>
              <th className="r">Together</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, a, b]) => (
              <tr key={k}>
                <td>{k}</td>
                <td className="r num">{usd(a, true)}</td>
                <td className="r num">{usd(b, true)}</td>
                <td className="r num strong">{usd(a + b, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="tiny muted" style={{ margin: '8px 0 0' }}>
          {h.name} covers {h.sharePct}% of the bills. Change it in Settings → Budget.
        </p>
      </FoldCard>
    </div>
  );
}
