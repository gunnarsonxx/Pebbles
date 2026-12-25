import { useState } from 'react';
import type { AppData } from '../../data/useData';
import type { GoTo } from '../App';
import { Segmented } from '../components';
import { PlanScreen } from './Plan';
import { BillsView } from './Bills';
import { TransactionsView } from './Spending';
import { InsightList } from '../InsightList';
import { GuidelinesCard } from '../AutopilotCards';
import { AccountsView } from './Accounts';

type View = 'plan' | 'bills' | 'spending' | 'accounts' | 'notes';

/** Where the money goes: the paycheck plan and bills, what you spent, and your bank accounts. */
export function BudgetScreen({ data, go, view, setView }: { data: AppData; go: GoTo; view?: string; setView: (v: View) => void }) {
  const v: View = view === 'spending' || view === 'accounts' || view === 'bills' || view === 'notes' ? view : 'plan';
  return (
    <div>
      <div className="subnav">
        <Segmented
          value={v}
          options={[
            { value: 'plan', label: 'Plan' },
            { value: 'bills', label: 'Bills' },
            { value: 'spending', label: 'Spending' },
            { value: 'accounts', label: 'Accounts' },
            { value: 'notes', label: 'Notes' },
          ]}
          onChange={setView}
        />
      </div>
      {v === 'plan' && <PlanScreen data={data} go={go} />}
      {v === 'bills' && <BillsView data={data} />}
      {v === 'spending' && <TransactionsView data={data} openImport={() => go('settings', 'connections')} />}
      {v === 'notes' && <NotesView data={data} />}
      {v === 'accounts' && <AccountsView data={data} openSettings={() => go('settings', 'connections')} />}
    </div>
  );
}

/** Field notes: ways to save and habits to keep or quit, plus how you compare to what experts suggest. */
function NotesView({ data }: { data: AppData }) {
  const [more, setMore] = useState(false);
  const at = (w: 'ahead' | 'week' | 'month') => data.insights.filter((n) => (n.when ?? 'month') === w);
  const groups = (
    [
      ['Coming Up', at('ahead')],
      ['Last Week', at('week')],
      ['The Bigger Picture', at('month')],
    ] as [string, AppData['insights']][]
  ).filter(([, l]) => l.length);
  return (
    <div>
      <div className="section-title">
        <h2>Field Notes</h2>
        <span className="small muted">From your own spending, bills and pay</span>
      </div>
      {groups.length ? (
        <div className="col" style={{ gap: 14 }}>
          {groups.map(([title, items]) => (
            <div key={title} className="card">
              <div className="eyebrow">{title}</div>
              <InsightList items={title === 'The Bigger Picture' && !more ? items.slice(0, 3) : items} labels={title === 'The Bigger Picture'} />
              {title === 'The Bigger Picture' && items.length > 3 && (
                <button className="link-btn small mt-s" onClick={() => setMore(!more)}>
                  {more ? 'Show Less' : `Show ${items.length - 3} More`}
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="card">
          <InsightList items={[]} />
        </div>
      )}
      <GuidelinesCard data={data} />
    </div>
  );
}
