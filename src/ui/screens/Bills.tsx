import { keepTracking } from '../../core/billnames';
import { useMemo, useRef, useState } from 'react';
import { COMMUNITY } from '../../core/edition';
import { CalendarPlus, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Plus, ReceiptText, Search, Wallet } from 'lucide-react';
import type { AppData, LookAheadCheck, LookAheadPlan } from '../../data/useData';
import { CategoryIcon, Field, FoldCard, NumberInput, Segmented, Sheet, TextInput, ToggleRow, useToast } from '../components';
import {
  amountOn,
  billDueDates,
  billsDueBetween,
  cashDates,
  installmentsLeft,
  lateFeeDays,
  monthlyBillsTotal,
  monthlyEquivalent,
  onceAmount,
  roommateTransfer,
  setOnce,
  yourAmount,
  perCheckOf,
} from '../../core/budget';
import { detectRecurring, type RecurringCandidate } from '../../core/analytics';
import { payLaterPurchases } from '../../core/paypal';
import { CATEGORIES, categoryOf } from '../../core/categories';
import { addDays, addMonths, dayOfWeek, diffDays, dowName, fmtDay, fmtMonth, fmtShort, makeDate, daysInMonth, relativeDays, today as todayISO, today } from '../../core/dates';
import { usd } from '../../core/money';
import { billsCalendar } from '../../core/ics';
import { billPaid, cashAmount, comingOut, earlyWindow, paidByHand } from '../../core/coverage';
import { deleteBill, dismissInsight, newBill, saveBill, saveSettings } from '../../data/actions';
import { amountDue, looksVariable, ym } from '../../core/billPrompt';
import { openTextFile } from '../../platform/files';
import { store } from '../../data/store';
import type { Bill, BillFrequency, ISODate, Transaction } from '../../core/types';

