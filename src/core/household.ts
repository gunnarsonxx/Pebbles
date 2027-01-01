// Two people, one plan: a partner's paycheck puts its share into the same Bills account and the same goals.
import { addDays } from './dates';
import { monthlyBillsTotal } from './budget';
import { round2, ceilCents } from './money';
import type { Bill, ISODate, SharedHousehold } from './types';

export const PARTNER = 'partner:';
export const isPartnerBill = (b: Bill) => b.id.startsWith(PARTNER);
export const CHECKS_A_YEAR = { weekly: 52, biweekly: 26, monthly: 12 } as const;

export interface HouseholdPlan {
  name: string;
  theirMonthly: number;
  myMonthly: number;
  sharePct: number; // their part of the bills
  theirBillsMonthly: number;
  theirBillsPerCheck: number;
  theirSavingsPerCheck: number;
  theirKeepMonthly: number;
}

export function householdPlan(h: SharedHousehold | null | undefined, bills: Bill[], myNetPerCheck: number): HouseholdPlan | null {
  if (!h?.on || !(h.netPerCheck > 0)) return null;
  const n = CHECKS_A_YEAR[h.frequency];
  const theirMonthly = round2((h.netPerCheck * n) / 12);
  const myMonthly = round2((myNetPerCheck * 26) / 12);
  const byPay = theirMonthly + myMonthly > 0 ? (theirMonthly / (theirMonthly + myMonthly)) * 100 : 50;
  const sharePct = Math.min(100, Math.max(0, h.split === 'even' ? 50 : h.split === 'custom' ? (h.customPct ?? 50) : Math.round(byPay)));
  const theirBillsPerCheck = ceilCents((monthlyBillsTotal(bills) * 12 * (sharePct / 100)) / n);
  const theirBillsMonthly = round2((theirBillsPerCheck * n) / 12);
  const theirSavingsPerCheck = Math.max(0, h.savingsPerCheck ?? 0);
  return {
    name: h.name.trim() || 'Your partner',
    theirMonthly,
    myMonthly,
    sharePct,
    theirBillsMonthly,
    theirBillsPerCheck,
    theirSavingsPerCheck,
    theirKeepMonthly: round2(theirMonthly - theirBillsMonthly - (theirSavingsPerCheck * n) / 12),
  };
}

/** The bills as your own plan sees them: theirs plus a "bill" that pays in, on each of the partner's paydays. */
export function withPartner(bills: Bill[], h: SharedHousehold | null | undefined, plan: HouseholdPlan | null, today: ISODate): Bill[] {
  if (!plan || !h || plan.theirBillsPerCheck <= 0) return bills;
  const d = h.nextPayday;
  return [
    ...bills,
    {
      id: `${PARTNER}bills`,
      name: `${plan.name} puts in`,
      amount: -plan.theirBillsPerCheck,
      dueDay: Number(d.slice(8)),
      dueMonth: null,
      anchorDate: d,
      frequency: h.frequency,
      category: 'housing',
      autopay: true,
      active: true,
      matchPattern: '',
      paidThrough: addDays(today, 0), // one that lands today may already be in the balance: don't count it twice
    },
  ];
}
