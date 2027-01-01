import { monthLines, type SpendTxn } from '../../core/spendview';
import { useMemo, useState } from 'react';
import { CalendarPlus, ChevronLeft, ChevronRight, Landmark, ReceiptText, Search } from 'lucide-react';
import type { AppData } from '../../data/useData';
import { CategoryBars, MonthBars } from '../charts';
import { CategoryIcon, Empty, Field, FoldCard, Sheet, ToggleRow, TextInput, useToast } from '../components';
import { summarizeMonth, monthsWithData } from '../../core/analytics';
import { addMonths, fmtDay, fmtMonth, monthKey, fmtShort } from '../../core/dates';
import { CATEGORIES, categoryOf, GROUP_LABEL, type CategoryGroup } from '../../core/categories';
import { exactUsd, usd } from '../../core/money';
import { topMerchants } from '../../core/insights';
import { recategorize, updateTransaction } from '../../data/actions';
import { GROUP_COLOR } from '../components';
import type { Bill, Transaction } from '../../core/types';
import { BillSheet, billFromTransaction } from './Bills';
import { DEPT_LABEL, WANT_DEPTS, receiptSpendByDept } from '../../core/groceries';

/** What the receipts say you bought: gas vs. drinks vs. nicotine, not just "Circle K". */
function ReceiptBreakdown({ data, month }: { data: AppData; month: string }) {
  const rows = receiptSpendByDept(data.receipts, month);
  if (!rows.length) return null;
  const total = rows.reduce((s, r) => s + r.total, 0);
  return (
    <div className="card mt">
      <div className="eyebrow">What You Bought</div>
      <div className="small muted" style={{ marginBottom: 8 }}>
        From {data.receipts.filter((r) => r.date.slice(0, 7) === month).length} receipts this month · {usd(total)}
      </div>
      <div className="list">
        {rows.map((r) => (
          <div key={r.dept} className="row between small" style={{ padding: '6px 0' }}>
            <span>
              {DEPT_LABEL[r.dept]}
              {WANT_DEPTS.includes(r.dept) && (
                <span className="badge warn" style={{ marginLeft: 6 }}>
                  want
                </span>
              )}
              <span className="tiny muted"> · {r.stores.slice(0, 3).join(', ')}</span>
            </span>
            <span className="num strong">{usd(r.total)}</span>
          </div>
        ))}
      </div>
      <p className="tiny muted mt">Upload your store receipts to see this for more of your spending.</p>
    </div>
  );
}

