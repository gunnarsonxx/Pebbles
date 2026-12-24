import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { diffDays, fmtDay, fmtMonth, fmtMonthShort } from '../core/dates';
import type { ForecastPoint } from '../core/budget';
import { usd } from '../core/money';

export interface SplitPart {
  key: string;
  label: string;
  value: number;
  color: string;
  hint?: string;
}

/** One paycheck, split into parts (tall segmented bar + legend). */
export function SplitBar({ parts, total }: { parts: SplitPart[]; total: number }) {
  const [hover, setHover] = useState<string | null>(null);
  const visible = parts.filter((p) => p.value > 0.5);
  const sum = visible.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div>
      <div className="split-bar" role="img" aria-label={parts.map((p) => `${p.label} ${usd(p.value, true)}`).join(', ')}>
        {visible.map((p) => {
          const share = p.value / sum;
          return (
            <div
              key={p.key}
              className="seg"
              title={`${p.label}: ${usd(p.value)} (${Math.round(share * 100)}%)`}
              style={{ flexGrow: p.value, background: p.color, opacity: hover && hover !== p.key ? 0.55 : 1 }}
              onMouseEnter={() => setHover(p.key)}
              onMouseLeave={() => setHover(null)}
            >
              {share > 0.12 ? `${Math.round(share * 100)}%` : ''}
            </div>
          );
        })}
      </div>
      <div className="legend">
        {parts.map((p) => (
          <div key={p.key} className="legend-item" onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)}>
            <span className="swatch" style={{ background: p.color }} />
            <div className="grow">
              <div className="small ink2">{p.label}</div>
              <div className="strong num">{usd(p.value, total >= 1000)}</div>
              {p.hint && <div className="tiny muted">{p.hint}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Income vs spending columns by month. Tapping one picks it; the numbers show in the cards above. */
export function MonthBars({ data, onSelect, selected }: { data: { month: string; income: number; spending: number }[]; onSelect?: (m: string) => void; selected?: string }) {
  const max = Math.max(1, ...data.flatMap((d) => [d.income, d.spending]));
  const nice = niceMax(max);
  const Wd = 600;
  const Ht = 200;
  const padL = 44;
  const padB = 24;
  const plotH = Ht - padB - 8;
  const band = (Wd - padL) / Math.max(1, data.length);
  const bw = Math.min(22, band / 3.2);
  const ticks = [0, nice / 2, nice];
  const y = (v: number) => 8 + plotH - (v / nice) * plotH;
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${Wd} ${Ht}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="Income and spending by month">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={Wd} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" />
            <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--ink-3)" className="num">
              {compact(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = padL + band * i + band / 2;
          const sel = selected === d.month;
          return (
            <g
              key={d.month}
              style={{ cursor: onSelect ? 'pointer' : 'default' }}
              onClick={() => onSelect?.(d.month)}
              aria-label={`${fmtMonth(d.month)}: in ${usd(d.income, true)}, out ${usd(d.spending, true)}`}
            >
              <rect x={cx - band / 2} y={0} width={band} height={Ht - padB} fill={sel ? 'var(--card-2)' : 'transparent'} rx="8" />
              <path d={barPath(cx - bw - 1, y(d.income), bw, y(0))} fill="var(--income)" />
              <path d={barPath(cx + 1, y(d.spending), bw, y(0))} fill="var(--spend)" />
              <text x={cx} y={Ht - 6} textAnchor="middle" fontSize="11" fill={sel ? 'var(--ink)' : 'var(--ink-3)'} fontWeight={sel ? 700 : 500}>
                {fmtMonthShort(d.month)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="row small ink2" style={{ gap: 16, marginTop: 6 }}>
        <span className="row gap-s">
          <span className="swatch" style={{ background: 'var(--income)', marginTop: 0 }} /> Money in
        </span>
        <span className="row gap-s">
          <span className="swatch" style={{ background: 'var(--spend)', marginTop: 0 }} /> Money out
        </span>
      </div>
    </div>
  );
}

function barPath(x: number, top: number, w: number, base: number): string {
  const h = base - top;
  if (h <= 0.5) return '';
  const r = Math.min(4, h, w / 2);
  return `M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${base} Z`;
}

function niceMax(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function compact(v: number): string {
  if (v >= 10000) return `$${Math.round(v / 1000)}K`;
  if (v >= 1000) return `$${(v / 1000).toFixed(v % 1000 ? 1 : 0)}K`;
  return `$${Math.round(v)}`;
}

/** Horizontal bars for categories (single series, sorted). */
export function CategoryBars({ rows, onPick }: { rows: { id: string; label: string; value: number; color: string; icon?: React.ReactNode }[]; onPick?: (id: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div>
      {rows.map((r) => (
        <button
          key={r.id}
          className="hbar-row"
          onClick={() => onPick?.(r.id)}
          style={{ width: '100%', background: 'none', border: 0, padding: '7px 0', cursor: onPick ? 'pointer' : 'default', color: 'inherit', textAlign: 'left' }}
          title={`${r.label}: ${usd(r.value)}`}
        >
          <span className="row gap-s small ellipsis">
            {r.icon}
            <span className="ellipsis">{r.label}</span>
          </span>
          <span className="hbar-track">
            <span className="hbar" style={{ display: 'block', width: `${(r.value / max) * 100}%`, background: r.color }} />
          </span>
          <span className="amount small">{usd(r.value, true)}</span>
        </button>
      ))}
    </div>
  );
}

export interface SavingsMark {
  date: string;
  label: string;
}

/** Your savings, paycheck by paycheck. Drag, tap, or use the arrows to read the balance on any date. */
export function SavingsGraph({ points, marks }: { points: ForecastPoint[]; marks: SavingsMark[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(340);
  const last = points.length - 1;
  const [picked, setPicked] = useState<number | null>(null);
  const at = Math.min(picked ?? last, last);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(240, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (last < 1) return null;
  const H = 190;
  const L = 44;
  const R = 10;
  const T = 12;
  const B = 24;
  const top = niceMax(Math.max(1, ...points.map((p) => p.balance)));
  const low = Math.min(0, ...points.map((p) => p.balance));
  const x = (i: number) => L + (i / last) * (w - L - R);
  const y = (v: number) => T + (1 - (v - low) / (top - low)) * (H - T - B);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`).join(' ');
  const p = points[at];
  const from = points[0];
  const change = p.balance - from.balance;
  const pick = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    setPicked(Math.max(0, Math.min(last, Math.round(((e.clientX - r.left - L) / (w - L - R)) * last))));
  };
  const key = (e: KeyboardEvent) => {
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 6, PageDown: -6 }[e.key];
    if (d == null) return;
    e.preventDefault();
    setPicked(Math.max(0, Math.min(last, at + d)));
  };
  // what happened since the paycheck before this one
  const here = marks.filter((m) => m.date <= p.date && (at === 0 || m.date > points[at - 1].date));
  const markAt = [...new Set(marks.map((m) => points.findIndex((q) => q.date >= m.date)).filter((i) => i > 0))];
  // month names along the bottom, as many as fit
  const firsts = points.map((q, i) => ({ i, m: q.date.slice(0, 7) })).filter((q, k, a) => k > 0 && q.m !== a[k - 1].m);
  const every = Math.max(1, Math.ceil(firsts.length / Math.max(2, Math.floor((w - L) / 52))));
  const months = Math.round(diffDays(p.date, from.date) / 30.4);
  return (
    <div>
      <div className="row between" style={{ margin: '12px 0 4px' }}>
        <button className="icon-btn" aria-label="One paycheck earlier" disabled={at === 0} style={at === 0 ? { opacity: 0.3 } : undefined} onClick={() => setPicked(Math.max(0, at - 1))}>
          <ChevronLeft />
        </button>
        <div className="center" aria-live="polite">
          <div className="small muted">
            {at === 0 ? 'Now' : fmtDay(p.date)}
            {at === 0 ? '' : `, ${p.date.slice(0, 4)}`}
            {months > 0 ? ` · in ${months} month${months === 1 ? '' : 's'}` : ''}
          </div>
          <div className="big-number num">{usd(p.balance)}</div>
          <div className="tiny muted">{at === 0 ? 'What’s there today' : `${change >= 0 ? '+' : '−'}${usd(Math.abs(change))} from today`}</div>
        </div>
        <button className="icon-btn" aria-label="One paycheck later" disabled={at === last} style={at === last ? { opacity: 0.3 } : undefined} onClick={() => setPicked(Math.min(last, at + 1))}>
          <ChevronRight />
        </button>
      </div>
      <div className="tiny center ink2" style={{ minHeight: 18 }}>
        {here.map((m) => m.label).join(' · ')}
      </div>
      <div
        ref={box}
        className="scrub"
        role="slider"
        tabIndex={0}
        aria-label="Savings over time"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at}
        aria-valuetext={`${fmtDay(p.date)}: ${usd(p.balance)}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          pick(e);
        }}
        onPointerMove={(e) => (e.pointerType === 'mouse' || e.buttons > 0) && pick(e)}
        onKeyDown={key}
      >
        <svg width={w} height={H} style={{ display: 'block' }} aria-hidden>
          {[0, top / 2, top].map((t) => (
            <g key={t}>
              <line x1={L} x2={w - R} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" />
              <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--ink-3)">
                {compact(t)}
              </text>
            </g>
          ))}
          {firsts
            .filter((_, k) => k % every === 0)
            .map((f) => (
              <text key={f.m} x={x(f.i)} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--ink-3)">
                {fmtMonthShort(f.m)}
              </text>
            ))}
          <path d={`${line} L${x(last)},${y(low)} L${x(0)},${y(low)} Z`} fill="var(--jade)" opacity="0.1" />
          <path d={line} fill="none" stroke="var(--jade)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {markAt.map((i) => (
            <circle key={i} cx={x(i)} cy={y(points[i].balance)} r="4" fill="var(--card)" stroke="var(--jade)" strokeWidth="2" />
          ))}
          <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="var(--ink-3)" strokeWidth="1" />
          <circle cx={x(at)} cy={y(p.balance)} r="6" fill="var(--jade)" stroke="var(--card)" strokeWidth="2" />
        </svg>
      </div>
    </div>
  );
}
