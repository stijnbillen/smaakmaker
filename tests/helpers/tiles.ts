// Test-only: the recipe tiles of the overview and Favorites (T-037 / R-036).
import type { Locator, Page } from '@playwright/test';

export type TileField = 'rating' | 'total' | 'author' | 'favorite';
export const ALL_TILE_FIELDS: TileField[] = ['rating', 'total', 'author', 'favorite'];

/** Same key as src/lib/tileFields.ts; the choice lives on the device only. */
export const TILE_FIELDS_KEY = 'smaakmaker.tileFields';

/** Chooses the extras on the tiles before the app starts. Nothing seeded = the default (none). */
export async function seedTileFields(page: Page, fields: TileField[]): Promise<void> {
  await page.addInitScript(([k, v]) => window.localStorage.setItem(k, v), [TILE_FIELDS_KEY, JSON.stringify(fields)] as [string, string]);
}

/** All tiles of the list. */
export const tiles = (page: Page): Locator => page.locator('ul.recipe-list > li.recipe-card');

/** The tile of the recipe with this title (titles in tests carry a unique suffix). */
export const tile = (page: Page, title: string): Locator => tiles(page).filter({ hasText: title });

/** The link that opens the recipe: the tap target of a tile. */
export const tileLink = (tileLocator: Locator): Locator => tileLocator.getByRole('link');

/** The square frame around the photo or the placeholder. */
export const tilePhoto = (tileLocator: Locator): Locator => tileLocator.locator('.recipe-photo');

/** The heart button (name "Favoriet maken" / "Favoriet verwijderen", or the French pair) inside a scope. */
export const heart = (scope: Page | Locator): Locator => scope.locator('button.favorite-button');

/** Box of a locator, failing the test when it is not on screen. */
export async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await locator.boundingBox();
  if (!b) throw new Error('element has no box');
  return b;
}

/** The page does not scroll sideways. */
export const scrollWidth = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth);
