export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Up to the next cent, so a split never comes up short. */
export const ceilCents = (n: number) => Math.ceil(n * 100 - 1e-6) / 100;

export function floorTo(n: number, step: number): number {
  if (!step || step <= 0) return round2(n);
  return round2(Math.floor(n / step + 1e-9) * step);
}

const fmt2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** Your money, to the cent: the total, groceries & gas, and the rest. */
export function yourMoney(essentials: number, personal: number): { total: number; basics: number; enjoy: number } {
  const total = round2(essentials + Math.max(0, personal));
  const basics = Math.min(total, round2(essentials));
  return { total, basics, enjoy: round2(total - basics) };
}

/** $1,234.56. `short` drops the cents only when there aren't any ($270, $113.55): never a rounded number. */
export function usd(n: number, short = false): string {
  const v = Object.is(n, -0) ? 0 : n;
  return short && Number.isInteger(round2(v)) ? fmt0.format(round2(v)) : fmt2.format(round2(v));
}

/** Far-off projections only (retirement), where cents would be made up. */
export const aboutUsd = (n: number) => fmt0.format(Math.round(n));

/** $270, or $113.55 when there are cents: short, but never a rounded number. */
export function exactUsd(n: number): string {
  return usd(n, true);
}

/** +$12.00 / −$12.00 with a real minus sign */
export function signedUsd(n: number, whole = false): string {
  if (Math.abs(n) < 0.005) return usd(0, whole);
  return (n > 0 ? '+' : '−') + usd(Math.abs(n), whole);
}

/** Pebbles are dollars: shown in full, cents included when there are any (1,234.56). */
export function pebbles(n: number): string {
  const v = Math.max(0, round2(n));
  return Number.isInteger(v) ? int.format(v) : new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
}

export function pct(n: number, digits = 0): string {
  return `${(n * 100).toFixed(digits)}%`;
}

export function num(n: number, digits = 2): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
}

/** Parse "$1,234.56", "(12.00)", "12.00-", "-12", "12.00 CR" */
export function parseAmount(raw: string): number | null {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1).trim();
  }
  const trail = s.match(/\s*(CR|DR|DB|-)$/i);
  if (trail) {
    const t = trail[1].toUpperCase();
    if (t !== 'CR') neg = !neg;
    s = s.slice(0, s.length - trail[0].length);
  }
  if (s.startsWith('-') || s.startsWith('−')) {
    neg = !neg;
    s = s.slice(1);
  }
  if (s.startsWith('+')) s = s.slice(1);
  s = s.replace(/[$,\s]/g, '');
  if (!/^\d*\.?\d+$/.test(s)) return null;
  const v = parseFloat(s);
  if (!isFinite(v)) return null;
  return neg ? -v : v;
}

export function uid(prefix = ''): string {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  return (
    prefix +
    Array.from(a, (b) => b.toString(36).padStart(2, '0'))
      .join('')
      .slice(0, 14)
  );
}

/** Small, fast, deterministic string hash (FNV-1a 32 bit) as base36. */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