/** Budget → Bills: a month calendar of what's due, your bills, and ones found in your statements. */
export function BillsView({ data }: { data: AppData }) {
  const toast = useToast();
  const [month, setMonth] = useState(data.today.slice(0, 7));
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const [editing, setEditing] = useState<Bill | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const dismissed = useMemo(() => new Set([...data.dismissed].filter((d) => d.startsWith('bill:')).map((d) => d.slice(5))), [data.dismissed]);
  // worked out from the latest transactions, so every account update is a fresh check
  const found = useMemo(() => detectRecurring(data.txns, data.bills, data.today, { thorough: true, dismissed }).slice(0, 15), [data.txns, data.bills, data.today, dismissed]);
  const done = (b: Bill) => !!b.installments && installmentsLeft(b, data.today).left === 0;
  const bills = [...data.bills].sort((a, b) => Number(b.active && !done(b)) - Number(a.active && !done(a)) || a.dueDay - b.dueDay);
  const tempLeft = data.bills.filter((b) => b.active && b.installments).reduce((t, b) => t + billDueDates(b, data.today, '9999-12-31').reduce((x, d) => x + cashAmount(b, data.bills, d), 0), 0);
  const monthly = monthlyBillsTotal(data.bills);
  // Pay in 4 purchases at PayPal that aren't a bill yet, with payments still to come
  const newPayLater = payLaterPurchases(data.txns, data.accounts).filter((pl) => {
    const already = data.bills.some((b) => b.installments && Math.abs(b.amount - pl.installment) <= 0.02 && Math.abs(diffDays(b.installments.first, pl.firstPayment)) <= 3);
    const last = addDays(pl.firstPayment, 42);
    return !already && last >= data.today && !data.dismissed.has(`paylater:${pl.purchaseId}`);
  });
  // what's due each day this month, plus paydays
  const [y, m] = month.split('-').map(Number);
  const first = makeDate(y, m, 1);
  const last = makeDate(y, m, daysInMonth(y, m));
  const due = new Map<ISODate, { bill: Bill; due: ISODate; amount: number }[]>();
  for (const b of data.bills.filter((x) => x.active))
    for (const x of cashDates(b, first, addDays(last, 1))) due.set(x.date, [...(due.get(x.date) ?? []), { bill: b, due: x.due, amount: cashAmount(b, data.bills, x.due) }]);
  // every payday in the month you're looking at, however far ahead
  const ahead = useMemo(() => data.lookAhead(month), [data, month]);
  const paydays = new Set<ISODate>(ahead.map((c) => c.period.payday));
  const lead = dayOfWeek(first);
  const cells: (ISODate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth(y, m) }, (_, i) => makeDate(y, m, i + 1))];
  const monthTotal = [...due.values()].flat().reduce((s, x) => s + x.amount, 0);
  const pickedList = picked ? (due.get(picked) ?? []) : [];

  const addFound = async (r: RecurringCandidate) => {
    await saveBill(
      newBill({
        name: r.name,
        amount: r.amount,
        dueDay: r.dueDay,
        frequency: r.frequency,
        dueMonth: r.frequency === 'yearly' ? Number(r.lastDate.slice(5, 7)) : null,
        anchorDate: r.frequency === 'weekly' || r.frequency === 'biweekly' ? r.lastDate : null,
        category: categoryOf(r.category).group === 'bills' ? r.category : r.category === 'p2p' ? 'housing' : 'subscriptions',
        matchPattern: r.pattern,
        toRoommate: r.category === 'p2p' ? true : undefined,
      }),
    );
    toast(`${r.name} added to bills`);
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      <div
        className="card"
        onTouchStart={(e) => (swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
        onTouchEnd={(e) => {
          const st = swipe.current;
          swipe.current = null;
          if (!st) return;
          const dx = e.changedTouches[0].clientX - st.x;
          const dy = e.changedTouches[0].clientY - st.y;
          // a sideways swipe changes the month (a scroll up or down doesn't)
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) setMonth(addMonths(month, dx < 0 ? 1 : -1));
        }}
      >
        <div className="row between" style={{ marginBottom: 10 }}>
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month">
            <ChevronLeft />
          </button>
          <div className="center">
            <div className="strong">{fmtMonth(month)}</div>
            <div className="tiny muted">{usd(monthTotal)} leaves your account</div>
          </div>
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month">
            <ChevronRight />
          </button>
        </div>
        <div className="cal" style={{ marginBottom: 6 }}>
          {[0, 1, 2, 3, 4, 5, 6].map((d) => (
            <div key={d} className="cal-dow">
              {dowName(d)}
            </div>
          ))}
        </div>
        <div className="cal">
          {cells.map((d, i) =>
            d ? (
              <button key={d} className={`day bill-day${d === data.today ? ' today' : ''}${picked === d ? ' edited' : ''}`} onClick={() => setPicked(picked === d ? null : d)} aria-label={fmtDay(d)}>
                <span className="d">{Number(d.slice(8))}</span>
                {due.has(d) && (
                  <span className="tiny strong num">
                    {usd(
                      due.get(d)!.reduce((s, x) => s + x.amount, 0),
                      true,
                    )}
                  </span>
                )}
                {paydays.has(d) && <span className="payday-tag">Pay</span>}
              </button>
            ) : (
              <div key={`e${i}`} />
            ),
          )}
        </div>
        {picked && (
          <div className="mt">
            <div className="small strong">{fmtDay(picked)}</div>
            {pickedList.length ? (
              pickedList.map((x) => (
                <div key={x.bill.id} style={{ padding: '4px 0' }}>
                  <div className="row between small">
                    <span>{x.bill.toRoommate ? `Send for ${x.bill.name}` : x.bill.name}</span>
                    <span className="num strong">{usd(x.amount)}</span>
                  </div>
                  <RentMath bill={x.bill} bills={data.bills} due={x.due} />
                </div>
              ))
            ) : (
              <div className="tiny muted">{paydays.has(picked) ? 'Payday. No bills due.' : 'No bills due.'}</div>
            )}
          </div>
        )}
        <button
          className="btn block mt"
          disabled={!data.bills.some((b) => b.active)}
          onClick={async () => {
            const ics = billsCalendar(data.bills, data.today, data.upcoming.period.payday);
            try {
              await openTextFile('pebbles-bills.ics', 'text/calendar', ics);
            } catch (e) {
              toast((e as Error).message);
            }
          }}
        >
          <CalendarPlus /> Add to Calendar
        </button>
      </div>

      <MonthAhead month={month} checks={ahead} />

      <SoonCard data={data} />

      {found.length > 0 && (
        <button className="tip-row" style={{ margin: 0 }} onClick={() => setReviewing(true)}>
          <Search size={16} /> {found.length} possible new bill{found.length === 1 ? '' : 's'} in your accounts. Tap to check.
        </button>
      )}
      <FoldCard
        icon={<ReceiptText />}
        title="Your Bills"
        tone="var(--sapphire)"
        summary={`${data.bills.filter((b) => b.active && !done(b)).length} bills · about ${usd(perCheckOf(monthly), true)} a paycheck${tempLeft > 0 ? ` · ${usd(tempLeft, true)} left on temporary ones` : ''}`}
        amount={`${usd(monthly, true)}/mo`}
        defaultOpen={!data.bills.length}
      >
        <button className="btn small" style={{ marginBottom: 8 }} onClick={() => setEditing(newBill())}>
          <Plus /> Add a Bill
        </button>
        {newPayLater.map((pl) => (
          <div key={pl.purchaseId} className="coverage-math" style={{ marginBottom: 10 }}>
            <div className="small">
              <span className="strong">Pay in 4 at PayPal: {pl.merchant}</span> · {usd(pl.total)}, paid {usd(pl.installment)} every 2 weeks from {fmtShort(pl.firstPayment)}.
            </div>
            <div className="row gap-s mt-s">
              <button
                className="btn small primary"
                onClick={() =>
                  void saveBill(
                    newBill({
                      name: `Pay in 4: ${pl.merchant}`.slice(0, 40),
                      amount: pl.installment,
                      frequency: 'biweekly',
                      category: 'loans',
                      autopay: true,
                      matchPattern: 'PAY IN 4',
                      installments: { first: pl.firstPayment, count: 4 },
                      anchorDate: pl.firstPayment,
                      dueDay: Number(pl.firstPayment.slice(8, 10)),
                    }),
                  )
                }
              >
                <Plus /> Add the Payments as a Bill
              </button>
              <button className="btn small ghost" onClick={() => void dismissInsight(`paylater:${pl.purchaseId}`)}>
                Not Now
              </button>
            </div>
          </div>
        ))}
        {bills.length ? (
          <div className="list">
            {bills.map((b) => {
              const t = todayISO();
              const upcoming = b.active && !done(b) ? comingOut(b, t, addDays(t, 400))[0] : undefined;
              const next = upcoming?.due;
              const soon = next && next <= addDays(t, earlyWindow(b)) ? next : undefined;
              const paid = soon ? billPaid(b, soon, data.txns, t, data.bills) : false;
              const byHand = !!soon && paidByHand(b, soon);
              return (
                <div key={b.id} className="list-item bill-row" style={!b.active || done(b) ? { opacity: 0.5 } : undefined}>
                  <CategoryIcon id={b.category} size={34} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <button className="bill-open" onClick={() => setEditing(b)}>
                      <span className="row between" style={{ gap: 12, alignItems: 'baseline' }}>
                        <span className="strong">{b.name}</span>
                        <span className="amount">{usd(b.amount)}</span>
                      </span>
                      <span className="tiny muted">
                        {freqLabel(b)}
                        {b.autopay && !b.toRoommate ? ' · autopay' : ''}
                        {b.yourSharePct != null && b.yourSharePct < 100 ? ` · your share ${b.yourSharePct}%` : ''}
                        {b.toRoommate ? ' · paid to roommate' : ''}
                      </span>
                      {next && onceAmount(b, next) != null && (
                        <span className="tiny warn">
                          {usd(amountOn(b, next))} on {fmtShort(next)} only
                        </span>
                      )}
                    </button>
                    {soon && (
                      <div className="row between" style={{ gap: 12 }}>
                        <span className={`tiny ${paid ? 'good' : 'muted'}`}>
                          {paid ? `✓ Paid for ${fmtShort(soon)}` : `Next due ${fmtShort(soon)}${upcoming && upcoming.date !== soon ? `, sending ${fmtShort(upcoming.date)}` : ''}`}
                        </span>
                        <button
                          className="link-btn tiny bill-paid"
                          onClick={() => void saveBill(!paid ? { ...b, paidThrough: soon, notPaidFor: null } : byHand ? { ...b, paidThrough: addDays(soon, -1) } : { ...b, notPaidFor: soon })}
                        >
                          {!paid ? 'Already Paid' : byHand ? 'Undo' : 'Not Paid'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="small muted">Add rent, utilities, phone, insurance, car payment and subscriptions. Pebbles sets aside money for each before payday.</p>
        )}
      </FoldCard>

      {reviewing && (
        <Sheet title="Possible New Bills" onClose={() => setReviewing(false)}>
          <p className="small ink2" style={{ marginTop: 0 }}>
            Pebbles checks every time your accounts update. Add the ones that are bills and hide the rest.
          </p>
          {found.length ? (
            <div className="list">
              {found.map((r) => (
                <div key={r.key} className="list-item">
                  <CategoryIcon id={r.category} size={34} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="strong">{r.name}</div>
                    <div className="tiny muted">
                      {usd(r.amount)} {r.count === 1 ? '· looks like a subscription' : `${r.frequency} · seen ${r.count}×`}
                    </div>
                  </div>
                  <button className="btn small ghost" onClick={() => void dismissInsight(`bill:${r.key}`)}>
                    Not a Bill
                  </button>
                  <button className="btn small" onClick={() => void addFound(r)}>
                    <Plus /> Add
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="small muted">All checked. Any transaction can also be made a bill from Budget → Spending.</p>
          )}
        </Sheet>
      )}

      {editing && <BillSheet bill={editing} onClose={() => setEditing(null)} steadyIf={data.steadyIf} />}
    </div>
  );
}

/** In the bill's edit screen: a dropdown for one bill that isn't the usual amount. */
function OneBillAmount({ b, setB }: { b: Bill; setB: (b: Bill) => void }) {
  const [open, setOpen] = useState(false);
  const next = useMemo(
    () => (b.active ? amountDue(b, store.list('transactions'), store.list('bills'), todayISO()) : null),
    [b.active, b.dueDay, b.dueMonth, b.frequency, b.anchorDate, b.installments],
  );
  if (!next) return null;
  // split off rent: last month's bill still matters, because rent on the 1st pays for the month before
  const offRent = !!b.fromRent && b.yourSharePct != null && b.yourSharePct < 100;
  const dues = [...(offRent ? billDueDates(b, addDays(next, -45), next).slice(-1) : []), next];
  const set = dues.filter((d) => onceAmount(b, d) != null);
  return (
    <div>
      <button
        type="button"
        className="row between"
        style={{ width: '100%', minHeight: 44, padding: 0, background: 'none', border: 0, color: 'inherit', textAlign: 'left' }}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <span>
          <span className="strong small">Different Amount for One Bill</span>
          <span className="tiny muted" style={{ display: 'block' }}>
            {set.length ? set.map((d) => `${usd(amountOn(b, d))} on ${fmtShort(d)}`).join(' · ') : 'If one comes in higher or lower than usual'}
          </span>
        </span>
        {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>
      {open && (
        <div className="form-grid two" style={{ marginTop: 10 }}>
          {dues.map((d) => (
            <Field key={d} label={`Just the ${fmtShort(d)} Bill`} hint={offRent ? `Their share comes off ${monthName(addMonths(d.slice(0, 7), 1))} rent` : undefined}>
              <NumberInput
                value={onceAmount(b, d)}
                onChange={(v) => setB(setOnce(b, d, v))}
                prefix="$"
                placeholder={b.amount ? b.amount.toFixed(2) : ''}
                allowEmpty
                ariaLabel={`${fmtShort(d)} amount`}
              />
            </Field>
          ))}
        </div>
      )}
    </div>
  );
}

export function freqLabel(b: Bill): string {
  if (b.installments) {
    const t = installmentsLeft(b, todayISO());
    const how = b.frequency === 'weekly' ? 'weekly' : b.frequency === 'biweekly' ? 'every 2 weeks' : 'monthly';
    if (!t.left) return `Paid off${t.last ? ` ${fmtShort(t.last)}` : ''} · ${t.count} payments`;
    return `Temporary · ${t.left} of ${t.count} left, ${how} · next ${fmtShort(t.next!)}, last ${fmtShort(t.last!)}`;
  }
  const th = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
  switch (b.frequency) {
    case 'monthly':
      return `Monthly on the ${th(b.dueDay)}`;
    case 'yearly':
      return `Yearly · ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][(b.dueMonth ?? 1) - 1]} ${b.dueDay} (${usd(monthlyEquivalent(b))}/mo)`;
    case 'semiannual':
      return `Every 6 months · ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][((b.dueMonth ?? 1) - 1) % 12]} ${b.dueDay} (${usd(monthlyEquivalent(b))}/mo)`;
    case 'quarterly':
      return `Every 3 months on the ${th(b.dueDay)}`;
    case 'weekly':
      return 'Weekly';
    case 'biweekly':
      return 'Every 2 weeks';
  }
}

/** A bill made from one transaction in your history. */
export function billFromTransaction(t: Transaction): Bill {
  const name = t.merchant || t.description;
  return newBill({
    name: name.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 40),
    amount: Math.abs(t.amount),
    dueDay: Number(t.date.slice(8, 10)),
    category: categoryOf(t.category).group === 'bills' ? t.category : t.category === 'p2p' ? 'housing' : 'subscriptions',
    matchPattern: name.replace(/,/g, '').toUpperCase().split(' ').slice(0, 2).join(' '),
    toRoommate: t.category === 'p2p' ? true : undefined,
  });
}

/** A temporary bill's plan, with the dates the rest of Pebbles reads kept in step with it. */
function withPlan(b: Bill, plan: { first: ISODate; count: number }): Bill {
  return { ...b, installments: plan, anchorDate: plan.first, dueDay: Number(plan.first.slice(8, 10)), dueMonth: null };
}

export function BillSheet({ bill, onClose, steadyIf }: { bill: Bill; onClose: () => void; steadyIf?: AppData['steadyIf'] }) {
  const [b, setB] = useState(bill);
  const isNew = !store.get('bills', bill.id);
  const billCats = CATEGORIES.filter((c) => c.group === 'bills' || ['transport', 'health', 'pets', 'household'].includes(c.id));
  const split = b.yourSharePct != null && b.yourSharePct < 100;
  // call it anything: what its payments look like on statements stays the same
  const renamed = !isNew && !!b.name.trim() && keepTracking(bill, b, []) !== b;
  return (
    <Sheet
      title={isNew ? 'New Bill' : 'Edit Bill'}
      onClose={onClose}
      footer={
        <>
          {!isNew && (
            <button
              className="btn danger"
              onClick={async () => {
                await deleteBill(b.id);
                onClose();
              }}
            >
              Delete
            </button>
          )}
          <button
            className="btn primary"
            disabled={!b.name.trim() || !(b.amount > 0)}
            onClick={async () => {
              // a new utility bill: ask for its amount each month from next month on (you just entered this one)
              const auto = b.amountReminder === undefined && looksVariable(b) ? { amountReminder: { day: 9, time: '10:00', doneMonth: ym(new Date()) } } : {};
              const named = { ...b, ...auto, name: b.name.trim() };
              await saveBill(isNew ? named : keepTracking(bill, named, store.list('transactions')));
              // sending rent on a different day changes what the Bills account needs: work the top-up out fresh
              if ((b.sendDaysLate ?? 0) !== (bill.sendDaysLate ?? 0) || (b.sendMoves?.length ?? 0) !== (bill.sendMoves?.length ?? 0))
                await saveSettings((x) => ({ ...x, budget: { ...x.budget, billsTopUp: null } }));
              onClose();
            }}
          >
            Save
          </button>
        </>
      }
    >
      <div className="col gap-l">
        <Field label="Name" hint={renamed ? `Payments are still found as “${bill.name}”` : undefined}>
          <TextInput value={b.name} onChange={(v) => setB({ ...b, name: v })} placeholder={COMMUNITY ? 'Rent, electric, phone…' : 'Rent, Colorado Springs Utilities, phone…'} autoFocus={!bill.name} />
        </Field>
        <Segmented
          value={b.installments ? 'temp' : 'ongoing'}
          options={[
            { value: 'ongoing', label: 'Ongoing' },
            { value: 'temp', label: 'Temporary' },
          ]}
          onChange={(v) =>
            setB(
              v === 'temp'
                ? withPlan(
                    { ...b, frequency: 'biweekly', autopay: true, category: isNew && b.category === 'utilities' ? 'loans' : b.category },
                    { first: bill.installments?.first ?? todayISO(), count: bill.installments?.count ?? 4 },
                  )
                : { ...b, installments: null, frequency: b.frequency === 'biweekly' || b.frequency === 'weekly' ? 'monthly' : b.frequency },
            )
          }
        />
        {b.installments ? (
          <>
            <p className="tiny muted" style={{ margin: '-6px 0 0' }}>
              Pay in 4 (Afterpay, Klarna, Affirm, PayPal) or any payment plan: a set number of payments, then it’s done. Already made some? Put the first payment’s real date and Pebbles skips the ones
              that are past.
            </p>
            <div className="form-grid two">
              <Field label="Each Payment">
                <NumberInput value={b.amount} onChange={(v) => setB({ ...b, amount: v ?? 0 })} prefix="$" />
              </Field>
              <Field label="Number of Payments">
                <NumberInput value={b.installments.count} onChange={(v) => setB(withPlan(b, { ...b.installments!, count: Math.min(120, Math.max(1, Math.round(v ?? 4))) }))} />
              </Field>
              <Field label="First Payment">
                <input className="input" type="date" value={b.installments.first} onChange={(e) => e.target.value && setB(withPlan(b, { ...b.installments!, first: e.target.value }))} />
              </Field>
              <Field label="How Often">
                <select className="input" value={b.frequency} onChange={(e) => setB(withPlan({ ...b, frequency: e.target.value as BillFrequency }, b.installments!))}>
                  <option value="biweekly">Every 2 Weeks</option>
                  <option value="weekly">Every Week</option>
                  <option value="monthly">Every Month</option>
                </select>
              </Field>
            </div>
            {(() => {
              const t = installmentsLeft(b, todayISO());
              const sum = (from: string) => billDueDates(b, from, '9999-12-31').reduce((x, d) => x + amountOn(b, d), 0);
              return (
                <div className="small ink2">
                  {usd(sum('0000-01-01'))} in all.{' '}
                  {t.left
                    ? `${t.left} payment${t.left === 1 ? '' : 's'} left (${usd(sum(todayISO()))}), the last on ${fmtShort(t.last!)}. After that it drops off your bills.`
                    : 'All paid: it no longer counts.'}
                </div>
              );
            })()}
          </>
        ) : (
          <div className="form-grid two">
            <Field label="Usual Amount" hint={split ? 'The full bill' : undefined}>
              <NumberInput value={b.amount} onChange={(v) => setB({ ...b, amount: v ?? 0 })} prefix="$" />
            </Field>
            <Field label="How Often">
              <select className="input" value={b.frequency} onChange={(e) => setB({ ...b, frequency: e.target.value as BillFrequency })}>
                <option value="monthly">Every Month</option>
                <option value="quarterly">Every 3 Months</option>
                <option value="semiannual">Every 6 Months</option>
                <option value="yearly">Every Year</option>
                <option value="biweekly">Every 2 Weeks</option>
                <option value="weekly">Every Week</option>
              </select>
            </Field>
            {(b.frequency === 'monthly' || b.frequency === 'quarterly' || b.frequency === 'semiannual' || b.frequency === 'yearly') && (
              <Field label="Due Day of the Month">
                <NumberInput value={b.dueDay} onChange={(v) => setB({ ...b, dueDay: Math.min(31, Math.max(1, Math.round(v ?? 1))) })} />
              </Field>
            )}
            {(b.frequency === 'yearly' || b.frequency === 'quarterly' || b.frequency === 'semiannual') && (
              <Field label={b.frequency === 'yearly' ? 'Month' : 'A Month It’s Due'} hint={b.frequency === 'semiannual' ? 'Like car insurance: pick either month it renews' : undefined}>
                <select className="input" value={b.dueMonth ?? 1} onChange={(e) => setB({ ...b, dueMonth: Number(e.target.value) })}>
                  {['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((mm, i) => (
                    <option key={mm} value={i + 1}>
                      {mm}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {(b.frequency === 'weekly' || b.frequency === 'biweekly') && (
              <Field label="A Recent Due Date">
                <input className="input" type="date" value={b.anchorDate ?? ''} onChange={(e) => setB({ ...b, anchorDate: e.target.value || null })} />
              </Field>
            )}
          </div>
        )}
        {b.amount > 0 && <OneBillAmount b={b} setB={setB} />}
        <Field label="Category">
          <div className="row wrap" style={{ gap: 6 }}>
            {billCats.map((c) => (
              <button key={c.id} className={`chip${b.category === c.id ? ' on' : ''}`} onClick={() => setB({ ...b, category: c.id })}>
                {c.name}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Shows Up on Statements As (Optional)" hint="Helps Pebbles recognize the payment">
          <TextInput value={b.matchPattern} onChange={(v) => setB({ ...b, matchPattern: v })} placeholder="e.g. CSU, T-MOBILE, VENMO" />
        </Field>

        <div className="card tint" style={{ padding: 14 }}>
          <div className="strong small" style={{ marginBottom: 8 }}>
            Roommate
          </div>
          <Segmented
            value={b.toRoommate ? 'to' : split ? 'split' : 'mine'}
            options={[
              { value: 'mine', label: 'All Mine' },
              { value: 'split', label: 'Split It' },
              { value: 'to', label: 'Rent to Them' },
            ]}
            onChange={(v) =>
              setB({
                ...b,
                toRoommate: v === 'to' ? true : undefined,
                // leaving "Rent to Them" puts back the category the bill had before
                category: v === 'to' ? (b.category === 'utilities' ? 'housing' : b.category) : b.toRoommate && b.category === 'housing' && bill.category !== 'housing' ? bill.category : b.category,
                yourSharePct: v === 'split' ? (split ? b.yourSharePct : 50) : null,
                fromRent: v === 'split' ? (b.fromRent ?? true) : undefined,
              })
            }
          />
          <p className="tiny muted" style={{ margin: '8px 0 0' }}>
            {b.toRoommate
              ? 'This bill is the rent you send your roommate (by Venmo, say). Split bills you take out of rent are subtracted from it on the Bills page.'
              : split
                ? 'You pay the whole bill and your roommate covers their share, taken off the next month’s rent (July’s bill comes off August 1st).'
                : 'You pay all of it.'}
          </p>
          {b.toRoommate && !/rent/i.test(b.name) && b.category !== 'housing' && (
            <p className="tiny warn" style={{ margin: '6px 0 0' }}>
              Only use Rent to Them for the rent itself. To take half of this bill off rent, pick Split It.
            </p>
          )}
          {b.toRoommate ? (
            <SendDay b={b} setB={setB} steadyIf={steadyIf} />
          ) : (
            !b.installments && (
              <div className="mt">
                <Field label="Can Wait" hint="Days it can go out late with no fee. Only used to skip a top-up, and only if you say so.">
                  <NumberInput value={b.flexDays ?? 0} onChange={(v) => setB({ ...b, flexDays: Math.min(30, Math.max(0, Math.round(v ?? 0))) || null })} suffix="days" />
                </Field>
              </div>
            )
          )}
          {(b.sendMoves ?? []).filter((m) => addDays(m.due, m.days) >= today()).length > 0 && (
            <div className="coverage-math mt">
              <div className="small strong">Waiting for Payday</div>
              {b
                .sendMoves!.filter((m) => addDays(m.due, m.days) >= today())
                .map((m) => (
                  <div key={m.due} className="row between small">
                    <span className="num">
                      {fmtDay(m.due)} → {fmtDay(addDays(m.due, m.days))}
                      {m.due.slice(0, 4) !== today().slice(0, 4) ? ` ’${m.due.slice(2, 4)}` : ''}
                    </span>
                    <button className="link-btn tiny" onClick={() => setB({ ...b, sendMoves: b.sendMoves!.filter((x) => x.due !== m.due) })}>
                      Undo
                    </button>
                  </div>
                ))}
            </div>
          )}
          {split && (
            <div className="col gap-l mt">
              <Field label="Your Share" hint={`You pay ${usd(yourAmount(b))} of ${usd(b.amount)}`}>
                <NumberInput value={b.yourSharePct ?? 50} onChange={(v) => setB({ ...b, yourSharePct: Math.min(99, Math.max(1, Math.round(v ?? 50))) })} suffix="%" />
              </Field>
              <ToggleRow title="Take Their Share Out of Rent" hint="You pay the whole bill and send them that much less for rent" on={!!b.fromRent} onChange={(v) => setB({ ...b, fromRent: v })} />
              {b.fromRent && !store.list('bills').some((x) => x.active && x.toRoommate) && (
                <p className="tiny warn" style={{ margin: 0 }}>
                  Set your rent bill to “Rent to Them” too, so their share comes off what you send on the 1st.
                </p>
              )}
            </div>
          )}
        </div>

        <ToggleRow
          title="Ask Me for the Amount Each Month"
          hint="For bills that change, like utilities. Pebbles pops up on the day you pick; Not Posted asks again in 24 hours."
          on={!!b.amountReminder}
          onChange={(v) => setB({ ...b, amountReminder: v ? { day: 9, time: '10:00', ...(bill.amountReminder ?? {}) } : null })}
        />
        {b.amountReminder && (
          <div className="form-grid two">
            <Field label="Day of the Month">
              <NumberInput value={b.amountReminder.day} onChange={(v) => setB({ ...b, amountReminder: { ...b.amountReminder!, day: Math.min(31, Math.max(1, Math.round(v ?? 9))) } })} />
            </Field>
            <Field label="Time">
              <input className="input" type="time" value={b.amountReminder.time} onChange={(e) => setB({ ...b, amountReminder: { ...b.amountReminder!, time: e.target.value || '10:00' } })} />
            </Field>
          </div>
        )}
        <ToggleRow title="Autopay" hint="No reminder needed" on={b.autopay} onChange={(v) => setB({ ...b, autopay: v })} />
        <ToggleRow title="Active" on={b.active} onChange={(v) => setB({ ...b, active: v })} />
        <p className="small muted center">
          {usd(monthlyEquivalent(b))} a month for you · about {usd(perCheckOf(monthlyEquivalent(b)))} per paycheck
        </p>
      </div>
    </Sheet>
  );
}

/** Rent to a roommate: the day you really send it, and what each choice does to the top-up. */
function SendDay({ b, setB, steadyIf }: { b: Bill; setB: (b: Bill) => void; steadyIf?: AppData['steadyIf'] }) {
  const fee = lateFeeDays(b);
  const now = b.sendDaysLate ?? 0;
  const options = useMemo(() => {
    const others = store.list('bills').filter((x) => x.id !== b.id);
    return Array.from({ length: Math.max(1, Math.min(fee, 15)) }, (_, k) => {
      const st = steadyIf?.([...others, { ...b, sendDaysLate: k, sendMoves: undefined }]) ?? null;
      return { k, topUp: st ? (st.catchUp ? `${usd(st.catchUp.perCheck, true)} × ${st.catchUp.checks} check${st.catchUp.checks === 1 ? '' : 's'}` : 'none') : null };
    });
  }, [b.id, b.amount, b.dueDay, b.frequency, b.active, fee, steadyIf]);
  const some = !!b.sendMoves?.some((m) => addDays(m.due, m.days) >= today());
  const cur = some ? undefined : options.find((o) => o.k === now);
  return (
    <div className="form-grid two mt">
      <Field label="When You Send It" hint={cur?.topUp ? `Top-up this way: ${cur.topUp}` : undefined}>
        <select className="input" value={some ? 'some' : now} onChange={(e) => setB({ ...b, sendDaysLate: Number(e.target.value) || undefined, sendMoves: undefined })}>
          {some && <option value="some">{now ? `${now} day${now === 1 ? '' : 's'} later` : 'The day it’s due'}, except below</option>}
          {options.map((o) => (
            <option key={o.k} value={o.k}>
              {o.k === 0 ? 'The day it’s due' : `${o.k} day${o.k === 1 ? '' : 's'} later`}
              {o.topUp ? ` · ${o.topUp === 'none' ? 'no top-up' : `+${o.topUp.replace(/ checks?$/, '')}`}` : ''}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Late Fees Start" hint="Pebbles never plans past this">
        <NumberInput
          value={fee}
          onChange={(v) => {
            const f = Math.min(30, Math.max(1, Math.round(v ?? 7)));
            setB({ ...b, lateFeeDays: f, sendDaysLate: Math.min(now, f - 1) || undefined });
          }}
          suffix="days after"
        />
      </Field>
    </div>
  );
}

/** What's due in the next two weeks (it used to sit on Home). */
function SoonCard({ data }: { data: AppData }) {
  const soon = billsDueBetween(data.bills, data.today, addDays(data.today, 15)).map((x) => ({ ...x, amount: cashAmount(x.bill, data.bills, x.due) }));
  if (!data.bills.length) return null;
  return (
    <div className="card">
      <div className="eyebrow" style={{ marginBottom: 6 }}>
        Bills in the Next 2 Weeks
      </div>
      {soon.length ? (
        <div className="list">
          {soon.map((b) => (
            <div key={b.bill.id + b.date} className="list-item">
              <CategoryIcon id={b.bill.category} size={34} />
              <div className="grow">
                <div className="strong">{b.bill.toRoommate ? `Send for ${b.bill.name}` : b.bill.name}</div>
                <RentMath bill={b.bill} bills={data.bills} due={b.due} />
                <div className="tiny muted">
                  {fmtDay(b.date)} · {relativeDays(b.date, data.today)}
                  {b.bill.autopay && !b.bill.toRoommate ? ' · autopay' : ''}
                </div>
              </div>
              <div className="amount">{usd(b.amount)}</div>
            </div>
          ))}
        </div>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          Nothing due in the next two weeks.
        </p>
      )}
    </div>
  );
}

/** Look ahead: each paycheck in the month, with the Bills account played forward and the plan at three pay levels. */
function MonthAhead({ month, checks }: { month: string; checks: LookAheadCheck[] }) {
  if (!checks.length) return null;
  const total = checks.reduce((t, c) => t + c.projected.net, 0);
  return (
    <FoldCard
      icon={<Wallet />}
      tone="var(--jade)"
      title={`Paychecks in ${fmtMonth(month)}`}
      summary={`${checks.length} paycheck${checks.length === 1 ? '' : 's'}: ${checks.map((c) => fmtShort(c.period.payday)).join(', ')}`}
      amount={usd(total, true)}
    >
      <div className="col" style={{ gap: 12 }}>
        {checks.map((c) => (
          <CheckAhead key={c.period.payday} c={c} />
        ))}
      </div>
    </FoldCard>
  );
}

/** One paycheck of the month: where it goes, with the Bills account and the pay-level comparison a tap away. */
function CheckAhead({ c }: { c: LookAheadCheck }) {
  const [more, setMore] = useState<'account' | 'compare' | null>(null);
  const [openBills, setOpenBills] = useState<string | null>(null);
  const l = c.ledger;
  const rows: { k: string; f: (x: LookAheadPlan) => number; tone?: boolean }[] = [
    { k: 'Take-home', f: (x) => x.net },
    { k: 'Bills', f: (x) => x.bills },
    { k: 'Groceries, gas & basics', f: (x) => x.essentials },
    ...(c.projected.debt > 0 ? [{ k: 'Debt', f: (x: LookAheadPlan) => x.debt }] : []),
    { k: 'Savings', f: (x) => x.savings },
    { k: 'Guilt-free', f: (x) => x.personal, tone: true },
  ];
  return (
    <div className="check-ahead">
      <div className="row between">
        <div>
          <div className="strong">{fmtDay(c.period.payday)}</div>
          <div className="tiny muted">{c.received ? 'Came in' : `Work ${fmtShort(c.period.start)} – ${fmtShort(c.period.end)}`}</div>
        </div>
        <div className="big-number num">{usd(c.projected.net, true)}</div>
      </div>
      <div className="check-ahead-parts">
        {rows.slice(1).map((r) => (
          <div key={r.k} className="row between small">
            <span className="ink2">{r.k}</span>
            <span className={`num strong${r.tone ? (r.f(c.projected) < 0 ? ' bad' : ' good') : ''}`}>{usd(r.f(c.projected), true)}</span>
          </div>
        ))}
      </div>
      <div className="row wrap" style={{ gap: 14 }}>
        {l && (
          <button className="link-btn small" onClick={() => setMore(more === 'account' ? null : 'account')} aria-expanded={more === 'account'}>
            {more === 'account' ? 'Hide' : 'Show'} the Bills Account
          </button>
        )}
        <button className="link-btn small" onClick={() => setMore(more === 'compare' ? null : 'compare')} aria-expanded={more === 'compare'}>
          {more === 'compare' ? 'Hide' : 'Compare'} Pay Levels
        </button>
      </div>
      {l && more === 'account' && (
        <div className="coverage-math mt-s">
          {l.movedNow ? <div className="tiny muted">Counts the {usd(l.movedNow, true)} the Bills card says to move in now for bills before this payday.</div> : null}
          <div className="row between small">
            <span>In the account before payday</span>
            <span className={`num ${l.before < 0 ? 'bad' : ''}`}>{usd(l.before)}</span>
          </div>
          <div className="row between small">
            <span>+ From this check</span>
            <span className="num">+{usd(l.deposit)}</span>
          </div>
          <button className="row between small link-row" onClick={() => setOpenBills(openBills === c.period.payday ? null : c.period.payday)} aria-expanded={openBills === c.period.payday}>
            <span>
              − Bills until {fmtShort(l.nextPayday)} ({l.bills.length}) <span className="tiny muted">{openBills === c.period.payday ? '▴' : '▾'}</span>
            </span>
            <span className="num">−{usd(l.paid)}</span>
          </button>
          {openBills === c.period.payday &&
            l.bills.map((b) => (
              <div key={b.name + b.date} className="row between tiny muted" style={{ paddingLeft: 12 }}>
                <span>
                  {b.name} · {fmtShort(b.date)}
                </span>
                <span className="num">−{usd(b.amount)}</span>
              </div>
            ))}
          <div className="divider" style={{ margin: '6px 0' }} />
          <div className="row between small">
            <span className="strong">Left before the next payday</span>
            <span className={`num strong ${l.after < 0 ? 'bad' : 'good'}`}>{usd(l.after)}</span>
          </div>
          {l.lowest < 0 && <div className="tiny bad">Dips to {usd(l.lowest)} during this stretch: a bill would bounce.</div>}
        </div>
      )}
      {more === 'compare' && (
        <>
          {c.received && (
            <div className="tiny muted mt-s">
              {c.actualFrom === 'bank'
                ? 'Came in: what your bank shows reached your Bills account and savings after this payday.'
                : c.actualFrom === 'you'
                  ? 'Came in: as you entered it (Home → Last Paycheck’s Plan → Edit).'
                  : 'Came in: the take-home that arrived; Pebbles has no record yet of where it went, so the rest is the plan. Fix it from Home → Last Paycheck’s Plan → Edit.'}
            </div>
          )}
          <div className="ahead-table mt-s">
            <div className="ahead-row head">
              <span />
              <span>Average</span>
              <span>80 h base</span>
              <span>{c.received ? 'Came in' : 'Projected'}</span>
            </div>
            {rows.map((r) => (
              <div key={r.k} className="ahead-row">
                <span>{r.k}</span>
                {[c.average, c.base, c.projected].map((x, i) => {
                  const v = r.f(x);
                  return (
                    <span key={i} className={`num${r.tone ? (v < 0 ? ' bad' : ' good') : ''}`}>
                      {usd(v, true)}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="tiny muted" style={{ margin: '8px 0 0' }}>
            Average is your usual take-home; 80 h base is two weeks at your base rate with no extras{c.received ? '' : '; Projected follows your Shifts'}.
          </p>
        </>
      )}
    </div>
  );
}

const monthName = (ym: string) => fmtMonth(ym).split(' ')[0];

/** Under rent you send a roommate: the full rent, minus their share of the bills you pay in full. */
function RentMath({ bill, bills, due }: { bill: Bill; bills: Bill[]; due?: ISODate }) {
  if (!bill.toRoommate) return null;
  const rm = roommateTransfer(bills, due);
  if (!rm || !rm.credits.length) return null;
  return (
    <div className="tiny muted">
      {usd(amountOn(bill, due))} rent {rm.credits.map((c) => `− ${usd(c.amount)} their part of ${rm.month ? `${monthName(rm.month)} ` : ''}${c.name}`).join(' ')}
    </div>
  );
}
