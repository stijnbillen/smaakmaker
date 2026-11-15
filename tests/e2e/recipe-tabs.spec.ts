import { expect, test, type Locator, type Page } from '@playwright/test';
import { completeAction, text } from '../helpers/recipe-form';
import { seedLanguage, signInViaStorage } from '../helpers/session';
import {
  adminClient,
  assertSupabaseUp,
  createTestUser,
  deleteTestUser,
  insertRecipe,
  insertVariant,
  type TestUser,
} from '../helpers/supabase-admin';
import { routes, prepareRoutes } from './routes';

// T-036 / R-034: tabs on the recipe detail page. Local Supabase, viewport 360 x 640.
type Lang = 'nl' | 'fr';
const LANGS = ['nl', 'fr'] as const;
const SLUGS = ['ingredienten', 'bereiding', 'reviews'] as const;
type Slug = (typeof SLUGS)[number];

let author: TestUser;
let other: TestUser;
let third: TestUser;

test.beforeAll(async () => {
  await assertSupabaseUp();
  author = await createTestUser('tabs-auth', { displayName: 'Tina Tab' });
  other = await createTestUser('tabs-other', { displayName: 'Otto Ander' });
  third = await createTestUser('tabs-third', { displayName: 'Thea Derde' });
  await prepareRoutes(author.client);
});

test.afterAll(async () => {
  for (const u of [author, other, third]) if (u) await deleteTestUser(u);
});

const unique = (label: string) => `${label} ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

async function open(page: Page, user: TestUser, path: string, lang: Lang = 'nl') {
  await seedLanguage(page, lang);
  await signInViaStorage(page, user.session);
  await page.goto(path);
}

const tablist = (page: Page, lang: Lang = 'nl') => page.getByRole('tablist', { name: text('recipe.tabs', lang), exact: true });
const labels = (lang: Lang, n: number) => [
  text('recipe.ingredients', lang),
  text('recipe.steps', lang),
  text('recipe.tabReviews', lang, { n: String(n) }),
];
const tab = (page: Page, slug: Slug, lang: Lang = 'nl', n = 0) =>
  page.getByRole('tab', { name: labels(lang, n)[SLUGS.indexOf(slug)], exact: true });
const panel = (page: Page, slug: Slug) => page.locator(`#recipe-panel-${slug}`);
const more = (page: Page, lang: Lang = 'nl') => page.getByRole('button', { name: text('servings.increase', lang), exact: true });
const less = (page: Page, lang: Lang = 'nl') => page.getByRole('button', { name: text('servings.decrease', lang), exact: true });
const shownServings = (page: Page) => page.locator('output[aria-live="polite"]');
const star = (page: Page, n: number) =>
  page.getByRole('radio', { name: text(n === 1 ? 'reviews.star' : 'reviews.stars', 'nl', { n: String(n) }), exact: true });
const bodyField = (page: Page) => page.getByLabel(text('reviews.body'), { exact: true });
const saveBtn = (page: Page) => page.getByRole('button', { name: text('reviews.save'), exact: true });

async function insertReviews(recipeId: string, users: TestUser[]) {
  const res = await adminClient()
    .from('reviews')
    .insert(users.map((u, i) => ({ recipe_id: recipeId, author_id: u.id, rating: 3 + (i % 3), body: null })));
  if (res.error) throw res.error;
}

const full = (title: string, extra: Record<string, unknown> = {}) =>
  insertRecipe(author.client, {
    title,
    servings: 4,
    ingredients: [{ name: 'bloem', quantity: 200, unit: 'g' }, { name: 'ei', quantity: 1 }],
    steps: ['Meng alles.', 'Bak op 180 °C.'],
    ...extra,
  });

