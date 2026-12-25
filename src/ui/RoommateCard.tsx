import { useState } from 'react';
import { ChevronDown, Users } from 'lucide-react';
import type { AppData } from '../data/useData';
import { addDays, fmtDay, fmtMonth, fmtShort } from '../core/dates';
import { lateFeeDays, roommateTransfer } from '../core/budget';
import { billPaid, comingOut } from '../core/coverage';
import { saveBill } from '../data/actions';
import { usd } from '../core/money';

/** What to send your roommate next, and when. Tap for the math; Sent marks it paid. */
export function RoommateCard({ data }: { data: AppData }) {
  const [open, setOpen] = useState(false);
  const rent = data.bills.find((b) => b.active && b.toRoommate && !b.installments);
  if (!rent) return null;
  const next = comingOut(rent, data.today, addDays(data.today, 100)).find((x) => !billPaid(rent, x.due, data.txns, data.today, data.bills));
  if (!next) return null;
  const rm = roommateTransfer(data.bills, next.due);
  if (!rm) return null;
  const fee = addDays(next.due, lateFeeDays(rent));
  const soon = next.date <= addDays(data.today, 14);
  return (
    <div className={`card mt${next.overdue ? ' coverage cov-warn' : ''}`}>
      <div className="row" style={{ gap: 12 }}>
        <span className="list-icon" style={{ background: 'var(--moss-soft)', color: 'var(--moss-strong)' }}>
          <Users />
        </span>
        <button
          className="grow"
          style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer' }}
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          <span className="strong" style={{ display: 'block' }}>
            Send Your Roommate <span className="num">{usd(rm.send)}</span>
          </span>
          <span className={`tiny ${next.overdue ? 'warn' : 'muted'}`} style={{ display: 'block' }}>
            {next.overdue ? `Not sent yet · late fees start ${fmtShort(fee)}` : `${fmtDay(next.date)}${next.date !== next.due ? ` · due ${fmtShort(next.due)}` : ''}`}{' '}
            <ChevronDown size={12} style={{ verticalAlign: 'middle', transform: open ? 'rotate(180deg)' : undefined }} />
          </span>
        </button>
        {soon && (
          <button className="btn small" onClick={() => void saveBill({ ...rent, paidThrough: next.due, notPaidFor: null })}>
            Sent
          </button>
        )}
      </div>
      {open && (
        <div className="coverage-math mt-s">
          <div className="row between small">
            <span>Rent</span>
            <span className="num">{usd(rm.rent)}</span>
          </div>
          {rm.credits.map((c) => (
            <div key={c.name} className="row between small">
              <span>
                Their part of {rm.month ? `${fmtMonth(rm.month).split(' ')[0]} ` : ''}
                {c.name}
              </span>
              <span className="num">−{usd(c.amount)}</span>
            </div>
          ))}
          <div className="divider" style={{ margin: '6px 0' }} />
          <div className="row between small strong">
            <span>To send</span>
            <span className="num">{usd(rm.send)}</span>
          </div>
          {next.date !== next.due && <div className="tiny muted">Late fees start {fmtShort(fee)}.</div>}
        </div>
      )}
    </div>
  );
}
