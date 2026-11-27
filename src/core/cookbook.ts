// Recipes from a cookbook you own: scan the book's barcode (its ISBN) to know which book it is, then photograph a
// page and the text read off it is sorted into a name, ingredients and steps for you to check before saving.
import type { HttpFn } from './market';
import type { CookbookRef } from './types';

/** A book barcode: 13 digits starting 978/979 with a good check digit (or an old 10-digit ISBN). */
export function isIsbn(code: string): boolean {
  const c = code.replace(/[^0-9X]/gi, '').toUpperCase();
  if (/^97[89]\d{10}$/.test(c)) {
    const sum = [...c.slice(0, 12)].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
    return (10 - (sum % 10)) % 10 === Number(c[12]);
  }
  if (/^\d{9}[\dX]$/.test(c)) {
    const sum = [...c].reduce((s, d, i) => s + (d === 'X' ? 10 : Number(d)) * (10 - i), 0);
    return sum % 11 === 0;
  }
  return false;
}

/** Open Library's answer for one ISBN → the book. */
export function parseOpenLibrary(isbn: string, text: string): CookbookRef | null {
  try {
    const j = JSON.parse(text) as Record<string, { title?: string; subtitle?: string; authors?: { name: string }[]; cover?: { medium?: string; large?: string; small?: string } }>;
    const b = j[`ISBN:${isbn}`];
    if (!b?.title) return null;
    return {
      book: b.title.trim(),
      author: b.authors?.map((a) => a.name).join(', ') || null,
      isbn,
      cover: b.cover?.medium ?? b.cover?.large ?? b.cover?.small ?? null,
    };
  } catch {
    return null;
  }
}

/** Which book this barcode is (free, no key). Null when Open Library doesn't know it or can't be reached. */
export async function lookupBook(http: HttpFn, isbn: string): Promise<CookbookRef | null> {
  try {
    const r = await http(`https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(isbn)}&format=json&jscmd=data`);
    return r.status === 200 ? parseOpenLibrary(isbn, r.text) : null;
  } catch {
    return null;
  }
}

export interface PageRecipe {
  name: string;
  servings: number | null;
  minutes: number | null;
  page: number | null;
  ingredients: string[];
  steps: string[];
}

const FRACTIONS = '½⅓⅔¼¾⅛⅜⅝⅞';
const UNIT =
  'cups?|c\\.|tablespoons?|tbsps?\\.?|tbs\\.?|teaspoons?|tsps?\\.?|pounds?|lbs?\\.?|ounces?|oz\\.?|grams?|g|kg|kilograms?|ml|milliliters?|liters?|l|quarts?|qt\\.?|pints?|pt\\.?|gallons?|cans?|jars?|packages?|pkgs?\\.?|sticks?|cloves?|heads?|bunch(?:es)?|pinch(?:es)?|dash(?:es)?|slices?|sprigs?|stalks?|large|medium|small|whole|handful';
