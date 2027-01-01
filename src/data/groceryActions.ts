import { store } from './store';
import { effectiveGuidelines, effectiveRules } from './useData';
import { getSettings, saveSettings } from './actions';
import { http } from '../platform';
import { uid } from '../core/money';
import { krogerLocations, krogerPrice, krogerToken, type KrogerLocation } from '../core/kroger';
import { analyzeGroceries, sameProduct, searchTerm } from '../core/groceries';
import { deductionsFromStub, stubHours } from '../core/paystub';
import { estimatePaycheck } from '../core/paycheck';
import { computeWithholding } from '../core/tax';
import { rulesForYear } from '../core/taxrules';
import { baseRateOn, periodContaining, withRaise } from '../core/pay';
import { isValidGuidelines } from '../core/guidelines';
import { feedUrls } from '../core/defaults';
import { fetchFeed } from './actions';
import { newerVersion } from '../core/taxrules';
import { krogerStoresOf, normalizeSettings } from '../core/defaults';
import { addDays, today } from '../core/dates';
import { HOLIDAYS, holidaysFor } from '../core/holidays';
import { isCanada } from '../core/canada';
import { afterReceipt } from './pantryActions';
import type { GroceryDept, Paystub, Receipt, ReceiptItem } from '../core/types';

// ---------------- receipts ----------------

/** Save a receipt. restock=false when you'll pick what's still in your kitchen yourself. */
export async function saveReceipt(r: Omit<Receipt, 'id' | 'createdAt'> & { id?: string }, restock = true): Promise<{ restocked: number }> {
  const rec: Receipt = { ...r, id: r.id ?? uid('rc_'), createdAt: Date.now() };
  await store.put('receipts', rec);
  return afterReceipt(rec, null, restock);
}

export const deleteReceipt = (id: string) => store.remove('receipts', id);

/** Remember a department (and friendly name) for an item from now on. */
export async function rememberItem(item: ReceiptItem, dept: GroceryDept, name?: string): Promise<void> {
  await store.put('itemrules', { id: item.key, name: name ?? item.name, dept });
}

// ---------------- King Soopers prices ----------------

export async function findKrogerStores(zip: string): Promise<KrogerLocation[]> {
  const s = getSettings().integrations;
  const token = await krogerToken(http, s.krogerClientId.trim(), s.krogerSecret.trim());
  return krogerLocations(http, token, zip);
}

let pricing = false;
/** Look up King Soopers prices for your usual items (once a day). */
export async function refreshStorePrices(force = false): Promise<{ updated: number; error?: string }> {
  const s = getSettings().integrations;
  const stores = krogerStoresOf(s);
  if (pricing || !s.krogerClientId || !s.krogerSecret || !stores.length) return { updated: 0 };
  const stats = analyzeGroceries(store.list('receipts'), today());
  if (!stats) return { updated: 0 };
  const items = [...stats.usual, ...stats.items.filter((i) => i.trips >= 2)].filter((v, i, a) => a.findIndex((x) => x.key === v.key) === i).slice(0, 20);
  pricing = true;
  try {
    const token = await krogerToken(http, s.krogerClientId.trim(), s.krogerSecret.trim());
    let updated = 0;
    for (const st of stores)
      for (const it of items) {
        const id = `${st.id}|${it.key}`;
        const cur = store.get('prices', id);
        if (!force && cur && Date.now() - cur.fetchedAt < 20 * 3600_000) continue;
        // search for your exact product, and only keep the price if it really is that product
        const p = await krogerPrice(http, token, st.id, searchTerm(it.desc || it.name)).catch(() => null);
        if (!p || (it.desc && !sameProduct(it.desc, p))) {
          if (cur) await store.remove('prices', id);
          continue;
        }
        await store.put('prices', { id, store: st.name, description: p.description, regular: p.regular, promo: p.promo, size: p.size, fetchedAt: Date.now() });
        updated++;
      }
    return { updated };
  } catch (e) {
    return { updated: 0, error: (e as Error).message };
  } finally {
    pricing = false;
  }
}

// ---------------- pay stubs ----------------

export interface ApplyStubOptions {
  applyDeductions: boolean;
  recordPaycheck: boolean;
  updateBaseRate: { rate: number; from: string | null; was: number } | null; // from: a raise starting that day; null: fix the rate itself
}

