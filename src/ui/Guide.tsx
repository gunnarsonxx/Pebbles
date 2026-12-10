// The full setup guide: optional and more in-depth than the quick tour. Chapter by chapter, how to set each part up
// and how the parts work together. Steps tick themselves off when Pebbles can tell they're done; the rest you tick.
import { useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, Circle } from 'lucide-react';
import { Sheet } from './components';
import { saveSettings } from '../data/actions';
import { isCanada } from '../core/canada';
import { carSupported } from '../platform/car';
import type { AppData } from '../data/useData';

type Where = { tab: 'home' | 'paycheck' | 'budget' | 'groceries' | 'savings' | 'settings'; sub?: string };

interface Step {
  id: string;
  title: string;
  why: string;
  how: string[];
  go?: Where;
  done?: (d: AppData) => boolean; // Pebbles can tell on its own
  only?: (d: AppData) => boolean; // shown only when this is true
}

interface Chapter {
  id: string;
  title: string;
  intro: string;
  steps: Step[];
}

const CHAPTERS: Chapter[] = [
  {
    id: 'pay',
    title: '1. Your Pay',
    intro: 'Everything starts with what each check will be. The closer this is, the better every plan, bill amount and savings date gets.',
    steps: [
      {
        id: 'pay.rate',
        title: 'Your pay rates',
        why: 'Your base rate drives every estimate. Extra rates (shift differential, a second position, holiday pay) let a day mix rates.',
        how: ['Pay → Paycheck → Pay Rates: check your base rate.', 'Add Rate for anything that pays differently, like nights or a lead shift.'],
        go: { tab: 'paycheck', sub: 'paycheck' },
        done: (d) => d.settings.pay.baseRate > 0,
      },
      {
        id: 'pay.shifts',
        title: 'Your real shifts',
        why: 'Estimates follow the days you actually work, so overtime, missed days and extra shifts show up in the next check before it lands.',
        how: [
          'Pay → Shifts: tap a day to mark it worked, missed, PTO, sick or a holiday off.',
          'Work overnight? Set your shift times (the moon tip) so hours split across midnight and weeks correctly.',
          'Split a day across rates if part of it paid differently.',
        ],
        go: { tab: 'paycheck', sub: 'shifts' },
        done: (d) => d.workdays.size > 0,
      },
      {
        id: 'pay.holidays',
        title: 'The holidays your job pays',
        why: 'Pebbles adds holiday pay only for the days your employer actually pays, at your holiday multiplier.',
        how: ['Settings → Pay & Schedule → Holiday Pay: tick the holidays your job pays and set the multiplier.', 'Or upload a stub from a holiday period and Pebbles learns them.'],
        go: { tab: 'settings', sub: 'pay' },
        done: (d) => d.settings.pay.holidays.confirmed,
      },
      {
        id: 'pay.stubs',
        title: 'Upload your pay stubs',
        why: 'Stubs teach Pebbles your real taxes, deductions and hours, and fill in what past checks really were. Several at once is fine.',
        how: [
          'Pay → Paycheck → Pay Stubs → Upload: a PDF, photo or screenshot.',
          'Review what it read, then save. Upload a few older ones too: they fill in your year so far and the tax refund estimate.',
        ],
        go: { tab: 'paycheck', sub: 'paycheck' },
        done: (d) => d.paystubs.length > 0,
      },
      {
        id: 'pay.deductions',
        title: 'Deductions and tax settings',
        why: 'Retirement, insurance and union dues come out before your check. With them in, the take-home estimate matches to the cent.',
        how: ['Settings → Taxes & Deductions: check where you work and your tax details.', 'Add each deduction from your stub (a stub upload can fill these in for you).'],
        go: { tab: 'settings', sub: 'taxes' },
        done: (d) => d.settings.deductions.length > 0,
      },
    ],
  },
  {
    id: 'money',
    title: '2. Accounts & Bills',
    intro: 'Pebbles works best with a Bills account (only for bills) and a Spending account. Then each payday it tells you exactly what to move where.',
    steps: [
      {
        id: 'money.bank',
        title: 'Bring in your bank',
        why: 'Purchases, paychecks and balances come in on their own: spending tracks itself, bills get marked paid, and paydays are spotted.',
        how: [
          'Budget → Accounts → Set Up Bank Connections (free Plaid Trial plan), and connect checking and savings.',
          'No connection? Import a statement (CSV, QFX or PDF) from Budget → Spending → Import instead.',
        ],
        go: { tab: 'budget', sub: 'accounts' },
        done: (d) => d.txns.length > 0,
      },
      {
        id: 'money.accounts',
        title: 'Pick your Bills and Spending accounts',
        why: 'Once Pebbles knows which account is for bills, it counts what’s already in it and only tops it up.',
        how: ['Settings → Budget → Your Accounts: choose the Bills and Spending accounts (and where PayPal pulls from, if you use it).'],
        go: { tab: 'settings', sub: 'budget' },
        done: (d) => !!d.settings.budget.billsAccountId,
      },
      {
        id: 'money.bills',
        title: 'Add every bill',
        why: 'Each bill gets set aside before its due date, so nothing comes up short.',
        how: [
          'Budget → Bills → Add: rent, utilities, phone, insurance, subscriptions. “Found in Your Statements” suggests ones it sees.',
          'Split with a roommate? Use the Roommate options (Split It takes their share off what you send for rent).',
          'Pay in 4 or a payment plan: Add → Temporary, and it drops off after the last payment.',
          'Bills that change (utilities): turn on Ask Me for the Amount Each Month.',
        ],
        go: { tab: 'budget', sub: 'bills' },
        done: (d) => d.bills.filter((b) => b.active).length >= 3,
      },
      {
        id: 'money.mode',
        title: 'Same amount to bills every check',
        why: 'The steadiest way: Pebbles plays out the next 12 months and finds one amount per check that pays everything on time with a cushion.',
        how: ['Settings → Budget → Setting Aside for Bills: Same Every Check.', 'Budget → Plan shows the math: how the amount was worked out and the lowest point.'],
        go: { tab: 'settings', sub: 'budget' },
        done: (d) => d.settings.budget.billsMode === 'even',
      },
      {
        id: 'money.calendar',
        title: 'Bills on your phone’s calendar',
        why: 'A reminder the day before each bill, and your paydays, right in your calendar app.',
        how: ['Budget → Bills → Add to Phone Calendar. If your bills change later, add it again.'],
        go: { tab: 'budget', sub: 'bills' },
      },
    ],
  },
  {
    id: 'save',
    title: '3. Savings & Goals',
    intro: 'Your goals live in one real savings account. Pebbles keeps them equal to its balance and splits every deposit and interest between them.',
    steps: [
      {
        id: 'save.account',
        title: 'Your savings account',
        why: 'With it picked, deposits, interest and withdrawals keep your goals in step with the real balance.',
        how: ['Settings → Budget → Your Savings Account: pick it (any bank), or add one by hand with its balance.', 'Add its interest rate (APY) so the Savings tab projects your interest.'],
        go: { tab: 'settings', sub: 'budget' },
        done: (d) => !!d.goalsAccount,
      },
      {
        id: 'save.emergency',
        title: 'Your Bedrock (emergency) fund',
        why: 'It comes first: a month of expenses, then three. Pebbles raises the goal to the next step on its own.',
        how: ['Savings → Goals: the Bedrock Fund is there from the start. Open it to see the steps.'],
        go: { tab: 'savings', sub: 'goals' },
        done: (d) => d.goals.some((g) => g.isEmergency && !g.archived),
      },
      {
        id: 'save.goals',
        title: 'Goals with dates',
        why: 'A date lets Pebbles pace each goal and show when it’ll really be done. “Must hit” goals get funded first so they’re ready in time.',
        how: [
          'Savings → New Goal: a name, the amount and a target date.',
          'Open a goal → Reach It Sooner to send a set extra amount each check.',
          'Set a total to have saved by a date (under the pebble pile) to see if you’re on track overall.',
        ],
        go: { tab: 'savings', sub: 'goals' },
        done: (d) => d.goals.some((g) => !g.isEmergency && !g.archived && !!g.targetDate),
      },
    ],
  },
  {
    id: 'payday',
    title: '4. Every Payday',
    intro: 'The routine that puts it all together. A minute each payday keeps every plan honest.',
    steps: [
      {
        id: 'payday.moves',
        title: 'Do the moves on Home',
        why: 'Home lists what to move to Bills and to savings from this check. Tick each one as you do it.',
        how: ['Home → the payday moves card: move the amounts, tick them off.', 'With your bank connected, Pebbles ticks the ones it sees happen.'],
        go: { tab: 'home' },
      },
      {
        id: 'payday.actual',
        title: 'Check what actually happened',
        why: 'If you moved a different amount, say so: savings dates, goals and the next plan all follow what really happened.',
        how: ['Home → Last Paycheck’s Plan → What Actually Happened → Edit.', 'Budget → Plan → Earlier shows every past check the same way.'],
        go: { tab: 'home' },
        done: (d) => [...d.paychecks.values()].some((p) => !!p.actual),
      },
      {
        id: 'payday.notes',
        title: 'Read your Notes',
        why: 'Pebbles points out where you could save, bills that look high, three-payday months and habits worth keeping.',
        how: ['Budget → Notes. Dismiss the ones that don’t fit you.'],
        go: { tab: 'budget', sub: 'notes' },
      },
    ],
  },
  {
    id: 'food',
    title: '5. Groceries & Kitchen',
    intro: 'Receipts teach Pebbles your real grocery prices and how often you buy things, so the grocery budget and list fit how you shop.',
    steps: [
      {
        id: 'food.receipts',
        title: 'Scan your receipts',
        why: 'After three, your grocery budget comes from your real trips instead of a national average.',
        how: ['Groceries → List → Receipt (or the Receipts tab): photos, screenshots or PDFs, several at once.', 'Pick what went into your kitchen when it asks.'],
        go: { tab: 'groceries', sub: 'trips' },
        done: (d) => d.receipts.length >= 3,
      },
      {
        id: 'food.staples',
        title: 'Set your staples',
        why: 'Staples (milk, eggs, coffee) go on your list by themselves as soon as they run low. Everything else just shows under Maybe Running Low.',
        how: ['Groceries → Pantry → Staples: add the things you always keep.', 'Tap Out or Low on an item as you use it up; Buy Again brings back what you ran out of.'],
        go: { tab: 'groceries', sub: 'pantry' },
        done: (d) => d.staples.length > 0,
      },
      {
        id: 'food.meals',
        title: 'Meals from what you have',
        why: 'Recipes are matched to your pantry, so you cook what you already bought and only shop for what’s missing.',
        how: [
          'Groceries → Meals: Ready Now, and One or Two Things Away.',
          'From a Cookbook: scan a cookbook’s barcode and photograph its recipes.',
          'Plan the week’s meal prep, then Add What’s Missing to My List.',
        ],
        go: { tab: 'groceries', sub: 'meals' },
        done: (d) => d.mealPlan.length > 0 || d.customRecipes.length > 0,
      },
    ],
  },
  {
    id: 'car',
    title: '6. Gas & Your Car',
    intro: 'A few odometer readings turn the gas budget from a guess into what you really drive and burn.',
    steps: [
      {
        id: 'car.settings',
        title: 'Your car and how far you drive',
        why: 'The starting point for your gas budget until your log takes over.',
        how: ['Settings → Budget → Household & Car: your car’s fuel economy and how far you drive a month.'],
        go: { tab: 'settings', sub: 'budget' },
        done: (d) => !!d.settings.household.vehicleMpg && !!d.settings.household.milesPerMonth,
      },
      {
        id: 'car.log',
        title: 'Log your odometer',
        why: 'After two weeks and three readings, your budget uses your real driving. Missed trips are fine: the miles still add up.',
        how: [
          'Groceries → Gas → Log: the odometer, and your dash’s reading for that drive if it shows one.',
          'Where the trip started (optional) catches trips you didn’t log.',
          'Filling up? Turn on I Filled Up and enter two of total, price and amount.',
        ],
        go: { tab: 'groceries', sub: 'gas' },
        done: (d) => d.drives.length >= 3,
      },
      {
        id: 'car.reminder',
        title: 'A reminder in the car',
        why: 'A notification when your phone connects to your car or Android Auto starts, so you remember to log.',
        how: ['Groceries → Gas → the bell: allow the permissions, tick your car, and turn on Android Auto if you use it.', 'Send a Test to see it.'],
        go: { tab: 'groceries', sub: 'gas' },
        only: () => carSupported,
      },
    ],
  },
  {
    id: 'more',
    title: '7. The Rest',
    intro: 'Optional extras that round it out.',
    steps: [
      {
        id: 'more.grow',
        title: 'Your retirement numbers',
        why: 'See how close you are to financial independence and what to put money into next.',
        how: ['Savings → Retirement → Your Numbers: your age, what you’ve invested and your employer match.'],
        go: { tab: 'savings', sub: 'retirement' },
      },
      {
        id: 'more.sync',
        title: 'Pebbles on your computer',
        why: 'The desktop app keeps everything in sync with your phone on your home Wi-Fi and makes daily backups.',
        how: ['Install the desktop app, then Settings → Sync & Devices on your phone and scan the code it shows.'],
        go: { tab: 'settings', sub: 'sync' },
      },
      {
        id: 'more.backup',
        title: 'Updates and a backup',
        why: 'New versions bring fixes and features; a backup file keeps your data safe if you switch phones.',
        how: ['Settings → Updates & Backup: check for updates, and save a backup somewhere safe.'],
        go: { tab: 'settings', sub: 'app' },
      },
    ],
  },
];

