import { describe, expect, it } from 'vitest';
import { isIsbn, parseOpenLibrary, parseRecipePage } from './cookbook';

describe('cookbook', () => {
  it('tells book barcodes from grocery barcodes', () => {
    expect(isIsbn('9780393635416')).toBe(true);
    expect(isIsbn('9780393635417')).toBe(false); // bad check digit
    expect(isIsbn('041196910145')).toBe(false); // a grocery UPC
    expect(isIsbn('0393635414')).toBe(true);
  });

  it('reads Open Library', () => {
    const t = JSON.stringify({ 'ISBN:9781476753836': { title: 'Salt, Fat, Acid, Heat', authors: [{ name: 'Samin Nosrat' }], cover: { medium: 'https://covers.openlibrary.org/b/id/1-M.jpg' } } });
    expect(parseOpenLibrary('9781476753836', t)).toEqual({ book: 'Salt, Fat, Acid, Heat', author: 'Samin Nosrat', isbn: '9781476753836', cover: 'https://covers.openlibrary.org/b/id/1-M.jpg' });
    expect(parseOpenLibrary('9781476753836', '{}')).toBeNull();
  });

  it('sorts a page with headings into name, ingredients and steps', () => {
    const r = parseRecipePage([
      'CHICKEN AND RICE',
      'Serves 4 · Prep 15 minutes · Cook 40 minutes',
      'Ingredients',
      '2 1b chicken thighs',
      '1½ cups long-grain rice',
      '1 can cream of chicken soup',
      'Salt and pepper',
      'Method',
      '1. Heat the oven to 375°F and grease a',
      '9x13 baking dish.',
      '2. Stir the rice, soup and 2 cups water together in the dish.',
      '3. Lay the chicken on top, season, cover with foil and bake 40 minutes.',
      '112',
    ]);
    expect(r.name).toBe('Chicken and Rice');
    expect(r.servings).toBe(4);
    expect(r.minutes).toBe(55);
    expect(r.page).toBe(112);
    expect(r.ingredients).toEqual(['2 lb chicken thighs', '1½ cups long-grain rice', '1 can cream of chicken soup', 'Salt and pepper']);
    expect(r.steps).toEqual([
      'Heat the oven to 375°F and grease a 9x13 baking dish.',
      'Stir the rice, soup and 2 cups water together in the dish.',
      'Lay the chicken on top, season, cover with foil and bake 40 minutes.',
    ]);
  });

  it('works without headings or numbers', () => {
    const r = parseRecipePage([
      'Weeknight Fried Rice',
      'Makes 2 servings',
      '3 cups cooked rice, cold',
      '2 eggs',
      '1 cup frozen peas and carrots',
      '2 tbsp soy sauce',
      'Heat a large skillet over high heat with a splash of oil. Scramble the eggs and set them aside.',
      'Add the rice and vegetables and fry until hot, about 5 minutes.',
      'Stir in the eggs and soy sauce.',
    ]);
    expect(r.name).toBe('Weeknight Fried Rice');
    expect(r.servings).toBe(2);
    expect(r.ingredients).toHaveLength(4);
    expect(r.steps).toHaveLength(3);
  });
});

import { parseIngredients, shelfName } from './recipes';
describe('ingredient lines → pantry names', () => {
  it('drops amounts, prep words and descriptions', () => {
    expect(shelfName('long-grain rice')).toBe('rice');
    expect(shelfName('boneless chicken thighs')).toBe('chicken thigh');
    expect(shelfName('onion, diced')).toBe('onion');
    expect(parseIngredients('1 cup long-grain rice\n2 lb boneless chicken thighs\n1 can cream of chicken soup\nCheese (optional)').map((i) => i.match[0])).toEqual([
      'rice',
      'chicken thigh',
      'cream of chicken soup',
      'cheese',
    ]);
  });
});
