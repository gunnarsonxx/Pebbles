import { describe, expect, it } from 'vitest';
import { steadyBillsPlan } from './coverage';
import type { Bill } from './types';

const bill = (name: string, amount: number, dueDay: number): Bill => ({ id: name, name, amount, category: 'subscriptions', frequency: 'monthly', dueDay, active: true }) as Bill;

describe('the cushion', () => {
  it('a low balance before the first check is told apart from the cushion after it', () => {
    const paydays = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 11, 4 + i * 14)).toISOString().slice(0, 10));
    const st = steadyBillsPlan({ balance: 5.36, bills: [bill('App', 1.02, 3), bill('Rent', 876, 1), bill('Phone', 60, 15)], txns: [], today: '2026-12-02', paydays });
    expect(st.lowest).toBe(4.34); // Dec 3, before the Dec 4 check
    expect(st.lowestDate).toBe('2026-12-03');
    expect(st.firstPayday).toBe('2026-12-04');
    expect(st.lowestAfter!).toBeGreaterThanOrEqual(st.cushion);
  });
});