/** The full setup guide. `go` takes you to a step's screen (the guide stays where you left it). */
export function GuideSheet({ data, go, onClose }: { data: AppData; go: (w: Where) => void; onClose: () => void }) {
  const ticked = new Set(data.settings.guideDone ?? []);
  const isDone = (s: Step) => ticked.has(s.id) || !!s.done?.(data);
  const chapters = CHAPTERS.map((c) => ({ ...c, steps: c.steps.filter((s) => !s.only || s.only(data)) }));
  const all = chapters.flatMap((c) => c.steps);
  const doneCount = all.filter(isDone).length;
  const firstOpen = chapters.find((c) => c.steps.some((s) => !isDone(s)))?.id ?? null;
  const [open, setOpen] = useState<string | null>(firstOpen);
  const tick = (id: string, on: boolean) => void saveSettings((x) => ({ ...x, guideDone: on ? [...new Set([...(x.guideDone ?? []), id])] : (x.guideDone ?? []).filter((y) => y !== id) }));
  const canada = isCanada(data.settings.stateTax.state);
  return (
    <Sheet title="Full Setup Guide" onClose={onClose}>
      <div className="col gap-l">
        <div>
          <p className="small ink2" style={{ margin: 0 }}>
            Everything Pebbles can do and how to set it up, one part at a time. None of it is required; each step just makes the numbers more yours. Steps tick themselves off when Pebbles can tell
            they’re done.{canada ? ' (Set up for Canada.)' : ''}
          </p>
          <div className="row between small mt-s">
            <span className="strong">
              {doneCount} of {all.length} done
            </span>
            <span className="muted">{Math.round((doneCount / Math.max(1, all.length)) * 100)}%</span>
          </div>
          <div className="progress mt-s" style={{ height: 8, borderRadius: 4, background: 'var(--line)', overflow: 'hidden' }}>
            <div style={{ width: `${(doneCount / Math.max(1, all.length)) * 100}%`, height: '100%', background: 'var(--moss)' }} />
          </div>
        </div>
        {chapters.map((c) => {
          const cd = c.steps.filter(isDone).length;
          const isOpen = open === c.id;
          return (
            <div key={c.id} className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <button className="row between" style={{ width: '100%', padding: 14, background: 'none', border: 0, textAlign: 'left', color: 'inherit' }} onClick={() => setOpen(isOpen ? null : c.id)}>
                <span className="strong">{c.title}</span>
                <span className="row gap-s small muted">
                  {cd === c.steps.length ? <Check size={16} style={{ color: 'var(--good)' }} /> : `${cd}/${c.steps.length}`}
                  {isOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                </span>
              </button>
              {isOpen && (
                <div className="col" style={{ gap: 14, padding: '0 14px 14px' }}>
                  <p className="small ink2" style={{ margin: 0 }}>
                    {c.intro}
                  </p>
                  {c.steps.map((s) => {
                    const done = isDone(s);
                    const auto = !!s.done?.(data);
                    return (
                      <div key={s.id} className="coverage-math" style={{ opacity: done ? 0.75 : 1 }}>
                        <div className="row gap-s" style={{ alignItems: 'flex-start' }}>
                          {done ? (
                            <Check size={18} style={{ color: 'var(--good)', flexShrink: 0, marginTop: 1 }} />
                          ) : (
                            <Circle size={18} style={{ color: 'var(--muted)', flexShrink: 0, marginTop: 1 }} />
                          )}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="strong small">{s.title}</div>
                            <div className="tiny ink2" style={{ marginTop: 2 }}>
                              {s.why}
                            </div>
                            <ol className="tiny" style={{ margin: '6px 0 0', paddingLeft: 18, display: 'grid', gap: 3 }}>
                              {s.how.map((h) => (
                                <li key={h}>{h}</li>
                              ))}
                            </ol>
                            <div className="row gap-s wrap mt-s">
                              {s.go && (
                                <button className="btn small" onClick={() => go(s.go!)}>
                                  Take Me There <ArrowRight size={14} />
                                </button>
                              )}
                              {!auto && (
                                <button className="btn small ghost" onClick={() => tick(s.id, !done)}>
                                  {done ? 'Not Done Yet' : 'Mark Done'}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}

/** Open the guide from anywhere (Settings, the end of the quick tour). */
export function openGuide() {
  window.dispatchEvent(new Event('pebbles:guide'));
}
