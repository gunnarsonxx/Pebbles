import { waysOut, type WayOut } from '../core/flex';
import { spendTxns, type SpendTxn } from '../core/spendview';
import { COMMUNITY } from '../core/edition';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { store } from './store';
import { syncClient } from './syncClient';
import { normalizeSettings } from '../core/defaults';
import { today as todayISO, parts, diffDays, addDays, rangeDays } from '../core/dates';
import { baseRateOn, computeGross, resolveDay, periodByIndex, periodContaining, nextUnpaidPeriod, type Period } from '../core/pay';
import { calibrationFrom, cameIn, estimatePaycheck, type PaycheckEstimate } from '../core/paycheck';
import { BUNDLED_RULES, isValidRulesFile, newerVersion, rulesForYear, type TaxRulesFile } from '../core/taxrules';
import {
  monthlyBillsTotal,
  buildPlan,
  estimateEssentials,
  goalBalance,
  totalSaved,
  forecastGoals,
  type Forecast,
  type GoalForecast,
  type EssentialsEstimate,
  type PaycheckPlan,
  perCheckOf,
} from '../core/budget';
import { generateInsights, type Insight } from '../core/insights';
import { computeWithholding, overtimeDeductionEstimate } from '../core/tax';
import type {
  Bill,
  Contribution,
  Goal,
  ISODate,
  MarketData,
  PaycheckRecord,
  PayRate,
  Settings,
  Transaction,
  WorkDay,
  Account,
  CategoryRule,
  ImportBatch,
  BankLink,
  Receipt,
  ItemRule,
  Paystub,
  StorePrice,
} from '../core/types';
import { analyzeGroceries, monthlyGroceryNeed, type GroceryStats } from '../core/groceries';
import { BUNDLED_GUIDELINES, checkGuidelines, isValidGuidelines, type GuidelineCheck, type GuidelinesFile } from '../core/guidelines';
import { goalsAccount, interestNextMonth, reconcile, type Reconcile } from '../core/savingsAccount';
import { paydayMoves, type Move } from '../core/moves';
import { billsDueBetween, threePaycheckMonths } from '../core/budget';
import { actualSplit, payInto, actualView } from '../core/actual';
import { estimateReturn, type ReturnEstimate } from '../core/taxreturn';
import type { DriveEntry, GasPrice, PantryItem, ShopItem, Staple } from '../core/types';
import { paypalFundingAccount, paypalInFlight, withInFlight, type InFlight } from '../core/paypal';
import { drivingStats, trustworthy, type DrivingStats } from '../core/driving';
import { round2 } from '../core/money';
import { regularNotes } from '../core/notes';
import { debtPlan, fitPayments, withBillPayments, type DebtPlan } from '../core/debt';
import { CHECKS_A_YEAR, householdPlan, isPartnerBill, withPartner, type HouseholdPlan } from '../core/household';
import { tightCheck, type TightCheck } from '../core/tight';
import { retireNow, type RetireNow } from '../core/retire';
import type { Change, Debt, DebtSettings } from '../core/types';
import { dailyPayAdvances, type Advances } from '../core/dailypay';
import { emergencyStatus, type EmergencyStatus } from '../core/emergency';
import {
  billPaid,
  billsAccount,
  billsLedger,
  coverage,
  keepForBills,
  lastBills,
  spendingAccount,
  steadyBillsPlan,
  type Coverage,
  type SteadyPlan,
  type LastBills,
  type LedgerCycle,
} from '../core/coverage';

export const debtSettings = (s: Settings): DebtSettings => s.budget.debt ?? { extraPerCheck: 0, order: 'small' };

export function useVersion(): number {
  return useSyncExternalStore(store.subscribe, store.getVersion);
}

export function useSync() {
  return useSyncExternalStore(syncClient.subscribe, syncClient.getState);
}

export interface LookAheadPlan {
  net: number;
  bills: number;
  essentials: number;
  debt: number;
  savings: number;
  personal: number;
}
export interface LookAheadCheck {
  period: Period;
  ledger: LedgerCycle | null; // the Bills account this cycle (when you have one picked)
  average: LookAheadPlan; // your average take-home
  base: LookAheadPlan; // 80 hours at your base rate
  projected: LookAheadPlan; // this period's estimate (or what came in)
  received: boolean;
  actualFrom?: 'bank' | 'you' | null; // a past check: where "came in" numbers come from (null = no record, so the plan)
}