test.describe('crit. 1: tablist markup and keyboard', () => {
  test('exactly three tabs in order, "Reviews (0)" without reviews and "Reviews (2)" with two', async ({ page }) => {
    const none = await full(unique('Geen reviews'));
    await open(page, author, `/recept/${none.id}`);
    await expect(tablist(page)).toBeVisible();
    await expect(tablist(page).getByRole('tab')).toHaveCount(3);
    await expect(tablist(page).getByRole('tab')).toHaveText(labels('nl', 0));

    const two = await full(unique('Twee reviews'));
    await insertReviews(two.id, [other, third]);
    await page.goto(`/recept/${two.id}`);
    await expect(tablist(page).getByRole('tab')).toHaveText(labels('nl', 2));
  });

  test('the count follows a placed and a deleted review without reload', async ({ page }) => {
    const row = await full(unique('Telling'));
    await open(page, other, `/recept/${row.id}?tab=reviews`);
    await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));
    await expect(tab(page, 'reviews', 'nl', 0)).toBeVisible();
    await star(page, 4).check();
    await saveBtn(page).click();
    await expect(tab(page, 'reviews', 'nl', 1)).toBeVisible();
    await page.getByRole('button', { name: text('reviews.delete'), exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: text('reviews.delete'), exact: true }).click();
    await expect(tab(page, 'reviews', 'nl', 0)).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
  });

  test('exactly one tab is aria-selected; each tab controls a tabpanel that points back', async ({ page }) => {
    const row = await full(unique('Markup'));
    await open(page, author, `/recept/${row.id}`);
    const tabs = tablist(page).getByRole('tab');
    await expect(tabs).toHaveCount(3);
    await expect(tablist(page).locator('[role=tab][aria-selected="true"]')).toHaveCount(1);
    for (let i = 0; i < 3; i++) {
      const t = tabs.nth(i);
      const controls = await t.getAttribute('aria-controls');
      const id = await t.getAttribute('id');
      expect(controls, `aria-controls of tab ${i}`).toBeTruthy();
      expect(id, `id of tab ${i}`).toBeTruthy();
      const target = page.locator(`[role=tabpanel][id="${controls}"]`);
      await expect(target).toHaveCount(1);
      await expect(target).toHaveAttribute('aria-labelledby', id!);
    }
    await expect(page.locator('[role=tabpanel]')).toHaveCount(3);
  });

  test('servings stepper and times come before the tablist in the page', async ({ page }) => {
    const row = await full(unique('Volgorde'));
    await open(page, author, `/recept/${row.id}`);
    const before = await tablist(page).evaluate((list) => {
      const precedes = (el: Element | null) =>
        el !== null && Boolean(el.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING);
      return {
        servings: precedes(document.querySelector('output[aria-live="polite"]')),
        times: precedes(document.querySelector('.recipe-times-list')),
        title: precedes(document.querySelector('h1')),
      };
    });
    expect(before).toEqual({ servings: true, times: true, title: true });
    await expect(more(page)).toBeVisible();
  });

  test('arrow keys, Home and End move focus and select at once, with wrap-around and roving tabindex', async ({ page }) => {
    const row = await full(unique('Toetsen'));
    await open(page, author, `/recept/${row.id}`);
    const [ing, steps, rev] = [tab(page, 'ingredienten'), tab(page, 'bereiding'), tab(page, 'reviews')];
    await ing.focus();
    await expect(ing).toHaveAttribute('tabindex', '0');
    await expect(steps).toHaveAttribute('tabindex', '-1');
    await expect(rev).toHaveAttribute('tabindex', '-1');

    await page.keyboard.press('ArrowRight');
    await expect(steps).toBeFocused();
    await expect(steps).toHaveAttribute('aria-selected', 'true');
    await expect(steps).toHaveAttribute('tabindex', '0');
    await expect(ing).toHaveAttribute('tabindex', '-1');
    await page.keyboard.press('ArrowRight');
    await expect(rev).toBeFocused();
    await expect(rev).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(ing).toBeFocused();
    await expect(ing).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(rev).toBeFocused();
    await expect(rev).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(steps).toBeFocused();
    await page.keyboard.press('Home');
    await expect(ing).toBeFocused();
    await expect(ing).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('End');
    await expect(rev).toBeFocused();
    await expect(rev).toHaveAttribute('aria-selected', 'true');
    await expect(tablist(page).locator('[role=tab][aria-selected="true"]')).toHaveCount(1);
  });

  test('Tab from the tablist goes to the panel or its first control', async ({ page }) => {
    const row = await full(unique('Tab naar paneel'));
    await open(page, author, `/recept/${row.id}`);
    await tab(page, 'ingredienten').focus();
    await page.keyboard.press('Tab');
    const inPanel = await page.evaluate(() => document.activeElement?.closest('[role=tabpanel]')?.id ?? null);
    expect(inPanel).toBe('recipe-panel-ingredienten');
  });
});

