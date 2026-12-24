// Retirement accounts you can see in Pebbles: connected through Plaid, or a balance you type in now and then that
// grows by what each paycheck adds until you check it again.
import { addDays } from './dates';
import { round2 } from './money';
import type { Account, ISODate, RetireAccount } from './types';

export interface RetireNow {
  account: RetireAccount;
  balance: number;
  live: boolean; // straight from the provider
  added: number; // paycheck deposits counted since you last entered it
}

export function retireNow(list: RetireAccount[], accounts: Account[], today: ISODate, lastPayday: ISODate): RetireNow[] {
  return list.map((r) => {
    const a = r.accountId ? accounts.find((x) => x.id === r.accountId) : null;
    if (a?.balance != null) return { account: r, balance: a.balance, live: true, added: 0 };
    let n = 0;
    for (let d = lastPayday; d > r.asOf && n < 260; d = addDays(d, -14)) if (d <= today) n++;
    const added = round2(n * (r.perCheck || 0));
    return { account: r, balance: round2(r.balance + added), live: false, added };
  });
}
