// What changed, shown once on Home after an update. Newest first; bump `id` for each new entry.
export interface WhatsNewEntry {
  id: number;
  date: string; // 'YYYY-MM-DD'
  title: string;
  items: string[];
}

export const WHATS_NEW: WhatsNewEntry[] = [
  {
    id: 19,
    date: '2027-01-01',
    title: 'Skip a top-up by moving a bill',
    items: [
      'When bills need a top-up, or run short before payday, the Bills card shows which bills could wait and what each check would be instead.',
      'Rent to a roommate can wait for payday in just the months that need it, always before late fees.',
      'Any other bill: set how many days it Can Wait when you edit it.',
    ],
  },
  {
    id: 18,
    date: '2027-01-01',
    title: 'Your check’s card shows what really happened',
    items: [
      'The payday card and its steps switch from the plan to where the money really went, from your bank or from what you enter.',
      'Spending: a check counts in the month of its payday, rent sent by Venmo counts as rent, and moving your own money isn’t money in.',
      'Spending: tap Money In or Money Out to see every line in the total.',
      'A note about why a number changed only shows on the check it’s about.',
      'No more bonus paycheck step when the same amount goes to bills every check.',
    ],
  },
  {
    id: 17,
    date: '2027-01-01',
    title: 'Your paycheck is recognized in the Bills account',
    items: [
      'A check that doesn’t say “payroll” is found by its exact amount, and no longer counts as money you moved in.',
      'If your bank hasn’t listed your transfers yet, Pebbles goes by your balance. Tap I’m Done Moving Money when you’re finished.',
      'Pebbles never asks you to move out money the bills before payday need.',
    ],
  },
  {
    id: 16,
    date: '2027-01-01',
    title: 'Raises, exact amounts, and a steadier bills top-up',
    items: [
      'Amounts are never rounded anymore. Bills, top-ups and your money are to the cent, and savings go in as whole dollars.',
      'Choose how much cushion stays in your Bills account, down to $0, in Settings → Budget.',
      'Got a Raise (Pay → Paycheck) changes your rate from a date on. Older shifts keep their old rate.',
      'After payday, the Bills card shows how much of that check is for bills and what’s still to move.',
      'The top-up no longer jumps on payday before you’ve moved the money, and it comes down when the account doesn’t need it.',
    ],
  },
  {
    id: 15,
    date: '2026-12-30',
    title: 'Upload a pay stub before payday',
    items: ['A pay stub uploaded early sets the amount, and that check’s plan stays open to change until the money is in.'],
  },
  {
    id: 14,
    date: '2026-12-25',
    title: 'Goals to the cent, and bills named your way',
    items: [
      'Savings goals are never rounded: each one fills to its exact amount, and dates follow.',
      'Rename a bill to anything you like in Budget → Bills. Pebbles still finds its payments.',
      'The emergency fund’s date is for the step it’s on, then moves to the next one when you get there.',
      'Bill names show in full, and Details on Home goes straight to that paycheck’s plan.',
    ],
  },
  {
    id: 13,
    date: '2026-12-24',
    title: 'Build 100: a big one',
    items: [
      'Savings → Debt: add cards, loans and collections, see when each is gone, and have every check set the payments aside.',
      'The savings graph shows amounts now: slide your finger across it, or use the arrows. Goal dates and the graph use the same math.',
      'When your bills, savings or take-home number moves, one line says why. Tap it for earlier changes.',
      'Send rent a few days after it’s due? Set it on the rent bill, and the top-up follows.',
      'A Payday Bill Check on Home, a warning when a coming check will be tight, and fresh Field Notes every week.',
      'Savings → Retirement: keep your Roth IRA or other retirement accounts in Pebbles.',
      'Two paychecks in the house? Settings → Budget → Shared Household (off unless you turn it on).',
      'Simpler Home, Pay, Plan, Bills, Spending and Accounts pages. Statement import moved to Settings → Connections. Recipes and meals are gone.',
    ],
  },
  {
    id: 12,
    date: '2026-12-24',
    title: 'A different amount for just one bill',
    items: [
      'Budget → Bills → tap a bill: set its Usual Amount, and open Different Amount for One Bill when one comes in higher or lower. It works for every bill, new or existing.',
      'If something goes wrong, Pebbles now shows what happened and how to get going again instead of a blank window.',
    ],
  },
  {
    id: 11,
    date: '2026-12-24',
    title: 'One odd bill no longer changes every month',
    items: [
      'Bills that change, like utilities, now have a Usual Amount and an amount for just the next bill. An unusually high or low month counts once, and the rest of the year is planned at your usual amount.',
      'When Pebbles asks for this month’s amount, it only counts for that bill unless you turn on Make This the Usual Amount.',
      'Rent you send a roommate pays for the month before, so July’s split bills come off August 1st’s rent. You can also enter last month’s amount if it was unusual.',
    ],
  },
  {
    id: 10,
    date: '2026-12-24',
    title: 'Holiday pay that starts when your job says',
    items: [
      'Settings → Pay → Holiday Pay → Which Hours Count → Set Times: give each paid holiday its own start and end (say Christmas Eve from 3 PM, Christmas until 7 AM the next day). Hours you work inside those times pay the holiday rate, whichever shift they’re part of.',
    ],
  },
  {
    id: 9,
    date: '2026-12-22',
    title: 'Bills paid early, and gentler top-ups',
    items: [
      'A bill taken out before its due date now counts as paid (up to 18 days early for a monthly bill), so it isn’t counted twice.',
      'Every bill has an Already Paid button when it’s coming up (Budget → Bills, and the Bills card’s list). Undo if you tapped it by mistake.',
      'A buffer top-up never adds more than about 10% of your take-home to one check; it runs a little longer instead. Change the limit in Settings → Budget.',
    ],
  },
  {
    id: 8,
    date: '2026-12-10',
    title: 'Full Setup Guide',
    items: ['Settings → Full Setup Guide: every part of Pebbles, step by step, with Take Me There buttons. Steps tick themselves off as you set things up.'],
  },
  {
    id: 7,
    date: '2026-12-10',
    title: 'Pebbles works in Canada',
    items: [
      'Pick your province or territory (Settings → Taxes; Quebec isn’t supported yet). Paychecks then estimate federal and provincial tax, CPP and EI on 2026 tables, with Ontario’s surtax and Health Premium and B.C.’s tax reduction.',
      'Your province’s overtime rules and statutory holidays, a Canadian tax refund estimate, and pay stubs that read CPP, EI and provincial tax.',
      'Kilometers, liters and L/100 km for your car; groceries benchmarked on Canada’s Food Price Report; RRSP, TFSA and FHSA on the Retirement tab; Canadian banks through Plaid.',
    ],
  },
  {
    id: 6,
    date: '2026-12-04',
    title: 'Any bank for your savings',
    items: ['Settings → Budget → Your Savings Account: pick the account your goals live in at any bank (Ally, SoFi, a credit union…), or add one by hand with its balance and interest rate.'],
  },
  {
    id: 5,
    date: '2026-12-04',
    title: 'Temporary bills',
    items: [
      'Budget → Bills → Add → Temporary: Pay in 4 (Afterpay, Klarna, Affirm, PayPal) or any payment plan. Set each payment, how many, the first date and how often.',
      'Pebbles covers each payment on its date, then the bill drops off. It isn’t counted as an ongoing monthly bill.',
    ],
  },
  {
    id: 4,
    date: '2026-12-02',
    title: 'Missed a trip? No problem',
    items: [
      'Gas log: “I Missed Logging a Trip Before This” keeps every mile and counts your dash mpg as just that drive. It replaces the missed fill-up switch.',
      'Add where a trip started and Pebbles spots trips you didn’t log on its own, and knows that trip’s exact miles.',
      'MPG now comes from your dash readings, each weighted by how far that drive went. Fill-ups show next to it as a check.',
    ],
  },
  {
    id: 3,
    date: '2026-12-02',
    title: 'Cookbooks, gas and a car reminder',
    items: [
      'Meals → From a Cookbook: scan a cookbook’s barcode, photograph a recipe page, check it and save. Read on your phone.',
      'Gas log: if you forgot to log a fill-up, turn on “I Missed Logging One” and that stretch is left out of your mpg. A stretch with impossibly high mpg is left out on its own.',
      'Android: the bell on the Gas card sets up a reminder to log your odometer when your phone connects to your car or Android Auto starts.',
    ],
  },
  {
    id: 2,
    date: '2026-11-25',
    title: 'Roommate bills, clearer',
    items: [
      'In a bill’s Roommate setting, “I Pay Them” is now “Rent to Them”: it’s only for the rent you send your roommate. To take their half of a bill off rent, pick Split It.',
      'Each choice now says what it does, and switching a bill back out of Rent to Them restores its category.',
    ],
  },
  {
    id: 1,
    date: '2026-11-25',
    title: 'Fixes',
    items: [
      'A receipt line with no printed text could leave the whole app blank. It opens normally now.',
      'Last Paycheck’s Plan → What Actually Happened now finds money moved to your Bills account even if you haven’t picked it in Settings.',
      'Evening times no longer stamp tomorrow’s date on typed-in balances, receipts without a date, or backups (they were using UTC, which is tomorrow after 5pm in Colorado).',
      'Notes: a three-payday month suggests saving the part that usually goes to bills, not the whole check. Phone & Internet and insurance tips count only your share, per month.',
    ],
  },
];

const KEY = 'pebbles:whatsnew-seen';

/** The newest entry you haven't seen yet. A fresh install skips the history and starts from now. */
export function unseenWhatsNew(storage: Pick<Storage, 'getItem' | 'setItem'> | null, fresh: boolean): WhatsNewEntry | null {
  const latest = WHATS_NEW[0];
  if (!latest || !storage) return null;
  let seen: number | null = null;
  try {
    const v = storage.getItem(KEY);
    seen = v == null ? null : Number(v);
  } catch {
    return null;
  }
  if (seen == null && fresh) {
    markWhatsNewSeen(storage);
    return null;
  }
  return (seen ?? 0) < latest.id ? latest : null;
}

export function markWhatsNewSeen(storage: Pick<Storage, 'setItem'> | null): void {
  try {
    storage?.setItem(KEY, String(WHATS_NEW[0]?.id ?? 0));
  } catch {
    /* private mode: it just shows again */
  }
}