export interface AppData {
  version: number;
  today: ISODate;
  settings: Settings;
  rates: PayRate[];
  workdays: Map<ISODate, WorkDay>;
  bills: Bill[];
  /** the bills your own checks cover: with a shared household, less what your partner puts in */
  planBills: Bill[];
  home: HouseholdPlan | null;
  debtList: Debt[];
  debts: DebtPlan | null;
  tight: TightCheck | null;
  retire: RetireNow[];
  changes: Change[];
  /** the most recent payday that has come */
  lastPayday: string;
  goals: Goal[];
  contributions: Contribution[];
  txns: Transaction[];
  /** the same transactions as Money In and Money Out count them (see core/spendview) */
  spend: SpendTxn[];
  accounts: Account[];
  rules: CategoryRule[];
  imports: ImportBatch[];
  paychecks: Map<string, PaycheckRecord>;
  market: MarketData | null;
  rulesFile: TaxRulesFile;
  calibration: number;
  upcoming: PaycheckEstimate;
  afterUpcoming: Period;
  current: Period;
  essentials: EssentialsEstimate;
  plan: PaycheckPlan;
  insights: Insight[];
  balances: Map<string, number>;
  saved: number;
  otPremiumYtd: number;
  otTaxSaved: number;
  dismissed: Set<string>;
  links: BankLink[];
  receipts: Receipt[];
  itemRules: ItemRule[];
  paystubs: Paystub[];
  prices: Map<string, StorePrice>;
  groceries: GroceryStats | null;
  guidelines: GuidelinesFile;
  guidelineChecks: GuidelineCheck[];
  goalsAccount: Account | null;
  interestMonthly: number;
  reconcile: Reconcile | null;
  /** `happened`: where that check really went, once you've said or your bank shows it's all moved */
  movesFor: { period: Period; estimate: PaycheckEstimate; plan: PaycheckPlan; moves: Move[]; isPast: boolean; happened: ReturnType<typeof actualView> | null } | null;
  /** Look back at an earlier paycheck: the plan as it was when that check came in (or rebuilt, if Pebbles didn't save one), with its moves. */
  /** every goal's saved-by date, from walking your savings forward check by check */
  goalForecast: Map<string, GoalForecast>;
  /** look ahead: every payday in a month, with the Bills account played forward and the plan at three pay levels */
  lookAhead: (month: string) => LookAheadCheck[];
  /** this year's paychecks that came in: estimated vs paid vs saved (averages and totals), and a rough tax return */
  payStats: {
    year: number;
    rows: { id: string; payday: ISODate; estimated: number; paid: number; saved: number; hours: number | null; fromStub: boolean }[];
    count: number;
    average: { estimated: number; paid: number; saved: number };
    totals: { estimated: number; paid: number; saved: number };
    taxReturn: ReturnEstimate | null;
  };
  /** the savings account's next 12 months from every future check's plan: at your average pay, 80 h base pay, and projected pay */
  savingsForecasts: () => { average: Forecast; base: Forecast; projected: Forecast };
  /** your savings walked forward: balance each paycheck, with goals' money coming out on their dates */
  forecast: Forecast;
  /** your usual savings per paycheck, and where the number comes from */
  savingsAvg: { perCheck: number; basis: 'deposits' | 'paychecks' | 'estimate'; count: number; avgNet?: number };
  /** the same forecast with changed goals and some extra saved each check (for trying out a choice) */
  lastBills: LastBills | null;
  forecastWith: (goals: Goal[], extraPerCheck: number) => Map<string, GoalForecast>;
  /** the same-every-check plan worked out fresh for a changed set of bills (null when bills aren't set up that way) */
  steadyIf: (bills: Bill[]) => SteadyPlan | null;
  /** ways to skip a top-up or a shortfall by letting a bill wait (worked out when asked) */
  waysOut: () => WayOut[];
  planFor: (index: number) => {
    period: Period;
    estimate: PaycheckEstimate;
    plan: PaycheckPlan;
    moves: Move[];
    isPast: boolean;
    saved: boolean;
    received: boolean;
    actual: { net: number; bills: number; savings: number; source: 'you' | 'bank' } | null;
  };
  coverage: Coverage;
  advances: Advances | null; // DailyPay taken since the last payday
  drives: DriveEntry[];
  driving: DrivingStats | null;
  inFlight: InFlight | null; // PayPal purchases your bank's balance doesn't show yet
  paypalFrom: Account | null;
  emergency: EmergencyStatus | null;
  pantry: PantryItem[];
  pantryGone: PantryItem[];
  shoplist: ShopItem[];
  staples: Staple[];
  gasPrices: GasPrice[];
}

export function effectiveRules(): TaxRulesFile {
  const rec = store.get('taxrules', 'current');
  if (rec) {
    try {
      const parsed = JSON.parse(rec.json);
      if (isValidRulesFile(parsed) && !newerVersion(BUNDLED_RULES.version, parsed.version)) return parsed;
    } catch {
      /* fall back */
    }
  }
  return BUNDLED_RULES;
}

export function effectiveGuidelines(): GuidelinesFile {
  const rec = store.get('guidelines', 'current');
  if (rec) {
    try {
      const parsed = JSON.parse(rec.json);
      if (isValidGuidelines(parsed) && !newerVersion(BUNDLED_GUIDELINES.version, parsed.version)) return parsed;
    } catch {
      /* fall back */
    }
  }
  return BUNDLED_GUIDELINES;
}

/** Today's date that changes on its own at local midnight, and whenever you come back to the app. */
function useToday(): ISODate {
  const [t, setT] = useState(todayISO);
  useEffect(() => {
    const check = () => setT((cur) => (todayISO() !== cur ? todayISO() : cur));
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1).getTime() - now.getTime();
    const timer = setTimeout(check, midnight);
    // phones pause timers in the background: check again on return, and every minute while open
    const every = setInterval(check, 60_000);
    const onShow = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', check);
    return () => {
      clearTimeout(timer);
      clearInterval(every);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', check);
    };
  }, [t]);
  return t;
}

export function useData(): AppData {
  const version = useVersion();
  const today = useToday();
  return useMemo(() => computeData(version, today), [version, today]);
}

