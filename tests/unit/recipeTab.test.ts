import { describe, expect, it } from 'vitest';
import { nextTab, parseRecipeTab, RECIPE_TABS } from '../../src/lib/recipeTab';
import fr from '../../src/i18n/fr.json';
import nl from '../../src/i18n/nl.json';

// T-036 / R-034: pure logic of the recipe tabs (URL value and keyboard). The markup lives in tests/e2e/recipe-tabs.spec.ts.

describe('R-034 crit. 4: parseRecipeTab reads the URL value', () => {
  it('the three known slugs give their own tab', () => {
    expect(parseRecipeTab('ingredienten')).toBe('ingredienten');
    expect(parseRecipeTab('bereiding')).toBe('bereiding');
    expect(parseRecipeTab('reviews')).toBe('reviews');
  });

  it.each([null, '', 'xyz', 'Bereiding', 'REVIEWS', ' reviews', 'reviews ', 'ingredients'])(
    'an unknown value (%j) gives "ingredienten"',
    (value) => {
      expect(parseRecipeTab(value)).toBe('ingredienten');
    },
  );
});

describe('R-034 crit. 1: the tabs have a fixed order', () => {
  it('is Ingrediënten, Bereiding, Reviews', () => {
    expect([...RECIPE_TABS]).toEqual(['ingredienten', 'bereiding', 'reviews']);
  });
});

describe('R-034 crit. 1: nextTab follows the arrow keys with wrap-around', () => {
  it('ArrowRight goes to the next tab and wraps from the last to the first', () => {
    expect(nextTab('ingredienten', 'ArrowRight')).toBe('bereiding');
    expect(nextTab('bereiding', 'ArrowRight')).toBe('reviews');
    expect(nextTab('reviews', 'ArrowRight')).toBe('ingredienten');
  });

  it('ArrowLeft goes to the previous tab and wraps from the first to the last', () => {
    expect(nextTab('reviews', 'ArrowLeft')).toBe('bereiding');
    expect(nextTab('bereiding', 'ArrowLeft')).toBe('ingredienten');
    expect(nextTab('ingredienten', 'ArrowLeft')).toBe('reviews');
  });

  it('Home gives the first tab and End the last, from any tab', () => {
    for (const tab of RECIPE_TABS) {
      expect(nextTab(tab, 'Home')).toBe('ingredienten');
      expect(nextTab(tab, 'End')).toBe('reviews');
    }
  });
});

describe('R-034 crit. 8: new texts exist in nl and fr with the same keys', () => {
  const NL = nl as Record<string, string>;
  const FR = fr as Record<string, string>;
  for (const key of ['recipe.tabs', 'recipe.tabReviews']) {
    it(`${key} is filled in both languages`, () => {
      expect(NL[key]?.trim()).toBeTruthy();
      expect(FR[key]?.trim()).toBeTruthy();
    });
  }

  it('the review tab label carries the count placeholder in both languages', () => {
    expect(NL['recipe.tabReviews']).toContain('{n}');
    expect(FR['recipe.tabReviews']).toContain('{n}');
  });
});