/** Save a pay stub and use it to make future estimates exact. */
export async function applyPaystub(stub: Omit<Paystub, 'id' | 'createdAt'>, opts: ApplyStubOptions): Promise<string[]> {
  const done: string[] = [];
  await store.put('paystubs', { ...stub, id: uid('ps_'), createdAt: Date.now() });
  if (opts.applyDeductions) {
    const ded = deductionsFromStub(stub);
    if (ded.length) {
      await saveSettings((s) => ({ ...s, deductions: ded }));
      done.push(`Set ${ded.length} paycheck deduction${ded.length === 1 ? '' : 's'} from your stub`);
    }
    // states without detailed tables: use the rate your stub actually shows
    const stateTax = stub.lines.filter((l) => l.kind === 'state').reduce((a, l) => a + l.current, 0);
    const pre = stub.lines.filter((l) => l.kind === 'pretax').reduce((a, l) => a + l.current, 0);
    const cur = normalizeSettings(store.get('settings', 'settings'));
    const modeled = rulesForYear(effectiveRules(), Number((stub.payDate ?? today()).slice(0, 4))).rules.states[cur.stateTax.state]?.type === 'brackets';
    if (!modeled && stub.gross && stateTax > 0 && stub.gross - pre > 0) {
      const rate = Math.round((stateTax / (stub.gross - pre)) * 10000) / 100;
      if (rate > 0 && rate < 15 && rate !== cur.stateTax.customFlatRate) {
        await saveSettings((s) => ({ ...s, stateTax: { ...s.stateTax, customFlatRate: rate, extraWithholding: 0 } }));
        done.push(`Set your state tax to ${rate}%, the rate on your stub`);
      }
    }
  }
  const up = opts.updateBaseRate;
  if (up && up.rate > 0) {
    await saveSettings((s) => {
      const r = up.from ? withRaise({ rate: s.pay.baseRate, rateBefore: s.pay.rateBefore }, up.from, up.was, up.rate) : { rate: up.rate, rateBefore: s.pay.rateBefore };
      return { ...s, pay: { ...s.pay, baseRate: r.rate, rateBefore: r.rateBefore } };
    });
    done.push(`Updated your base rate to $${up.rate.toFixed(2)}`);
  }
  // a stub that pays holiday hours this period tells us which holidays your job pays
  const holLine = stub.hours.find((h) => /HOLIDAY|\bHOL\b/i.test(h.label) && h.amount > 0);
  if (holLine && stub.periodStart && stub.periodEnd) {
    const s0 = normalizeSettings(store.get('settings', 'settings'));
    const canada = isCanada(s0.stateTax.state);
    const found = holidaysFor(canada)
      .filter((h) => {
        for (const y of [Number(stub.periodStart!.slice(0, 4)), Number(stub.periodEnd!.slice(0, 4))]) {
          const d = h.date(y);
          if (d >= addDays(stub.periodStart!, -1) && d <= stub.periodEnd!) return true;
        }
        return false;
      })
      .map((h) => h.id);
    const baseThen = baseRateOn(s0.pay, stub.periodEnd);
    const ratio = holLine.rate && baseThen ? holLine.rate / baseThen : null;
    if (found.length) {
      await saveSettings((s) => ({
        ...s,
        pay: {
          ...s.pay,
          holidayMultiplier: ratio && ratio >= 1.4 && ratio <= 2.6 ? Math.round(ratio * 4) / 4 : s.pay.holidayMultiplier,
          holidays: { ...s.pay.holidays, confirmed: true, ids: [...new Set([...(s.pay.holidays.confirmed ? s.pay.holidays.ids : []), ...found])] },
        },
      }));
      const names = HOLIDAYS.filter((h) => found.includes(h.id))
        .map((h) => h.name)
        .join(' and ');
      done.push(`Learned that your job pays ${names} as a holiday`);
    }
  }
  if (opts.recordPaycheck && stub.net != null) {
    const settings = normalizeSettings(store.get('settings', 'settings'));
    const ref = stub.periodStart ?? stub.payDate ?? today();
    const period = periodContaining(settings.pay, ref);
    const workdays = new Map(store.list('workdays').map((w) => [w.date, w]));
    // re-estimate with the new deductions so the remaining gap is truly unexplained
    const est = estimatePaycheck(period, settings, store.list('rates'), workdays, effectiveRules());
    // taxes and deductions at the stub's own gross, so hours you didn't log don't skew the match
    // that stub's own deductions (a Roth you've since stopped still came out of that check)
    const atStubGross =
      stub.gross != null
        ? computeWithholding(stub.gross, { ...settings, deductions: deductionsFromStub(stub) }, rulesForYear(effectiveRules(), Number(period.payday.slice(0, 4))).rules).net
        : est.withholding.net;
    const prev = store.get('paychecks', period.start);
    await store.put('paychecks', {
      id: period.start,
      periodStart: period.start,
      payday: period.payday,
      // what Pebbles would expect for the hours on this stub (not your usual 80), so the comparison is fair
      estimatedNet: stub.gross != null ? atStubGross : est.net,
      estimatedNetRaw: atStubGross,
      estimatedGross: stub.gross ?? est.gross.gross,
      stubHours: stubHours(stub)?.total ?? null,
      actualNet: stub.net,
      actualGross: stub.gross,
      received: true,
      savingsOverride: prev?.savingsOverride ?? null,
      split: prev?.split ?? null,
      goalAllocations: prev?.goalAllocations ?? [],
      note: 'From pay stub',
    });
    done.push(`Recorded the ${period.payday} paycheck: $${stub.net.toFixed(2)}`);
  }
  return done;
}

// ---------------- guidelines updates ----------------

export async function checkGuidelineUpdates(): Promise<void> {
  const last = (await store.getMeta<number>('lastGuidelinesCheck')) ?? 0;
  if (Date.now() - last < 24 * 3600_000) return;
  try {
    const res = await fetchFeed(feedUrls('guidelines.json'));
    await store.setMeta('lastGuidelinesCheck', Date.now());
    if (!res.ok) return;
    const parsed = JSON.parse(res.text);
    if (isValidGuidelines(parsed) && newerVersion(parsed.version, effectiveGuidelines().version)) {
      await store.put('guidelines', { id: 'current', json: res.text, version: parsed.version, fetchedAt: Date.now() });
    }
  } catch {
    /* offline */
  }
}
