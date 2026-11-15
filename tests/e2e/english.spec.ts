import { expect, test, type Page } from '@playwright/test';
import en from '../../src/i18n/en.json' with { type: 'json' };
import nl from '../../src/i18n/nl.json' with { type: 'json' };
import { filtersButton } from '../helpers/overview';
import { seedLanguage, signInForRoute, signInViaStorage } from '../helpers/session';
import {
  adminClient,
  assertSupabaseUp,
  createTestUser,
  deleteTestUser,
  insertRecipe,
  makeAdmin,
  type TestUser,
} from '../helpers/supabase-admin';
import { prepareRoutes, routes } from './routes';

// T-038 / R-035 crit. 4, 5, 7 and 9: one round over every screen in English. The interface tests do not run
// in English as a whole suite; this is the single English pass (decision in docs/beslissingen.md).
// Local Supabase, viewport 360 x 640.
const EN = en as Record<string, string>;
const NL = nl as Record<string, string>;

let user: TestUser;
let unnamed: TestUser;
let admin: TestUser;
let reviewer: TestUser;
let recipeId: string;

const TITLE = 'Stoofvlees met frietjes';
// Everything the seeded users wrote; shown as written, so excluded from the Dutch-leftover scan.
const USER_TEXTS = [TITLE, 'Boter', 'Bak de ui', 'Kookboek van oma', 'Laat een nacht rusten', 'Heel lekker'];

test.beforeAll(async () => {
  await assertSupabaseUp();
  user = await createTestUser('en', { displayName: 'Els' });
  unnamed = await createTestUser('ennn', { displayName: null });
  admin = await createTestUser('enadm');
  await makeAdmin(admin.id);
  reviewer = await createTestUser('enrev', { displayName: 'Jan' });
  await prepareRoutes(user.client); // recipe for the :id routes
  const recipe = await insertRecipe(user.client, {
    title: TITLE,
    ingredients: [{ name: 'Boter', quantity: 0.25, unit: 'kg' }],
    steps: ['Bak de ui'],
    prep_minutes: 15,
    total_minutes: 90,
    servings: 4,
    source: 'Kookboek van oma',
    note: 'Laat een nacht rusten',
  });
  recipeId = recipe.id;
  const review = await adminClient()
    .from('reviews')
    .insert({ recipe_id: recipeId, author_id: reviewer.id, rating: 5, body: 'Heel lekker' });
  if (review.error) throw review.error;
});

test.afterAll(async () => {
  for (const u of [user, unnamed, admin, reviewer]) if (u) await deleteTestUser(u);
});

/** Dutch texts of nl.json that differ from the English text of the same key, as whole-string patterns. */
const dutchPatterns = Object.entries(NL)
  .filter(([key, value]) => EN[key] !== value)
  .map(([key, value]) => ({ key, literal: value.replace(/\{\w+\}/g, '').replace(/[^\p{L}]/gu, ''), value }))
  .filter(({ literal }) => literal.length >= 3) // a bare placeholder or symbol would match everything
  .map(({ key, value }) => ({
    key,
    re: new RegExp(`^${value.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '.+?')}$`),
  }));
const englishValues = new Set(Object.values(EN));

/** Every visible text node and every aria-label, placeholder, title and alt of visible elements. */
async function visibleStrings(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const seen = (el: Element | null) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(parent.tagName) || !seen(parent)) continue;
      const text = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (text) out.push(text);
    }
    for (const el of Array.from(document.querySelectorAll('[aria-label], [placeholder], [title], [alt]'))) {
      if (!seen(el)) continue;
      for (const attr of ['aria-label', 'placeholder', 'title', 'alt']) {
        const v = el.getAttribute(attr)?.replace(/\s+/g, ' ').trim();
        if (v) out.push(v);
      }
    }
    return out;
  });
}

/** Strings on the page that are the Dutch text of a key whose English text differs. */
async function dutchLeftovers(page: Page): Promise<string[]> {
  const strings = await visibleStrings(page);
  expect(strings.length, 'the page shows some text').toBeGreaterThan(0);
  return [...new Set(strings)]
    .filter((s) => !englishValues.has(s))
    // R-035 crit. 9: text users wrote is not interface text, so it is never a leftover.
    .filter((s) => !USER_TEXTS.some((u) => s.includes(u)))
    .flatMap((s) => {
      const hit = dutchPatterns.find((p) => p.re.test(s));
      return hit ? [`${hit.key}: "${s}"`] : [];
    });
}

