// Tabs on the recipe detail page (R-034). Pure, so the URL parser and the keyboard logic are testable.

export const RECIPE_TABS = ['ingredienten', 'bereiding', 'reviews'] as const;

export type RecipeTab = (typeof RECIPE_TABS)[number];

/** The tab for a `?tab=` value; anything unknown (also another letter case) gives the first tab. */
export function parseRecipeTab(value: string | null): RecipeTab {
  return RECIPE_TABS.find((tab) => tab === value) ?? 'ingredienten';
}

/** The tab a key moves to: arrows wrap around, Home and End jump. Other keys keep the current tab. */
export function nextTab(current: RecipeTab, key: string): RecipeTab {
  const i = RECIPE_TABS.indexOf(current);
  const n = RECIPE_TABS.length;
  switch (key) {
    case 'ArrowRight':
      return RECIPE_TABS[(i + 1) % n];
    case 'ArrowLeft':
      return RECIPE_TABS[(i + n - 1) % n];
    case 'Home':
      return RECIPE_TABS[0];
    case 'End':
      return RECIPE_TABS[n - 1];
    default:
      return current;
  }
}