export function computeData(version: number, today: ISODate): AppData {
  const settings = normalizeSettings(store.get('settings', 'settings'));
  const rates = store.list('rates').filter((r) => !r.archived);
  const workdays = new Map(store.list('workdays').map((w) => [w.date, w]));
  const bills = store.list('bills');
  // the emergency fund first, then by goal date (soonest first), then undated ones by priority; finished ones last
  const goals = store
    .list('goals')
    .sort(
      (a, b) =>
        Number(!!a.completedAt) - Number(!!b.completedAt) ||
        Number(b.isEmergency) - Number(a.isEmergency) ||
        (a.targetDate && b.targetDate ? a.targetDate.localeCompare(b.targetDate) : a.targetDate ? -1 : b.targetDate ? 1 : 0) ||
        b.priority - a.priority ||
        a.createdAt - b.createdAt,
    );
  const contributions = store.list('contributions');
  const txns = store.list('transactions').sort((a, b) => b.date.localeCompare(a.date));
  const accounts = store.list('accounts');
  const rules = store.list('rules');
  const imports = store.list('imports').sort((a, b) => b.importedAt - a.importedAt);
  const paycheckList = store.list('paychecks');
  const paychecks = new Map(paycheckList.map((p) => [p.id, p]));
  const market = store.get('market', 'market') ?? null;
  const rulesFile = effectiveRules();
  const calibration = calibrationFrom(paycheckList);
  const dismissed = new Set(store.list('dismissed').map((d) => d.id));

  // the next check you haven't been paid yet (a pay stub alone isn't being paid): once this payday's deposit shows up (even a day or two early),
  // Pebbles moves on to the following one; otherwise it moves on when payday is over (midnight)
  const upPeriod = nextUnpaidPeriod(settings.pay, today, (start) => cameIn(paychecks.get(start), today));
  const upcoming = estimatePaycheck(upPeriod, settings, rates, workdays, rulesFile, calibration);
  const afterUpcoming = periodByIndex(settings.pay, upPeriod.index + 1);
  const current = periodContaining(settings.pay, today);
  const receipts = store.list('receipts').sort((a, b) => b.date.localeCompare(a.date));
  const groceries = analyzeGroceries(receipts, today);
  const need = monthlyGroceryNeed(groceries);
  // the gas price you actually pay (your receipts and logged prices, last 30 days) beats the state average
  const gasPrices = store.list('gasprices').sort((a, b) => b.date.localeCompare(a.date));
  // what you paid: gas receipts and prices you logged, plus fill-ups in your driving log
  const paid = [
    ...gasPrices.filter((g) => g.source !== 'google' && diffDays(today, g.date) <= 30).map((g) => g.perGallon),
    ...store
      .list('drives')
      .filter((d) => d.perGallon && diffDays(today, d.date) <= 30)
      .map((d) => d.perGallon as number),
  ];
  const paidGas = paid.length ? Math.round((paid.reduce((s, v) => s + v, 0) / paid.length) * 1000) / 1000 : null;
  const marketForBudget =
    paidGas && !market?.manualGasPrice ? ({ ...(market ?? { id: 'market', gas: null, foodCpi: null, staples: [], fetchedAt: 0, errors: [] }), manualGasPrice: paidGas } as MarketData) : market;
  // your car: odometer readings and fill-ups
  const drives = store.list('drives');
  // days you worked (your schedule, plus any days you changed), to compare driving on work days vs off
  const workDates = new Set<string>();
  for (let k = 0; k <= 120; k++) {
    const d = addDays(today, -k);
    if (resolveDay(d, settings.pay, rates, workdays.get(d)).status === 'worked') workDates.add(d);
  }
  const driving = drivingStats(drives, today, workDates, 120, settings.household.vehicleMpg ?? null);
  const essentials = estimateEssentials(
    settings,
    txns,
    marketForBudget,
    today,
    need && groceries
      ? {
          monthly: need,
          reason: `What you need each month, from ${groceries.trips} receipt${groceries.trips === 1 ? '' : 's'} (${groceries.tripsPerMonth.toFixed(1)} trips a month${groceries.taxRate ? `, ${(groceries.taxRate * 100).toFixed(1)}% tax` : ''})`,
        }
      : null,
    trustworthy(driving) ? { milesPerMonth: driving.milesPerMonth, mpg: driving.mpg, days: driving.days } : null,
  );
  // Bills account vs Spending account: what's due through the check after next, and what's yours
  // PayPal purchases the bank's balance doesn't show yet come off the account PayPal pulls from
  const rawBills = billsAccount(accounts, settings.budget.billsAccountId);
  const paypalFrom = paypalFundingAccount(accounts, txns, settings.budget.paypalFromAccountId, spendingAccount(accounts, settings.budget.spendingAccountId, rawBills) ?? rawBills);
  const inFlight = paypalInFlight(txns, accounts, paypalFrom, today);
  const planAccounts = withInFlight(accounts, inFlight);
  const bAcct = billsAccount(planAccounts, settings.budget.billsAccountId);
  const nextPayday = upPeriod.payday >= today ? upPeriod.payday : afterUpcoming.payday;
  const followingPayday = periodByIndex(settings.pay, upPeriod.index + (nextPayday === upPeriod.payday ? 1 : 2)).payday;
  // a shared household: the partner's part of the bills comes into the Bills account on their paydays
  const shared = settings.household.shared;
  // (your usual 80 hours, not this check's: who pays what shouldn't move with every overtime shift)
  const usualNet = round2(computeWithholding(baseRateOn(settings.pay, upPeriod.end) * 80, settings, rulesForYear(rulesFile, Number(upPeriod.payday.slice(0, 4))).rules).net + calibration);
  const home = householdPlan(shared, bills, usualNet);
  const planBills = withPartner(bills, shared, home, today);
  const theirSavings = home ? round2((home.theirSavingsPerCheck * CHECKS_A_YEAR[shared!.frequency]) / 26) : 0;
  // debt: what each check puts toward it, until it's gone
  const debtList = store
    .list('debts')
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((d) => withBillPayments(d, bills, today));
  const movesState = new Map(store.list('moves').map((m) => [m.id, m]));
  // this payday's payment is already made: it's off the balances, so the plan carries on from the next check
  const upPaid = movesState.get(`${upPeriod.start}:debt`);
  const paidToday = upPaid?.done && upPaid.amount != null ? upPaid.amount : null;
  const debts = debtList.length ? debtPlan(debtList, accounts, debtSettings(settings), paidToday != null ? afterUpcoming.payday : upPeriod.payday, bills) : null;
  const debtFor = (payday: string) => {
    if (payday === upPeriod.payday && paidToday != null) return { min: paidToday, extra: 0 };
    const c = debts?.checks.find((x) => x.payday === payday);
    if (!debts || !c || c.direct <= 0) return null;
    const min = Math.min(debts.minimums, c.direct);
    return { min, extra: round2(c.direct - min) };
  };
  // the last check's money, while it's still being moved where it goes
  const landed = periodByIndex(settings.pay, upPeriod.index - (nextPayday === upPeriod.payday ? 1 : 0));
  const landedRec = paychecks.get(landed.start);
  const moving = cameIn(landedRec, today)
    ? lastBills({
        planned: landedRec?.split?.bills ?? 0,
        net: landedRec?.actualNet ?? null,
        payday: landed.payday,
        today,
        checked: movesState.get(`${landed.start}:bills`)?.done ?? (landedRec?.actual ? true : null),
        txns,
        billsAccountId: settings.budget.billsAccountId ?? null,
        balance: rawBills ? (rawBills.available ?? rawBills.balance) : null,
      })
    : null;
  const covOpts = {
    billsAccount: bAcct,
    spendingAccount: spendingAccount(planAccounts, settings.budget.spendingAccountId, bAcct),
    bills: planBills,
    txns,
    today,
    nextPayday,
    followingPayday,
    essentialsMonthly: essentials.totalMonthly,
  };
  // never ask for money to be moved out that the bills before the next payday need
  const free = moving && moving.out > 0 ? coverage(covOpts).bills : null;
  const lastMoved = moving && free ? keepForBills(moving, round2(free.balance - free.dueBeforePayday)) : moving;
  const incoming = lastMoved ? round2(lastMoved.left - lastMoved.out) : 0;
  const cov = coverage({ ...covOpts, reserved: lastMoved?.out ?? 0 });
  // only once you've told Pebbles which account is bills-only; otherwise the old "share of bills" plan
  // before the check: what it has to add for bills through the check after it; after it landed: what's still missing
  // "same amount every check": one steady amount that a 12-month run-through shows pays every bill on time
  const nextIdx = nextPayday === upPeriod.payday ? upPeriod.index : upPeriod.index + 1;
  const cushion = settings.budget.billsCushion ?? (COMMUNITY ? 50 : 0);
  const maxTopUp = settings.budget.maxTopUp ?? Math.max(25, round2(upcoming.net * 0.1));
  const steadyPaydays = Array.from({ length: 28 }, (_, k) => periodByIndex(settings.pay, nextIdx + k).payday);
  const steadyIf: AppData['steadyIf'] = (bs) =>
    settings.budget.billsAccountId && cov.bills && settings.budget.billsMode === 'even'
      ? steadyBillsPlan({ balance: cov.bills.balance, incoming, bills: withPartner(bs, shared, home, today), txns, today, paydays: steadyPaydays, maxTopUp, cushion })
      : null;
  const steady =
    settings.budget.billsAccountId && cov.bills && settings.budget.billsMode === 'even'
      ? steadyBillsPlan({
          balance: cov.bills.balance,
          incoming,
          bills: planBills,
          txns,
          today,
          paydays: steadyPaydays,
          prior: topUpPrior(settings.budget.billsTopUp, periodByIndex(settings.pay, nextIdx).payday, settings.pay),
          maxTopUp,
          cushion,
        })
      : null;
  if (cov.bills) cov.bills.steady = steady;
  let waysFound: WayOut[] | null = null;
  const ways = () =>
    (waysFound ??=
      settings.budget.billsAccountId && cov.bills
        ? waysOut({
            bills,
            txns,
            today,
            paydays: Array.from({ length: 60 }, (_, k) => periodByIndex(settings.pay, nextIdx + k).payday),
            need: (bs) => {
              const s = steadyIf(bs);
              if (s) return { gap: Math.max(0, round2(s.shouldHave - cov.bills!.balance - incoming)), short: s.shortNow, worst: s.bufferFor, perCheck: s.perCheck, topUp: s.catchUp };
              const c = coverage({ ...covOpts, bills: withPartner(bs, shared, home, today), reserved: lastMoved?.out ?? 0 }).bills;
              return c && { gap: c.shortNow, short: c.shortNow, worst: addDays(nextPayday, -1), perCheck: c.topUp, topUp: null };
            },
          })
        : []);
  const topUpFor = (payday: string) =>
    !settings.budget.billsAccountId || !cov.bills ? null : steady && payday <= nextPayday ? steady.perCheck : payday === nextPayday ? cov.bills.topUp : payday < nextPayday ? cov.bills.shortNow : null;
  // ONE plan for the next paycheck, used by every card: the recorded stub pay when there is one, else the estimate
  const upRecord = paychecks.get(upPeriod.start);
  // pay already taken early with DailyPay comes out of this check
  const advances = settings.pay.dailyPay?.enabled ? dailyPayAdvances(txns, periodByIndex(settings.pay, upPeriod.index - 1).payday, today) : null;
  const plan = buildPlan({
    settings,
    net: round2((upRecord?.actualNet ?? upcoming.net) - (advances?.taken ?? 0)),
    payday: upPeriod.payday,
    nextPayday: afterUpcoming.payday,
    bills: planBills,
    essentials,
    goals,
    // money this check already put into goals doesn't change its own plan
    contributions: contributions.filter((c) => c.paycheckId !== upPeriod.start),
    savingsOverride: upRecord?.savingsOverride ?? null,
    billsTopUp: topUpFor(upPeriod.payday),
    debt: debtFor(upPeriod.payday),
  });

  const balances = new Map(goals.map((g) => [g.id, goalBalance(g.id, contributions)]));
  const saved = totalSaved(goals, contributions);

  // overtime premium so far this calendar year (for the "no tax on overtime" note)
  const year = parts(today).y;
  let otPremiumYtd = 0;
  let annualGross = 0;
  for (let i = upPeriod.index - 30; i <= upPeriod.index; i++) {
    const p = periodByIndex(settings.pay, i);
    if (parts(p.payday).y !== year) continue;
    const g = computeGross(p, settings.pay, rates, workdays);
    otPremiumYtd += g.otPremium;
    annualGross += g.gross;
  }
  const yrRules = rulesForYear(rulesFile, year).rules;
  const annualized = annualGross > 0 ? annualGross : upcoming.gross.gross * 26;
  const ot = overtimeDeductionEstimate(otPremiumYtd, annualized, settings, yrRules);

  const upcomingPaydays = Array.from({ length: 14 }, (_, k) => periodByIndex(settings.pay, upPeriod.index + k).payday);
  const spend = spendTxns({ txns, accounts, bills, pay: settings.pay, paychecks: paychecks.values() });
  const notes = generateInsights({
    settings,
    txns: spend,
    bills: planBills,
    goals,
    contributions,
    market,
    asOf: today,
    netPerPaycheck: upcoming.net,
    upcomingPaydays,
    otPremiumYtd,
    otTaxSaved: ot.taxSaved,
  });

  // savings account (e.g. Marcus) and guidelines
  const gAcct = goalsAccount(accounts);
  const guidelines = effectiveGuidelines();
  const emergency = goals.find((g) => g.isEmergency && !g.archived);
  const retirementPerCheck = upcoming.withholding.preTax
    .filter((d) => d.kind === 'traditional_401k')
    .concat(upcoming.withholding.postTax.filter((d) => d.kind === 'roth_401k'))
    .reduce(
      (x, d) => x + d.amount,
      store.list('retire').reduce((x, r) => x + (r.perCheck || 0), 0),
    );
  const guidelineChecks = checkGuidelines({
    g: guidelines,
    plan,
    grossPerCheck: upcoming.gross.gross,
    retirementPerCheck,
    emergencyBalance: emergency ? (balances.get(emergency.id) ?? 0) : null,
    essentials,
    bills: planBills,
  });

  // payday moves: the most recent payday (for ~10 days after it), else the next one
  let movesFor: AppData['movesFor'] = null;
  const prevPeriod = periodByIndex(settings.pay, upPeriod.index - 1);
  const daysSincePrev = Math.round((Date.parse(today) - Date.parse(prevPeriod.payday)) / 86_400_000);
  // only revisit a past payday Pebbles actually tracked (recorded by you or seen in your bank)
  const usePrev =
    daysSincePrev >= -4 &&
    daysSincePrev <= 10 &&
    paychecks.has(prevPeriod.start) &&
    // until its savings and its bills money are both moved
    (!movesState.get(`${prevPeriod.start}:save`)?.done ||
      (lastMoved?.payday === prevPeriod.payday && !lastMoved.done) ||
      (!!debtFor(upPeriod.payday) && !movesState.get(`${prevPeriod.start}:debt`)?.done));
  const mPeriod = usePrev ? prevPeriod : upPeriod;
  const mEstimate = usePrev ? estimatePaycheck(prevPeriod, settings, rates, workdays, rulesFile, calibration) : upcoming;
  const mRecord = paychecks.get(mPeriod.start);
  const debtDone = movesState.get(`${mPeriod.start}:debt`);
  const mPlan = usePrev
    ? buildPlan({
        settings,
        net: mRecord?.actualNet ?? mEstimate.net,
        payday: mPeriod.payday,
        nextPayday: upPeriod.payday,
        bills: planBills,
        essentials,
        goals,
        contributions: contributions.filter((c) => c.paycheckId !== mPeriod.start),
        savingsOverride: mRecord?.savingsOverride ?? null,
        // the plan that check was given, so the steps match what the Plan tab said
        billsTopUp: settings.budget.billsAccountId && cov.bills ? (mRecord?.split?.bills ?? topUpFor(mPeriod.payday)) : null,
        // paid already: what you paid, not what the next check would
        debt: debtDone?.done && debtDone.amount != null ? { min: debtDone.amount, extra: 0 } : debtFor(upPeriod.payday),
      })
    : plan;
  const bonusMonth = threePaycheckMonths(Array.from({ length: 4 }, (_, k) => periodByIndex(settings.pay, mPeriod.index - 1 + k).payday)).includes(mPeriod.payday.slice(0, 7));
  // what really happened with a past check: what you entered, else what the bank shows moved to bills and savings
  const actualFor = (period: Period, net: number) => {
    const rec = paychecks.get(period.start);
    if (rec?.actual) return { net: rec.actual.net, bills: rec.actual.bills, savings: rec.actual.savings, source: 'you' as const };
    if (period.payday > today) return null;
    const a = actualSplit({
      txns,
      payday: period.payday,
      nextPayday: periodByIndex(settings.pay, period.index + 1).payday,
      billsAccountId: settings.budget.billsAccountId ?? rawBills?.id ?? null, // your pick, else the account Pebbles found for bills
      savingsAccountId: gAcct?.id ?? null,
      net,
    });
    return a.bills > 0 || a.savings > 0 ? { net, bills: a.bills, savings: a.savings, source: 'bank' as const } : null;
  };
  const mMoved = lastMoved?.payday === mPeriod.payday ? lastMoved : null;
  const mActual = cameIn(mRecord, today) ? actualFor(mPeriod, mPlan.net) : null;
  // the bank's side counts once the moving is done and it has listed all of it; what you entered counts right away
  const mSettled = mActual && (mActual.source === 'you' || (!mMoved?.behind && (!mMoved || mMoved.done) && (mPlan.savings <= 0 || !!movesState.get(`${mPeriod.start}:save`)?.done)));
  const happened = mActual && mSettled ? actualView(mPlan, mActual) : null;
  movesFor = {
    period: mPeriod,
    estimate: mEstimate,
    plan: mPlan,
    isPast: usePrev,
    happened,
    moves: paydayMoves({
      happened,
      period: mPeriod,
      plan: mPlan,
      goals,
      savingsName: gAcct ? (gAcct.institution && /marcus|goldman/i.test(gAcct.institution + gAcct.name) ? 'Marcus' : gAcct.name) : 'savings',
      states: movesState,
      bonusMonth,
      billsAccountName: settings.budget.billsAccountId && cov.bills ? cov.bills.account.name : null,
      billsThrough: mPeriod.payday === nextPayday ? followingPayday : nextPayday,
      billsSteady: !!steady,
      payInBills: !!payInto(txns, landed.payday, landedRec?.actualNet ?? null, settings.budget.billsAccountId ?? null),
      spendingName: cov.spending?.account.name ?? null,
      billsMoved: lastMoved?.payday === mPeriod.payday ? lastMoved : null,
      debts: (debtDone?.done ? [] : fitPayments(debts?.checks[0], debts?.order ?? [], mPlan.debt)).map((x) => ({ name: debtList.find((d) => d.id === x.id)?.name ?? 'debt', amount: x.amount })),
      sweep: (() => {
        const st = movesState.get(`${mPeriod.start}:sweep`);
        const from = cov.spending?.account.name;
        return st?.amount && from ? { amount: st.amount, from } : null;
      })(),
    }),
  };

  const savingsName = gAcct ? (gAcct.institution && /marcus|goldman/i.test(gAcct.institution + gAcct.name) ? 'Marcus' : gAcct.name) : 'savings';
  const planFor: AppData['planFor'] = (index) => {
    const period = periodByIndex(settings.pay, index);
    if (movesFor && period.start === movesFor.period.start)
      return { ...movesFor, isPast: true, saved: !!paychecks.get(period.start)?.split, received: cameIn(paychecks.get(period.start), today), actual: actualFor(period, movesFor.plan.net) };
    const rec = paychecks.get(period.start);
    const estimate = estimatePaycheck(period, settings, rates, workdays, rulesFile, calibration);
    const net = rec?.actualNet ?? estimate.net;
    const rebuilt = buildPlan({
      settings,
      net,
      payday: period.payday,
      nextPayday: periodByIndex(settings.pay, index + 1).payday,
      bills: planBills,
      essentials,
      goals,
      contributions: contributions.filter((c) => c.paycheckId !== period.start && c.date < period.payday),
      savingsOverride: rec?.savingsOverride ?? null,
    });
    // what Pebbles saved when the check came in beats a rebuild with today's numbers
    const s = rec?.split;
    const p: PaycheckPlan = s
      ? {
          ...rebuilt,
          net,
          bills: s.bills,
          essentials: s.essentials,
          debt: s.debt ?? 0,
          savings: s.savings,
          personal: s.personal,
          available: round2(net - s.bills - s.essentials - (s.debt ?? 0)),
          personalPerDay: round2(Math.max(0, s.personal) / 14),
          savingsRate: net > 0 ? s.savings / net : 0,
          allocations: rec!.goalAllocations.length ? rec!.goalAllocations.map((a) => ({ goalId: a.goalId, amount: a.amount, reason: 'Planned then' })) : rebuilt.allocations,
          notes: [],
        }
      : rebuilt;
    const actual = actualFor(period, net);
    const moves = paydayMoves({
      period,
      plan: p,
      happened: actual && (actual.source === 'you' || diffDays(today, period.payday) > 6) ? actualView(p, actual) : null,
      payInBills: !!payInto(txns, period.payday, rec?.actualNet ?? null, settings.budget.billsAccountId ?? null),
      goals,
      savingsName,
      states: movesState,
      bonusMonth: false,
      billsAccountName: settings.budget.billsAccountId && cov.bills ? cov.bills.account.name : null,
      billsSteady: !!steady,
    });
    return { period, estimate, plan: p, moves, isPast: true, saved: !!s, received: cameIn(rec, today), actual };
  };

  // your usual savings per paycheck, for anything that looks ahead: what you've really been depositing (once
  // there are three paychecks of it), otherwise what an average paycheck of yours saves after bills and basics
  // this year's paychecks that came in: the one source for "your average take-home" everywhere
  const thisYear = today.slice(0, 4);
  const yearChecks = paycheckList.filter((p) => p.received && p.actualNet != null && p.payday.startsWith(thisYear));
  const savingsAvg: AppData['savingsAvg'] = (() => {
    const since = addDays(today, -84);
    const deps = contributions.filter((c) => c.amount > 0 && c.kind !== 'interest' && !c.id.startsWith('bank|') && !c.id.startsWith('int|') && c.date > since && c.date <= today);
    const first = deps.reduce<string | null>((m, c) => (!m || c.date < m ? c.date : m), null);
    const periods = first ? Math.min(6, Math.max(1, Math.ceil((diffDays(today, first) + 1) / 14))) : 0;
    if (periods >= 3) return { perCheck: round2(deps.reduce((t, c) => t + c.amount, 0) / periods), basis: 'deposits', count: periods };
    const recent = yearChecks;
    const avgNet = recent.length ? recent.reduce((t, p) => t + (p.actualNet as number), 0) / recent.length : upcoming.net;
    // a typical check pays its average share of the year's bills, whichever way you fund the Bills account
    // ("just what's due" makes single checks swing up and down, but over a year it's the same money)
    const typical = buildPlan({
      settings,
      net: round2(avgNet),
      payday: upPeriod.payday,
      nextPayday: afterUpcoming.payday,
      bills: planBills,
      essentials,
      goals,
      contributions,
      billsTopUp: perCheckOf(monthlyBillsTotal(planBills)),
      debt: debtFor(upPeriod.payday),
    });
    return { perCheck: typical.savingsBase ?? typical.savings, basis: recent.length ? 'paychecks' : 'estimate', count: recent.length, avgNet: round2(avgNet) };
  })();
  // the emergency fund keeps stepping up (starter month, then the full fund) when it raises itself
  const emNow = emergencyStatus(emergency, emergency ? (balances.get(emergency.id) ?? 0) : 0, monthlyBillsTotal(planBills) + essentials.totalMonthly, settings.budget.emergencyMonths);
  const emFull = emNow?.levels.length ? emNow.levels[emNow.levels.length - 1].amount : null;
  const forecastGoalsList = (gs: Goal[]) => gs.map((g) => (g.isEmergency && g.autoTarget !== false && emFull && emFull > g.target ? { ...g, target: emFull } : g));
  const forecastOpts = {
    // it keeps growing past the step it's on, but its date is for the amount the goal shows now
    readyAt: new Map(goals.filter((g) => g.isEmergency && g.autoTarget !== false).map((g) => [g.id, g.target])),
    contributions,
    monthlyNeeds: monthlyBillsTotal(planBills) + essentials.totalMonthly,
    payday: upPeriod.payday,
    apy: gAcct?.apy ?? null,
    startBalance: gAcct?.balance ?? undefined,
  };
  // the Bills account played forward for about 14 months, worked out once
  let ledgerCache: LedgerCycle[] | null = null;
  const ledger = () => {
    if (ledgerCache) return ledgerCache;
    if (!settings.budget.billsAccountId || !cov.bills) return (ledgerCache = []);
    const pds = Array.from({ length: 32 }, (_, k) => periodByIndex(settings.pay, nextIdx + k).payday);
    ledgerCache = billsLedger({
      balance: round2(cov.bills.balance + incoming),
      bills: planBills,
      txns,
      today,
      paydays: pds,
      mode: settings.budget.billsMode === 'even' ? 'even' : 'due_dates',
      perCheck: steady?.perCheck ?? perCheckOf(monthlyBillsTotal(planBills)),
      moveNow: round2(Math.max(0, cov.bills.shortNow - Math.max(0, incoming))),
      steady,
    });
    return ledgerCache;
  };
  const avgNetAll =
    savingsAvg.avgNet ??
    (() => {
      const recent = yearChecks;
      return recent.length ? round2(recent.reduce((t, p) => t + (p.actualNet as number), 0) / recent.length) : upcoming.net;
    })();
  // (a raise part way through counts for the days it covers)
  const base80For = (p: Period) =>
    round2(
      computeWithholding(rangeDays(p.start, p.end).reduce((t, d) => t + baseRateOn(settings.pay, d), 0) * (80 / 14), settings, rulesForYear(rulesFile, Number(p.payday.slice(0, 4))).rules).net +
        calibration,
    );
  const estFor = (p: Period) => (p.start === upPeriod.start ? upcoming : estimatePaycheck(p, settings, rates, workdays, rulesFile, calibration));
  // future checks, played forward one after another: each check's savings land in the goals before the next check is
  // planned, and a goal for a thing is spent (and stops asking) once its date has passed
  type Level = 'average' | 'base' | 'projected';
  const simCache = new Map<Level, Map<string, LookAheadPlan>>();
  const simulate = (level: Level) => {
    const hit = simCache.get(level);
    if (hit) return hit;
    const out = new Map<string, LookAheadPlan>();
    const bal = new Map(goals.map((g) => [g.id, goalBalance(g.id, contributions)]));
    for (let k = 0; k < 34; k++) {
      const p = periodByIndex(settings.pay, upPeriod.index + k);
      const next = periodByIndex(settings.pay, p.index + 1).payday;
      const live = goals.filter((g) => g.isEmergency || !g.targetDate || g.targetDate >= p.payday);
      const contribs: Contribution[] = live.map((g) => ({ id: `sim|${g.id}`, goalId: g.id, amount: bal.get(g.id) ?? 0, date: p.payday, note: '', paycheckId: null }));
      const l = ledger().find((c) => c.payday === p.payday) ?? null;
      const rec = paychecks.get(p.start);
      const net = level === 'average' ? avgNetAll : level === 'base' ? base80For(p) : (rec?.actualNet ?? estFor(p).net);
      const pl = buildPlan({
        settings,
        net,
        payday: p.payday,
        nextPayday: next,
        bills: planBills,
        essentials,
        goals: live,
        contributions: contribs,
        ...(l ? { billsTopUp: l.deposit } : {}),
        debt: debtFor(p.payday),
      });
      out.set(p.payday, { net: round2(net), bills: pl.bills, essentials: pl.essentials, debt: pl.debt, savings: pl.savings, personal: pl.personal });
      for (const al of pl.allocations) bal.set(al.goalId, round2((bal.get(al.goalId) ?? 0) + al.amount));
    }
    simCache.set(level, out);
    return out;
  };
  // one paycheck's plan at three pay levels (cached by payday). A check that already came in shows what really
  // happened in its last column: what your bank shows moved to bills and savings (or what you entered).
  const checkCache = new Map<string, LookAheadCheck>();
  const checkPlans = (p: Period): LookAheadCheck => {
    const hit = checkCache.get(p.payday);
    if (hit) return hit;
    const next = periodByIndex(settings.pay, p.index + 1).payday;
    const l = ledger().find((c) => c.payday === p.payday) ?? null;
    const rec = paychecks.get(p.start);
    const future = p.payday >= upPeriod.payday;
    const planAt = (net: number): LookAheadPlan => {
      const pl = buildPlan({ settings, net, payday: p.payday, nextPayday: next, bills: planBills, essentials, goals, contributions, ...(l ? { billsTopUp: l.deposit } : {}), debt: debtFor(p.payday) });
      return { net: round2(net), bills: pl.bills, essentials: pl.essentials, debt: pl.debt, savings: pl.savings, personal: pl.personal };
    };
    let out: LookAheadCheck;
    if (future) {
      out = { period: p, ledger: l, average: simulate('average').get(p.payday)!, base: simulate('base').get(p.payday)!, projected: simulate('projected').get(p.payday)!, received: cameIn(rec, today) };
    } else {
      const net = rec?.actualNet ?? estFor(p).net;
      const planned = planAt(net);
      const a = actualFor(p, net);
      const projected = a
        ? (() => {
            const billsPaid = a.bills > 0 || a.source === 'you' ? a.bills : planned.bills;
            return {
              net: round2(a.net),
              bills: round2(billsPaid),
              essentials: planned.essentials,
              debt: rec?.split?.debt ?? 0,
              savings: round2(a.savings),
              personal: round2(a.net - billsPaid - planned.essentials - a.savings - (rec?.split?.debt ?? 0)),
            };
          })()
        : planned;
      out = { period: p, ledger: l, average: planAt(avgNetAll), base: planAt(base80For(p)), projected, received: cameIn(rec, today), actualFrom: a?.source ?? null };
    }
    checkCache.set(p.payday, out);
    return out;
  };
  const lookAhead: AppData['lookAhead'] = (month) => {
    const [yy, mm] = month.split('-').map(Number);
    const first = `${month}-01`;
    const lastDay = addDays(`${yy + (mm === 12 ? 1 : 0)}-${String(mm === 12 ? 1 : mm + 1).padStart(2, '0')}-01`, -1);
    let p = periodContaining(settings.pay, addDays(first, -14));
    const out: LookAheadCheck[] = [];
    for (let k = 0; k < 6; k++, p = periodByIndex(settings.pay, p.index + 1)) {
      if (p.payday < first) continue;
      if (p.payday > lastDay) break;
      out.push(checkPlans(p));
    }
    return out;
  };
  // the savings account's next 12 months, from each future check's plan at each pay level (worked out when asked)
  let sfCache: AppData['savingsForecasts'] extends () => infer R ? R : never;
  const savingsForecasts: AppData['savingsForecasts'] = () => {
    if (sfCache) return sfCache;
    const periods = Array.from({ length: 27 }, (_, k) => periodByIndex(settings.pay, upPeriod.index + k));
    const run = (level: 'average' | 'base' | 'projected') => {
      const amounts = periods.map((pp) => round2(checkPlans(pp)[level].savings + theirSavings));
      const usual = round2(amounts.slice(1).reduce((t, x) => t + x, 0) / Math.max(1, amounts.length - 1));
      return forecastGoals({
        ...forecastOpts,
        goals: forecastGoalsList(goals),
        ...(level === 'projected' ? { firstAllocations: plan.allocations, firstAmount: round2(plan.savings + theirSavings) } : {}),
        savingsPerCheck: usual,
        perCheckAt: (k: number) => amounts[k] ?? usual,
        cap: Number.POSITIVE_INFINITY,
        checks: 53,
      });
    };
    sfCache = { average: run('average'), base: run('base'), projected: run('projected') };
    return sfCache;
  };
  // the goal dates come from the same checks as the savings graph (each future check's own plan at your average pay),
  // so a goal can't say it's ready before the graph has the money. Past the year of planned checks, their average.
  const longRun = (gs: Goal[], extra: number) => {
    const amounts = Array.from({ length: 27 }, (_, k) => checkPlans(periodByIndex(settings.pay, upPeriod.index + k)).average.savings + theirSavings);
    const usual = round2(amounts.slice(1).reduce((t, x) => t + x, 0) / Math.max(1, amounts.length - 1));
    return forecastGoals({
      ...forecastOpts,
      goals: forecastGoalsList(gs),
      savingsPerCheck: usual + extra,
      perCheckAt: (k: number) => (amounts[k] ?? usual) + extra,
      cap: Number.POSITIVE_INFINITY,
    });
  };
  const forecast = longRun(goals, 0);
  const goalForecast = forecast.byGoal;
  const forecastWith: AppData['forecastWith'] = (gs, extra) => longRun(gs, extra).byGoal;

  // the next few checks: one that won't leave much, found while there's time
  const tight = tightCheck(
    Array.from({ length: 7 }, (_, k) => {
      const p = periodByIndex(settings.pay, upPeriod.index + k);
      const c = checkPlans(p).projected;
      const due = billsDueBetween(planBills, p.payday, periodByIndex(settings.pay, p.index + 1).payday).sort((a, b) => b.amount - a.amount);
      return {
        payday: p.payday,
        net: c.net,
        bills: c.bills,
        essentials: c.essentials,
        debt: c.debt,
        names: due
          .filter((x) => !isPartnerBill(x.bill))
          .slice(0, 2)
          .map((x) => x.bill.name),
      };
    }),
    settings.budget.personalFloorPct,
  );
  const nextUp = goals
    .filter((g) => !g.archived && !g.completedAt)
    .map((g) => ({ name: g.name, date: goalForecast.get(g.id)?.ready ?? null }))
    .filter((g): g is { name: string; date: string } => !!g.date && g.date > today)
    .sort((x, y) => x.date.localeCompare(y.date))[0];
  const thisMonth = today.slice(0, 7);
  const insights = [
    ...notes,
    ...regularNotes({
      txns,
      bills: planBills,
      goals,
      contributions,
      receipts,
      asOf: today,
      isPaid: (b, due) => billPaid(b, due, txns, today, bills),
      nextGoal: nextUp ?? null,
      tight,
      debt: debts
        ? {
            total: debts.total,
            freeDate: debts.freeDate,
            paidThisMonth: round2(
              debtList
                .flatMap((d) => d.payments ?? [])
                .filter((p) => p.date.startsWith(thisMonth))
                .reduce((x, p) => x + p.amount, 0),
            ),
          }
        : null,
    }),
  ]
    .filter((n) => !dismissed.has(n.id))
    .sort((x, y) => y.priority - x.priority);
  const retire = retireNow(
    store.list('retire').sort((a, b) => a.createdAt - b.createdAt),
    accounts,
    today,
    prevPeriod.payday,
  );

  // this year's paychecks: estimated vs paid vs saved, and a rough tax return from this year's stubs
  const payStats: AppData['payStats'] = (() => {
    const rows = yearChecks
      .map((p) => {
        const period = periodContaining(settings.pay, p.periodStart);
        const saved = actualFor(period, p.actualNet as number)?.savings ?? p.split?.savings ?? 0;
        return { id: p.id, payday: p.payday, estimated: p.estimatedNet, paid: p.actualNet as number, saved, hours: p.stubHours ?? null, fromStub: p.note === 'From pay stub' };
      })
      .sort((a, b) => b.payday.localeCompare(a.payday));
    const tot = (k: 'estimated' | 'paid' | 'saved') => round2(rows.reduce((t, r) => t + r[k], 0));
    const n = rows.length || 1;
    const totals = { estimated: tot('estimated'), paid: tot('paid'), saved: tot('saved') };
    const yr = Number(thisYear);
    const stubs = store.list('paystubs');
    const newestStub = stubs.filter((x) => x.payDate?.startsWith(thisYear)).sort((a, b) => (b.payDate ?? '').localeCompare(a.payDate ?? ''))[0];
    // the checks still to come this year, after the newest stub
    const remaining: { gross: number; federal: number; state: number; pretax: number }[] = [];
    if (newestStub?.payDate) {
      let pp = periodContaining(settings.pay, newestStub.payDate);
      while (pp.payday <= newestStub.payDate) pp = periodByIndex(settings.pay, pp.index + 1);
      for (; pp.payday <= `${thisYear}-12-31`; pp = periodByIndex(settings.pay, pp.index + 1)) {
        const e = estimatePaycheck(pp, settings, rates, workdays, rulesFile, calibration);
        const tax = (k: string) => e.withholding.taxes.find((t) => t.key === k)?.amount ?? 0;
        remaining.push({ gross: e.gross.gross, federal: tax('federal'), state: tax('state'), pretax: e.withholding.preTax.reduce((t, d) => t + d.amount, 0) });
      }
    }
    const taxReturn = estimateReturn({
      year: yr,
      stubs,
      remaining,
      rules: rulesForYear(rulesFile, yr).rules,
      filing: settings.filingStatus,
      state: settings.stateTax.state,
      overtimeDeduction: overtimeDeductionEstimate(otPremiumYtd, annualized, settings, yrRules).deduction,
    });
    return {
      year: yr,
      rows,
      count: rows.length,
      average: { estimated: round2(totals.estimated / n), paid: round2(totals.paid / n), saved: round2(totals.saved / n) },
      totals,
      taxReturn,
    };
  })();

  return {
    payStats,
    lookAhead,
    savingsForecasts,
    goalForecast,
    forecast,
    savingsAvg,
    forecastWith,
    steadyIf,
    waysOut: ways,
    lastBills: lastMoved,
    planFor,
    version,
    today,
    settings,
    rates,
    workdays,
    bills,
    planBills,
    home,
    debtList,
    debts,
    tight,
    retire,
    changes: store.list('changes').sort((a, b) => b.date.localeCompare(a.date)),
    lastPayday: prevPeriod.payday,
    goals,
    contributions,
    txns,
    spend,
    accounts,
    rules,
    imports,
    paychecks,
    market,
    rulesFile,
    calibration,
    upcoming,
    afterUpcoming,
    current,
    essentials,
    plan,
    insights,
    balances,
    saved,
    otPremiumYtd,
    otTaxSaved: ot.taxSaved,
    dismissed,
    links: store.list('links'),
    receipts,
    itemRules: store.list('itemrules'),
    paystubs: store.list('paystubs').sort((a, b) => (b.payDate ?? '').localeCompare(a.payDate ?? '')),
    prices: new Map(store.list('prices').map((p) => [p.id, p])),
    groceries,
    guidelines,
    guidelineChecks,
    goalsAccount: gAcct,
    interestMonthly: interestNextMonth(gAcct?.balance ?? saved, gAcct?.apy),
    reconcile: reconcile(gAcct, saved),
    movesFor,
    coverage: cov,
    advances,
    drives: [...drives].sort((a, b) => b.odometer - a.odometer || b.at - a.at),
    driving,
    inFlight,
    paypalFrom,
    emergency: emergencyStatus(emergency, emergency ? (balances.get(emergency.id) ?? 0) : 0, monthlyBillsTotal(planBills) + essentials.totalMonthly, settings.budget.emergencyMonths),
    pantry: store
      .list('pantry')
      .filter((p) => !p.archived)
      .sort((a, b) => a.name.localeCompare(b.name)),
    // non-staples you used up: the Buy Again list (not ones you've since bought again)
    pantryGone: (() => {
      const live = store.list('pantry').filter((p) => !p.archived);
      return store
        .list('pantry')
        .filter((p) => p.archived && p.goneAt && !live.some((x) => (x.key && x.key === p.key) || x.name.toLowerCase() === p.name.toLowerCase()))
        .sort((a, b) => (b.goneAt ?? '').localeCompare(a.goneAt ?? ''));
    })(),
    shoplist: store.list('shoplist').sort((a, b) => a.addedAt - b.addedAt),
    staples: store.list('staples').sort((a, b) => a.createdAt - b.createdAt),
    gasPrices,
  };
}

/** A top-up already under way: how many of its checks are still to come, from the next payday. */
function topUpPrior(t: Settings['budget']['billsTopUp'], nextPayday: string, pay: Settings['pay']): { perCheck: number; checks: number; base: number } | null {
  if (!t || t.checks <= 0) return null;
  if (t.from > nextPayday) return null; // worked out while a check still to come was being skipped: start over
  // its checks that have already gone by: paydays from its first one up to (not including) the next one
  let done = 0;
  for (let k = 0; k < t.checks + 60; k++) {
    const p = periodByIndex(pay, periodContaining(pay, t.from).index + k).payday;
    if (p >= nextPayday) break;
    if (p >= t.from) done++;
  }
  const left = t.checks - done;
  return left > 0 ? { perCheck: t.perCheck, checks: left, base: t.base } : null;
}
