// What a bill is called and what its payments look like are two different things: you can call it anything.
import type { Bill, Transaction } from './types';

const SUFFIX = /^(INC|LLC|LTD|CORP|CO)\.?$/;

/** What this bill's payments show up as: what you typed for statements (several, with commas), or its name. */
export function statementNames(b: Pick<Bill, 'name' | 'matchPattern'>): string[] {
  const typed = (b.matchPattern ?? '').trim().toUpperCase();
  const parts = typed.includes(',') ? typed.split(',').map((x) => x.trim()) : [];
  return [typed || (b.name ?? '').trim().toUpperCase(), ...parts].filter((x) => x.length >= 3 && !SUFFIX.test(x));
}

/** Is this bill's name (or what it shows up as) in a statement line? */
export function showsUpIn(b: Pick<Bill, 'name' | 'matchPattern'>, description: string): boolean {
  const d = description.toUpperCase();
  return statementNames(b).some((x) => d.includes(x));
}

/**
 * Renaming a bill keeps its tracking: if it was found by its old name, that name becomes what it shows up as on
 * statements. When no payment has used the old name yet, both names are looked for.
 */
export function keepTracking(before: Bill, after: Bill, txns: Transaction[]): Bill {
  const was = before.name.trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
  const now = after.name.trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
  if (!was || !now || was.toUpperCase() === now.toUpperCase() || after.matchPattern?.trim() || before.matchPattern?.trim()) return after;
  const seen = txns.some((t) => t.amount < 0 && t.description.toUpperCase().includes(was.toUpperCase()));
  return { ...after, matchPattern: seen ? was : `${was}, ${now}` };
}