const QTY = new RegExp(`^(?:[\\d${FRACTIONS}]+(?:[\\s/.,-]*[\\d${FRACTIONS}]+)*|a|an|one|two|three|four|five|six|eight|ten|twelve|half|a few|several)\\b\\s*(?:${UNIT})?`, 'i');
const ING_HEAD = /^(ingredients?|you(?:'|’)ll need|what you need|for the [a-z ]+:?)\s*:?$/i;
const STEP_HEAD = /^(method|directions?|instructions?|preparation|steps?|to make|how to make( it)?)\s*:?$/i;
const NUMBERED = /^(?:step\s*)?(\d{1,2})[.):]\s+(.+)$/i;
const NOISE = /^(serves|makes|yield|prep|cook|total|active|time|notes?|tip|variation)s?\b/i;

/** Lines of text read off a cookbook page → a recipe draft. Expect to fix a few things: it's a best guess. */
export function parseRecipePage(raw: string[]): PageRecipe {
  const lines = raw
    .map((l) =>
      l
        .replace(/\s+/g, ' ')
        // common misreads: "2 1b" / "2 Ib" for 2 lb, "1/2" read as "1⁄2"
        .replace(/(\d\s*)[1I|]bs?\b/g, (_m: string, n: string) => `${n}lb`)
        .replace(/⁄/g, '/')
        .trim(),
    )
    .filter((l) => l && !/^[^a-z0-9]+$/i.test(l));
  const all = lines.join('\n');
  // times only from the short heading-type lines, not "bake 40 minutes" inside a step
  const meta = lines.filter((l) => l.length < 90 && !NUMBERED.test(l) && /\b(?:prep|cook|total|active)(?:ing)?(?: time)?\s*:?\s*\d/i.test(l)).join('\n');
  const serves = all.match(/\b(?:serves|servings?:?|makes|yield:?)\s*(?:about\s*)?(\d{1,2})/i) ?? all.match(/\b(\d{1,2})\s*servings\b/i);
  let minutes: number | null = null;
  const total = meta.match(/\btotal(?: time)?:?\s*(?:(\d{1,2})\s*(?:hours?|hrs?|h)\b)?\s*(?:(\d{1,3})\s*(?:minutes?|mins?|m)\b)?/i);
  if (total && (total[1] || total[2])) minutes = Number(total[1] ?? 0) * 60 + Number(total[2] ?? 0);
  else {
    // otherwise prep + cook added up
    const times = [...meta.matchAll(/\b(?:prep|cook|active)(?:ing)?(?: time)?:?\s*(?:(\d{1,2})\s*(?:hours?|hrs?)\s*)?(?:(\d{1,3})\s*(?:minutes?|mins?))?/gi)];
    const sum = times.reduce((s, m) => s + Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0), 0);
    if (sum > 0) minutes = sum;
  }
  const pageLine = lines.find((l) => /^(?:page\s*)?\d{1,3}$/i.test(l));
  const page = pageLine ? Number(pageLine.replace(/\D/g, '')) : null;

  const ingredients: string[] = [];
  const steps: string[] = [];
  let mode: 'top' | 'ing' | 'steps' = 'top';
  let name = '';
  const isIngredient = (l: string) => l.length <= 70 && QTY.test(l) && !NUMBERED.test(l) && !/[.!?]$/.test(l.replace(/\b(oz|lb|tsp|tbsp|pkg|qt|pt)\.$/i, ''));
  for (const l of lines) {
    if (pageLine && l === pageLine) continue;
    if (ING_HEAD.test(l)) {
      mode = 'ing';
      continue;
    }
    if (STEP_HEAD.test(l)) {
      mode = 'steps';
      continue;
    }
    if (NOISE.test(l) && l.length < 60) continue;
    const num = l.match(NUMBERED);
    if (num && (mode !== 'ing' || num[2].length > 40)) {
      mode = 'steps';
      steps.push(num[2]);
      continue;
    }
    if (mode !== 'steps' && isIngredient(l)) {
      mode = 'ing';
      ingredients.push(l);
      continue;
    }
    if (mode === 'top') {
      // the name: the first real line, joined with a second one when a long title wraps
      if (!name) name = l;
      else if (name.length < 40 && l.length < 40 && !/[.!?]$/.test(name)) name = `${name} ${l}`;
      continue;
    }
    if (mode === 'ing') {
      // a short line under ingredients with no amount ("Salt and pepper", "Fresh basil, to garnish")
      if (l.length <= 45 && !/[.!?]$/.test(l)) {
        ingredients.push(l);
        continue;
      }
      mode = 'steps';
    }
    // steps: a line that doesn't start a new numbered step carries on the one before (text wraps)
    const prev = steps[steps.length - 1];
    if (prev && !/[.!?:]$/.test(prev)) steps[steps.length - 1] = `${prev} ${l}`;
    else steps.push(l);
  }
  return {
    name: titleish(name),
    servings: serves ? Number(serves[1]) : null,
    minutes,
    page,
    ingredients,
    steps: steps.map((s) => s.replace(/\s+([,.;:])/g, '$1').trim()).filter((s) => s.length > 2),
  };
}

const titleish = (s: string) =>
  s && s === s.toUpperCase()
    ? s
        .toLowerCase()
        .replace(/\b([a-z])/g, (c) => c.toUpperCase())
        .replace(/\b(And|Or|With|Of|The|A|An|In|On)\b/g, (w, _x, i) => (i ? w.toLowerCase() : w))
    : s;