export function TransactionsView({ data, openImport }: { data: AppData; openImport: () => void }) {
  const txns = data.spend;
  const months = monthsWithData(txns);
  const thisMonth = monthKey(data.today);
  const latest = months[months.length - 1] ?? thisMonth;
  const oldest = months[0] ?? thisMonth;
  const [month, setMonth] = useState<string>(latest);
  const [listOpen, setListOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<string | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [lines, setLines] = useState<'in' | 'out' | null>(null);

  const sum = useMemo(() => summarizeMonth(txns, month), [txns, month]);
  const series = useMemo(
    () =>
      Array.from({ length: 6 }, (_, k) => addMonths(thisMonth, k - 5)).map((m) => {
        const s = summarizeMonth(txns, m);
        return { month: m, income: s.income, spending: s.spending };
      }),
    [txns, thisMonth],
  );

  const groups: CategoryGroup[] = ['bills', 'essentials', 'personal'];
  const catRows = Object.entries(sum.byCategory)
    .filter(([, v]) => v > 0.5)
    .sort((a, b) => b[1] - a[1])
    .map(([id, value]) => {
      const c = categoryOf(id);
      return { id, label: c.name, value, color: GROUP_COLOR[c.group], icon: <CategoryIcon id={id} size={22} /> };
    });

  const monthTxns = txns.filter((t) => monthKey(t.date) === month);
  const filtered = monthTxns.filter((t) => (!catFilter || t.category === catFilter) && (!query || (t.description + ' ' + t.merchant).toLowerCase().includes(query.toLowerCase())));
  const visible = showAll ? filtered : filtered.slice(0, 60);
  const byDay = [...visible.reduce((m, t) => m.set(t.date, [...(m.get(t.date) ?? []), t]), new Map<string, SpendTxn[]>())];
  const synced = Math.max(0, ...data.links.map((l) => l.lastSync ?? 0));
  const checked = synced ? ` · checked ${new Date(synced).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : '';
  const merchants = topMerchants(
    txns.filter((t) => t.category !== 'housing'),
    month,
    5,
  );

  if (!data.txns.length) {
    return (
      <div>
        <div className="card">
          <Empty icon={<Landmark className="big" />} title="No spending yet">
            Connect a bank, or bring in statements from your bank’s website, and Pebbles sorts every purchase into a category.
          </Empty>
          <div className="center">
            <button className="btn primary" onClick={openImport}>
              Open Connections
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, -1))} disabled={month <= oldest} style={month <= oldest ? { opacity: 0.3 } : undefined} aria-label="Previous month">
            <ChevronLeft />
          </button>
          <h2 style={{ minWidth: 150, textAlign: 'center' }}>{fmtMonth(month)}</h2>
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, 1))} disabled={month >= thisMonth} style={month >= thisMonth ? { opacity: 0.3 } : undefined} aria-label="Next month">
            <ChevronRight />
          </button>
        </div>
      </div>

      <div className="card">
        <div className="money-row">
          <Stat label="Money In" value={usd(sum.income, true)} onTap={() => setLines('in')} />
          <Stat label="Money Out" value={usd(sum.spending, true)} onTap={() => setLines('out')} />
          <Stat label={sum.net >= 0 ? 'Kept' : 'Overspent'} value={usd(Math.abs(sum.net), true)} tone={sum.net >= 0 ? 'good' : 'bad'} />
        </div>
        {sum.saved > 0 && <div className="tiny muted money-note">{exactUsd(sum.saved)} moved to savings</div>}
      </div>

      <div className="grid two mt">
        <div className="card">
          <div className="eyebrow" style={{ marginBottom: 8 }}>
            Last 6 Months
          </div>
          <MonthBars data={series} selected={month} onSelect={setMonth} />
        </div>
        <div className="card">
          <div className="card-head">
            <div className="eyebrow">Where It Went</div>
            {catFilter && (
              <button className="chip on" onClick={() => setCatFilter(null)}>
                {categoryOf(catFilter).name} ✕
              </button>
            )}
          </div>
          <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
            {groups.map((g) => (
              <span key={g} className="chip">
                <span className="swatch" style={{ background: GROUP_COLOR[g], marginTop: 0 }} />
                {GROUP_LABEL[g]} {usd(sum.byGroup[g], true)}
              </span>
            ))}
          </div>
          {catRows.length ? (
            <CategoryBars
              rows={catRows}
              onPick={(id) => {
                setCatFilter(id === catFilter ? null : id);
                if (id !== catFilter) setListOpen(true);
              }}
            />
          ) : (
            <p className="small muted">No spending this month.</p>
          )}
        </div>
      </div>

      <ReceiptBreakdown data={data} month={month} />

      {merchants.length > 0 && (
        <div className="card mt">
          <div className="eyebrow" style={{ marginBottom: 6 }}>
            Top Places This Month
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            {merchants.map((m) => (
              <span key={m.name} className="chip">
                {m.name} · {usd(m.total, true)} · {m.count}×
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="mt">
        <FoldCard
          icon={<ReceiptText />}
          title="Transactions"
          summary={`${filtered.length} in ${fmtMonth(month)}${catFilter ? ` · ${categoryOf(catFilter).name} only` : ''}${checked}`}
          open={listOpen}
          onToggle={setListOpen}
        >
          <div className="input-wrap">
            <Search size={16} className="prefix" />
            <input
              className="input has-prefix"
              style={{ minHeight: 42, paddingLeft: 36 }}
              placeholder="Search"
              aria-label="Search transactions"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {byDay.map(([day, list]) => (
            <div key={day}>
              <div className="row between tiny muted txn-day">
                <span className="strong">{fmtDay(day)}</span>
                <span className="num">{usd(list.filter((t) => !t.excluded).reduce((x, t) => x + t.amount, 0))}</span>
              </div>
              {list.map((t) => (
                <button
                  key={t.id}
                  className="list-item"
                  style={{ width: '100%', color: 'inherit', textAlign: 'left', padding: '8px 0' }}
                  onClick={() => setEditing(data.txns.find((x) => x.id === t.id) ?? t)}
                >
                  <CategoryIcon id={t.category} size={34} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="strong ellipsis">{t.merchant || t.description}</div>
                    <div className="tiny muted ellipsis">
                      {categoryOf(t.category).name}
                      {t.bankDate ? ` · ${fmtShort(t.bankDate)} at your bank` : ''}
                      {t.pending ? ' · pending' : ''}
                      {t.dupOf ? ' · paid via PayPal (counted there)' : t.excluded ? ' · not counted' : ''}
                    </div>
                  </div>
                  <div className={`amount ${t.amount > 0 ? 'in' : ''}`} style={t.excluded ? { opacity: 0.5 } : undefined}>
                    {t.amount > 0 ? '+' : ''}
                    {usd(t.amount)}
                  </div>
                </button>
              ))}
            </div>
          ))}
          {!filtered.length && <p className="small muted">No transactions match.</p>}
          {filtered.length > visible.length && (
            <button className="btn block mt" onClick={() => setShowAll(true)}>
              Show all {filtered.length}
            </button>
          )}
        </FoldCard>
      </div>

      {lines && (
        <LinesSheet
          kind={lines}
          txns={txns}
          month={month}
          total={lines === 'in' ? sum.income : sum.spending}
          onPick={(t) => setEditing(data.txns.find((x) => x.id === t.id) ?? t)}
          onClose={() => setLines(null)}
        />
      )}
      {editing && <TxnSheet txn={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** What a month's total is made of, line by line, and what was left out of it. */
function LinesSheet({ kind, txns, month, total, onPick, onClose }: { kind: 'in' | 'out'; txns: SpendTxn[]; month: string; total: number; onPick: (t: SpendTxn) => void; onClose: () => void }) {
  const [open, setOpen] = useState(false);
  const all = monthLines(txns, month);
  const skipped = all.skipped.filter((t) => (kind === 'in' ? t.amount > 0 : t.amount < 0));
  const row = (t: SpendTxn, off = false) => (
    <button key={t.id} className="list-item" style={{ width: '100%', color: 'inherit', textAlign: 'left', padding: '8px 0' }} onClick={() => onPick(t)}>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="strong ellipsis">{t.merchant || t.description}</div>
        <div className="tiny muted ellipsis">
          {fmtShort(t.date)} · {categoryOf(t.category).name}
          {t.bankDate ? ` · ${fmtShort(t.bankDate)} at your bank` : ''}
        </div>
      </div>
      <div className="amount" style={off ? { opacity: 0.5 } : undefined}>
        {exactUsd(kind === 'out' ? -t.amount : t.amount)}
      </div>
    </button>
  );
  return (
    <Sheet title={`Money ${kind === 'in' ? 'In' : 'Out'} · ${fmtMonth(month)}`} onClose={onClose}>
      <div className="row between strong" style={{ marginBottom: 6 }}>
        <span>Total</span>
        <span className="num">{exactUsd(total)}</span>
      </div>
      {all[kind].map((t) => row(t))}
      {!all[kind].length && <p className="small muted">Nothing this month.</p>}
      {skipped.length > 0 && (
        <div className="mt">
          <button className="link-btn small" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? 'Hide' : 'Show'} {skipped.length} Not Counted
          </button>
          {open && skipped.map((t) => row(t, true))}
        </div>
      )}
    </Sheet>
  );
}

function Stat({ label, value, tone, onTap }: { label: string; value: string; tone?: 'good' | 'bad'; onTap?: () => void }) {
  if (onTap)
    return (
      <button onClick={onTap} className="money-tap" aria-label={`${label} ${value}, show what’s in it`}>
        <div className="tiny muted strong">{label} ›</div>
        <div className="num">{value}</div>
      </button>
    );
  return (
    <div>
      <div className="tiny muted strong">{label}</div>
      <div className={`num ${tone ?? ''}`}>{value}</div>
    </div>
  );
}

function TxnSheet({ txn, onClose }: { txn: Transaction; onClose: () => void }) {
  const toast = useToast();
  const [category, setCategory] = useState(txn.category);
  const [remember, setRemember] = useState(true);
  const [excluded, setExcluded] = useState(txn.excluded);
  const [note, setNote] = useState(txn.note);
  const [asBill, setAsBill] = useState<Bill | null>(null);
  const groups: CategoryGroup[] = ['income', 'bills', 'essentials', 'personal', 'savings', 'transfer'];
  return (
    <Sheet
      title={txn.merchant || 'Transaction'}
      onClose={onClose}
      footer={
        <button
          className="btn primary"
          onClick={async () => {
            if (category !== txn.category) {
              const n = await recategorize({ ...txn, excluded, note }, category, remember);
              if (n > 1) toast(`Updated ${n} ${txn.merchant} transactions`);
            }
            const cur = { ...txn, category, excluded, note };
            await updateTransaction(cur);
            onClose();
          }}
        >
          Save
        </button>
      }
    >
      <div className="col gap-l">
        <div className="card tint" style={{ padding: 14 }}>
          <div className="row between">
            <div className="small muted">{fmtDay(txn.date)}</div>
            <div className={`big-number ${txn.amount > 0 ? 'good' : ''}`}>{usd(txn.amount)}</div>
          </div>
          <div className="small ink2" style={{ wordBreak: 'break-word' }}>
            {txn.description}
          </div>
          {txn.pending && (
            <div className="small warn" style={{ marginTop: 4 }}>
              Pending: your bank hasn’t finished posting this yet. Pebbles already counts it; the amount or date can still change when it posts.
            </div>
          )}
          {txn.amount < 0 && (
            <button className="btn small mt" onClick={() => setAsBill(billFromTransaction(txn))}>
              <CalendarPlus /> Make This a Bill
            </button>
          )}
        </div>
        <Field label="Category">
          <div className="col" style={{ gap: 12 }}>
            {groups.map((g) => (
              <div key={g}>
                <div className="tiny muted strong" style={{ marginBottom: 6 }}>
                  {GROUP_LABEL[g]}
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  {CATEGORIES.filter((c) => c.group === g).map((c) => (
                    <button key={c.id} className={`chip${category === c.id ? ' on' : ''}`} onClick={() => setCategory(c.id)}>
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Field>
        {category !== txn.category && <ToggleRow title={`Always use this for “${txn.merchant}”`} hint="Applies to past and future imports" on={remember} onChange={setRemember} />}
        <ToggleRow title="Don’t Count This" hint="For moving money between your own accounts" on={excluded} onChange={setExcluded} />
        <Field label="Note">
          <TextInput value={note} onChange={setNote} placeholder="Optional" />
        </Field>
      </div>
      {asBill && <BillSheet bill={asBill} onClose={() => setAsBill(null)} />}
    </Sheet>
  );
}
