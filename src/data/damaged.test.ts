import { expect, it } from 'vitest';
import { store } from './store';
import { computeData } from './useData';
import { defaultSettings } from '../core/defaults';

it('a damaged record is skipped instead of stopping the whole app', async () => {
  await store.init();
  await store.put('settings', { ...defaultSettings(), onboarded: true });
  const bad = (id: string) => ({ id }) as never;
  for (const c of ['accounts', 'transactions', 'bills', 'goals', 'contributions', 'receipts', 'drives', 'pantry'] as const) await store.put(c, bad('bad'));
  await store.put('transactions', { id: 'ok', accountId: 'a', date: '2026-12-01', description: 'SHELL', merchant: '', amount: -20, category: 'gas', importId: null, excluded: false, note: '' });
  const d = computeData(store.version, '2026-12-24');
  expect(d.txns.map((t) => t.id)).toEqual(['ok']);
  expect(d.bills).toEqual([]);
});