async function openInEnglish(page: Page, path: string, as: 'full' | 'admin' | 'none' | 'unnamed' = 'full') {
  await seedLanguage(page, 'en');
  await signInForRoute(page, as, { full: user.session, unnamed: unnamed.session, admin: admin.session });
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
}

// The check itself must be able to fail: the same screen in Dutch has leftovers.
test('the scan finds Dutch texts on a Dutch page (negative control)', async ({ page }) => {
  await seedLanguage(page, 'nl');
  await page.goto('/aanmelden');
  await page.waitForLoadState('networkidle');
  expect((await dutchLeftovers(page)).length).toBeGreaterThan(0);
});

test.describe('every screen in English (R-035 crit. 4)', () => {
  for (const route of routes) {
    test(`screen ${route.name} has no Dutch interface text`, async ({ page }) => {
      await openInEnglish(page, route.path, route.auth);
      expect(await dutchLeftovers(page)).toEqual([]);
    });
  }

  test('overview with the filters open', async ({ page }) => {
    await openInEnglish(page, '/');
    await filtersButton(page).click();
    await expect(page.locator('#overview-filters')).toBeVisible();
    expect(await dutchLeftovers(page)).toEqual([]);
  });

  for (const tab of ['ingredienten', 'bereiding', 'reviews']) {
    test(`recipe detail, tab ${tab}`, async ({ page }) => {
      await openInEnglish(page, `/recept/${recipeId}?tab=${tab}`);
      await expect(page.getByRole('tablist', { name: EN['recipe.tabs'], exact: true })).toBeVisible();
      expect(await dutchLeftovers(page)).toEqual([]);
    });
  }

  test('the confirmation question for deleting a recipe is English', async ({ page }) => {
    await openInEnglish(page, `/recept/${recipeId}`);
    await page.getByRole('button', { name: EN['recipe.delete'], exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(EN['recipe.deleteQuestion']);
    expect(await dutchLeftovers(page)).toEqual([]);
  });

  test('an error message (form without a title) is English', async ({ page }) => {
    await openInEnglish(page, '/nieuw');
    await page.getByRole('button', { name: EN['form.save'], exact: true }).click();
    await expect(page.getByText(EN['form.titleInvalid'], { exact: true })).toBeVisible();
    expect(await dutchLeftovers(page)).toEqual([]);
  });
});

// R-035 crit. 5: English number and time notation on a real screen.
test('quantity 0.25 and total time 90 show as "0.25" and "1 h 30 min" in English (crit. 5)', async ({ page }) => {
  await openInEnglish(page, `/recept/${recipeId}`);
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
  await expect(page.getByText('1 h 30 min').first()).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Boter' }).first()).toContainText('0.25');
  await expect(page.getByRole('listitem').filter({ hasText: 'Boter' }).first()).not.toContainText('0,25');
});

test('the same recipe in Dutch keeps "0,25" and "1 u 30 min" (crit. 7)', async ({ page }) => {
  await seedLanguage(page, 'nl');
  await signInViaStorage(page, user.session);
  await page.goto(`/recept/${recipeId}`);
  await expect(page.getByText('1 u 30 min').first()).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Boter' }).first()).toContainText('0,25');
});

// R-035 crit. 9: what users wrote is not translated.
test('titles, steps, source, note, review text and display names stay as written (crit. 9)', async ({ page }) => {
  await openInEnglish(page, `/recept/${recipeId}`);
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
  await expect(page.getByText('Kookboek van oma')).toBeVisible();
  await expect(page.getByText('Laat een nacht rusten')).toBeVisible();
  await expect(page.getByText('Boter').first()).toBeVisible(); // catalogue-style name: Dutch until R-040

  await page.getByRole('tab', { name: EN['recipe.steps'], exact: true }).click();
  await expect(page.getByText('Bak de ui')).toBeVisible();

  await page.getByRole('tab', { name: EN['recipe.tabReviews'].replace('{n}', '1'), exact: true }).click();
  await expect(page.getByText('Heel lekker')).toBeVisible();
  // The name is shown inside the meta line ("{name} · {date}"), not as a separate text.
  await expect(page.getByText('Jan').first()).toBeVisible();
});