test.describe('crit. 2: default tab and visible panel', () => {
  test('Ingrediënten is selected without a parameter; a tap shows only its own panel', async ({ page }) => {
    const row = await full(unique('Standaard'));
    await open(page, author, `/recept/${row.id}`);
    await expect(tab(page, 'ingredienten')).toHaveAttribute('aria-selected', 'true');
    await expect(panel(page, 'ingredienten')).toBeVisible();
    await expect(panel(page, 'bereiding')).toBeHidden();
    await expect(panel(page, 'reviews')).toBeHidden();

    await tab(page, 'bereiding').click();
    await expect(panel(page, 'bereiding')).toBeVisible();
    await expect(panel(page, 'ingredienten')).toBeHidden();
    await expect(panel(page, 'reviews')).toBeHidden();

    await tab(page, 'reviews').click();
    await expect(panel(page, 'reviews')).toBeVisible();
    await expect(panel(page, 'ingredienten')).toBeHidden();
    await expect(panel(page, 'bereiding')).toBeHidden();
  });
});

test.describe('crit. 3: panel content', () => {
  test('ingredients scale inside the Ingrediënten panel', async ({ page }) => {
    const row = await full(unique('Schaal'));
    await open(page, author, `/recept/${row.id}`);
    const list = panel(page, 'ingredienten').locator('.ingredient-list');
    await expect(list).toContainText('200 g bloem');
    await more(page).click();
    await more(page).click();
    await expect(shownServings(page)).toHaveText('6');
    await expect(list).toContainText('300 g bloem');
    await expect(list).toContainText('1,5 ei');
  });

  test('steps show in the Bereiding panel, in °F when chosen', async ({ page }) => {
    const row = await full(unique('Stappen'));
    await page.addInitScript(() => window.localStorage.setItem('smaakmaker.tempUnit', 'F'));
    await open(page, author, `/recept/${row.id}`);
    await tab(page, 'bereiding').click();
    const steps = panel(page, 'bereiding').locator('.step-list');
    await expect(steps).toContainText('Meng alles.');
    await expect(steps).toContainText('Bak op 356 °F.');
  });

  for (const lang of LANGS) {
    test(`a recipe without steps says it is not filled in, with "Aanvullen" for the author only, ${lang}`, async ({ page }) => {
      const row = await full(unique('Zonder stappen'), { steps: [] });
      await open(page, author, `/recept/${row.id}?tab=bereiding`, lang);
      const p = panel(page, 'bereiding');
      await expect(p.getByText(text('recipe.stepsMissing', lang), { exact: true })).toBeVisible();
      await expect(completeAction(p, lang)).toBeVisible();

      const page2 = await page.context().newPage();
      await seedLanguage(page2, lang);
      await signInViaStorage(page2, other.session);
      await page2.goto(`/recept/${row.id}?tab=bereiding`);
      await expect(page2.getByText(text('recipe.stepsMissing', lang), { exact: true })).toBeVisible();
      await expect(completeAction(page2, lang)).toHaveCount(0);
      await page2.close();
    });
  }

  test('the Reviews panel holds summary, list and the form', async ({ page }) => {
    const row = await full(unique('Reviewpaneel'));
    await insertReviews(row.id, [third]);
    await open(page, other, `/recept/${row.id}?tab=reviews`);
    const p = panel(page, 'reviews');
    await expect(p.getByTestId('rating-summary').first()).toBeVisible();
    await expect(p.getByTestId('review-item')).toHaveCount(1);
    await expect(p.getByRole('button', { name: text('reviews.save'), exact: true })).toBeVisible();
    // The tab is the label: the panel has no "Reviews" heading of its own.
    await expect(p.getByRole('heading', { name: text('reviews.title'), exact: true })).toHaveCount(0);
  });
});

