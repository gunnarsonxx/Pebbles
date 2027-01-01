// A check a few paydays out that won't have much left: found early, while a little from each check before it fixes it.
import { ceilCents, floorTo } from './money';
import type { ISODate } from './types';

export interface CheckRow {
  payday: ISODate;
  net: number;
  bills: number;
  essentials: number;
  debt: number;
  names: string[]; // the biggest bills it has to cover
}
export interface TightCheck {
  payday: ISODate;
  left: number; // after bills, groceries, gas and debt
  need: number; // what brings it back to a comfortable amount
  perCheck: number;
  checks: number; // how many checks before it can chip in
  names: string[];
}

/** `rows[0]` is the next check; looks at the ones after it. `floorPct` is what you always want to keep for yourself. */
export function tightCheck(rows: CheckRow[], floorPct: number): TightCheck | null {
  const left = (r: CheckRow) => r.net - r.bills - r.essentials - r.debt;
  const floor = (r: CheckRow) => (r.net * floorPct) / 100;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const need = ceilCents(floor(r) - left(r));
    if (need < 10) continue;
    // only checks with room to spare are asked, and never for more than they have
    const room = rows.slice(0, i).map((x) => Math.max(0, left(x) - floor(x)));
    const able = room.filter((x) => x >= 5);
    if (!able.length) return { payday: r.payday, left: left(r), need, perCheck: 0, checks: 0, names: r.names };
    let checks = able.length;
    const sorted = [...able].sort((a, b) => b - a);
    while (checks > 1 && sorted[checks - 1] < need / checks) checks--;
    return { payday: r.payday, left: left(r), need, perCheck: Math.min(ceilCents(need / checks), floorTo(sorted[checks - 1], 0.01)), checks, names: r.names };
  }
  return null;
}