test.describe('crit. 4: the tab is in the URL', () => {
  test('taps write ?tab=…, reload and a direct link keep the tab', async ({ page }) => {
    const row = await full(unique('Url'));
    await open(page, author, `/recept/${row.id}`);
    await tab(page, 'bereiding').click();
    await expect(page).toHaveURL(/[?&]tab=bereiding(&|$)/);
    await tab(page, 'reviews').click();
    await expect(page).toHaveURL(/[?&]tab=reviews(&|$)/);
    await page.reload();
    await expect(tab(page, 'reviews')).toHaveAttribute('aria-selected', 'true');
    await tab(page, 'ingredienten').click();
    await expect(page).toHaveURL(/[?&]tab=ingredienten(&|$)/);

    await page.goto(`/recept/${row.id}?tab=reviews`);
    await expect(tab(page, 'reviews')).toHaveAttribute('aria-selected', 'true');
    await expect(panel(page, 'reviews')).toBeVisible();
  });

  test('"back" from a variant link returns to the same tab', async ({ page }) => {
    const src = await full(unique('Bron tab'));
    const variant = await insertVariant(author.client, src.id, { title: unique('Variant tab') });
    await open(page, author, `/recept/${src.id}?tab=bereiding`);
    await page.locator('.variant-list').first().getByRole('link', { name: variant.title, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/recept/${variant.id}`));
    await expect(page.getByRole('heading', { level: 1, name: variant.title })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: src.title })).toBeVisible();
    await expect(tab(page, 'bereiding')).toHaveAttribute('aria-selected', 'true');
  });

  test('"back" from the source link of a variant returns to the same tab', async ({ page }) => {
    const src = await full(unique('Bron link'));
    const variant = await insertVariant(author.client, src.id, { title: unique('Variant link') });
    await open(page, author, `/recept/${variant.id}?tab=reviews`);
    await page.locator('.variant-source').getByRole('link', { name: src.title, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: src.title })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: variant.title })).toBeVisible();
    await expect(page.getByRole('tab', { selected: true })).toContainText('(');
  });

  for (const value of ['xyz', '', 'Bereiding']) {
    test(`?tab=${value || '(empty)'} selects Ingrediënten without an error`, async ({ page }) => {
      const row = await full(unique('Onbekend'));
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await open(page, author, `/recept/${row.id}?tab=${value}`);
      await expect(tab(page, 'ingredienten')).toHaveAttribute('aria-selected', 'true');
      await expect(panel(page, 'ingredienten')).toBeVisible();
      await expect(page.getByRole('heading', { level: 1, name: row.title })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
});

test.describe('crit. 5: switching loses nothing', () => {
  test('servings stay at 6 after Bereiding and back', async ({ page }) => {
    const row = await full(unique('Porties blijven'));
    await open(page, author, `/recept/${row.id}`);
    await more(page).click();
    await more(page).click();
    await expect(shownServings(page)).toHaveText('6');
    await tab(page, 'bereiding').click();
    await expect(shownServings(page)).toHaveText('6');
    await tab(page, 'ingredienten').click();
    await expect(shownServings(page)).toHaveText('6');
    await expect(panel(page, 'ingredienten').locator('.ingredient-list')).toContainText('300 g bloem');
  });

  test('a typed review (stars and text) survives a round trip over another tab', async ({ page }) => {
    const row = await full(unique('Formulier blijft'));
    await open(page, other, `/recept/${row.id}?tab=reviews`);
    await star(page, 4).check();
    await bodyField(page).fill('Half getypt');
    await tab(page, 'ingredienten', 'nl', 0).click();
    await tab(page, 'reviews', 'nl', 0).click();
    await expect(star(page, 4)).toBeChecked();
    await expect(bodyField(page)).toHaveValue('Half getypt');
  });

  test('a review in edit mode keeps its changed text over a round trip', async ({ page }) => {
    const row = await full(unique('Bewerk blijft'));
    await insertReviews(row.id, [other]);
    await open(page, other, `/recept/${row.id}?tab=reviews`);
    await page.getByRole('button', { name: text('reviews.edit'), exact: true }).click();
    await bodyField(page).fill('Aangepast maar niet bewaard');
    await tab(page, 'bereiding', 'nl', 1).click();
    await tab(page, 'reviews', 'nl', 1).click();
    await expect(bodyField(page)).toHaveValue('Aangepast maar niet bewaard');
  });

  // Optional extra check from the brief: switching tabs fetches nothing.
  test('switching tabs sends no new reviews or recipe request', async ({ page }) => {
    const row = await full(unique('Geen verzoeken'));
    await open(page, author, `/recept/${row.id}`);
    await expect(tab(page, 'reviews')).toBeVisible();
    await page.waitForLoadState('networkidle');
    const requests: string[] = [];
    page.on('request', (r) => {
      if (/\/rest\/v1\/(reviews|recipes)/.test(r.url())) requests.push(r.url());
    });
    await tab(page, 'bereiding').click();
    await tab(page, 'reviews').click();
    await tab(page, 'ingredienten').click();
    await page.waitForLoadState('networkidle');
    expect(requests).toEqual([]);
  });
});

test.describe('crit. 6: everything else stays outside the tabs', () => {
  test('tags, equipment, source, note, variants and buttons show on every tab and are not in a tabpanel', async ({ page }) => {
    const src = await full(unique('Buiten tabs'), {
      dish_tags: ['soep'],
      trait_tags: ['snel'],
      equipment: ['pan'],
      source: 'Oma',
      note: 'Met brood',
    });
    await insertVariant(author.client, src.id, { title: unique('Kind') });
    await open(page, author, `/recept/${src.id}`);

    const outside = [
      page.getByTestId('recipe-dish-tags'),
      page.getByTestId('recipe-trait-tags'),
      page.getByTestId('recipe-equipment'),
      page.getByTestId('recipe-source'),
      page.getByTestId('recipe-note'),
      page.locator('.variant-list').first(),
      page.getByRole('button', { name: text('favorites.add'), exact: true }),
      page.getByRole('button', { name: text('weekMenu.add'), exact: true }),
      page.getByRole('link', { name: text('variant.make'), exact: true }),
      page.getByRole('link', { name: text('recipe.edit'), exact: true }),
      page.getByRole('button', { name: text('recipe.delete'), exact: true }),
    ];
    for (const slug of SLUGS) {
      await tab(page, slug, 'nl', 0).click();
      for (const [i, el] of outside.entries()) await expect(el, `element ${i} on tab ${slug}`).toBeVisible();
    }
    for (const [i, el] of outside.entries()) {
      await expect(el.locator('xpath=ancestor-or-self::*[@role="tabpanel"]'), `element ${i} outside tabpanel`).toHaveCount(0);
    }
  });
});

test.describe('crit. 7: layout at 360 px', () => {
  async function expectFit(page: Page, lang: Lang, n: number) {
    const tabs = tablist(page, lang).getByRole('tab');
    await expect(tabs).toHaveCount(3);
    const boxes = [];
    for (let i = 0; i < 3; i++) {
      const t: Locator = tabs.nth(i);
      const box = (await t.boundingBox())!;
      expect(box.height, `height of tab ${i}`).toBeGreaterThanOrEqual(44);
      boxes.push(box);
      const fits = await t.evaluate((el) => el.scrollWidth <= el.clientWidth);
      expect(fits, `label of tab ${i} is cut off`).toBe(true);
      expect(((await t.textContent()) ?? '').includes('…')).toBe(false);
    }
    expect(new Set(boxes.map((b) => Math.round(b.y))).size, 'one row').toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await expect(tabs).toHaveText(labels(lang, n));
  }

  for (const lang of LANGS) {
    test(`three tabs of at least 44 px in one row without side scroll, ${lang}`, async ({ page }) => {
      const row = await full(unique('Breedte'));
      await open(page, author, `/recept/${row.id}`, lang);
      await expectFit(page, lang, 0);
    });
  }

  test.describe('a long label with 12 reviews', () => {
    const extra: TestUser[] = [];
    test.beforeAll(async () => {
      for (let i = 0; i < 11; i++) extra.push(await createTestUser(`tabs-r${i}`, { displayName: `Lezer ${i}` }));
    });
    test.afterAll(async () => {
      for (const u of extra) await deleteTestUser(u);
    });

    for (const lang of LANGS) {
      test(`still fits, ${lang}`, async ({ page }) => {
        const row = await full(unique('Twaalf'));
        await insertReviews(row.id, [author, ...extra]);
        await open(page, other, `/recept/${row.id}`, lang);
        await expectFit(page, lang, 12);
      });
    }
  });

  test('the detail route is part of the central route list (layout and tap-target tests cover it)', () => {
    expect(routes.some((r) => r.path.startsWith('/recept/') && !r.path.endsWith('/bewerken') && !r.path.endsWith('/variant'))).toBe(true);
  });
});
