import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  completeAction,
  fillRecipe,
  prepField,
  saveButton,
  text,
  titleField,
  totalField,
} from '../helpers/recipe-form';
import { seedLanguage, signInViaStorage } from '../helpers/session';
import { seedTileFields } from '../helpers/tiles';
import {
  adminClient,
  assertSupabaseUp,
  createTestUser,
  deleteTestUser,
  insertRecipe,
  makeAdmin,
  uploadTestPhoto,
  type TestUser,
} from '../helpers/supabase-admin';

// T-035 / R-039 (interface, 360 x 640, local Supabase). Texts come from nl.json / fr.json by key.
let author: TestUser;
let other: TestUser;
let boss: TestUser;

test.beforeAll(async () => {
  await assertSupabaseUp();
  author = await createTestUser('incauthor', { displayName: 'Ina Auteur' });
  other = await createTestUser('incother', { displayName: 'Otto Ander' });
  boss = await createTestUser('incboss', { displayName: 'Bea Beheer' });
  await makeAdmin(boss.id);
});

test.afterAll(async () => {
  for (const u of [author, other, boss]) if (u) await deleteTestUser(u);
});

const unique = (label: string) => `${label} ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const LANGS = ['nl', 'fr'] as const;
type Lang = (typeof LANGS)[number];

const bare = (title: string, extra: Record<string, unknown> = {}) =>
  insertRecipe(author.client, { title, steps: [], prep_minutes: null, total_minutes: null, ...extra });

async function open(page: Page, user: TestUser, path: string, lang: Lang = 'nl') {
  await seedLanguage(page, lang);
  await signInViaStorage(page, user.session);
  await page.goto(path);
}

const missing = {
  steps: (lang: Lang) => text('recipe.stepsMissing', lang),
  prep: (lang: Lang) => text('time.prepMissing', lang),
  total: (lang: Lang) => text('time.totalMissing', lang),
  photo: (lang: Lang) => text('photos.none', lang),
};

async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe('crit. 1 and 2: saving without steps and without times', () => {
  test('a new recipe with title, servings and one ingredient only is saved and its detail page opens', async ({ page }) => {
    const title = unique('Kaal');
    await open(page, author, '/nieuw');
    await fillRecipe(page, { title, ingredients: ['Zout'], steps: [], prepMinutes: '', totalMinutes: '' });
    await saveButton(page).click();
    await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    const id = new URL(page.url()).pathname.split('/')[2];
    const stored = await adminClient().from('recipes').select('steps,prep_minutes,total_minutes').eq('id', id).single();
    // Empty is null, never 0.
    expect(stored.data).toEqual({ steps: [], prep_minutes: null, total_minutes: null });
  });

  test('emptying a time in the edit form and saving: the field is empty again on reopening (not "0")', async ({ page }) => {
    const row = await insertRecipe(author.client, { title: unique('Wis tijd'), prep_minutes: 15, total_minutes: 45 });
    await open(page, author, `/recept/${row.id}/bewerken`);
    await expect(prepField(page)).toHaveValue('15');
    await prepField(page).fill('');
    await saveButton(page).click();
    await expect(page).toHaveURL(new RegExp(`/recept/${row.id}$`));
    await page.goto(`/recept/${row.id}/bewerken`);
    await expect(prepField(page)).toHaveValue('');
    await expect(totalField(page)).toHaveValue('45');
    await expect(titleField(page)).toHaveValue(row.title);
  });
});

test.describe('crit. 4: the detail page says what is missing', () => {
  for (const lang of LANGS) {
    test(`${lang}: no steps, no times, no photo: all four texts, no "0 min", no side scroll`, async ({ page }) => {
      const row = await bare(unique('Leeg'));
      await open(page, author, `/recept/${row.id}?tab=bereiding`, lang);
      await expect(page.getByText(missing.steps(lang), { exact: true })).toBeVisible();
      await expect(page.getByText(missing.prep(lang), { exact: true })).toBeVisible();
      await expect(page.getByText(missing.total(lang), { exact: true })).toBeVisible();
      await expect(page.getByText(missing.photo(lang), { exact: true })).toBeVisible();
      await expect(page.getByTestId('recipe-photo-placeholder')).toBeVisible();
      await expect(page.getByText(text('time.minutes', lang, { m: '0' }), { exact: true })).toHaveCount(0);
      await expectNoSideScroll(page);
    });

    test(`${lang}: only the missing time is named; the other time just shows`, async ({ page }) => {
      const onlyTotal = await bare(unique('Alleen totaal'), { steps: ['Roer.'], total_minutes: 30 });
      await open(page, author, `/recept/${onlyTotal.id}`, lang);
      await expect(page.getByText(missing.prep(lang), { exact: true })).toBeVisible();
      await expect(page.getByText(missing.total(lang), { exact: true })).toHaveCount(0);
      await expect(page.getByText(text('time.total', lang), { exact: true })).toBeVisible();
      await expect(page.getByText(text('time.minutes', lang, { m: '30' }), { exact: true })).toBeVisible();
      await expect(page.getByText(missing.steps(lang), { exact: true })).toHaveCount(0);

      const onlyPrep = await bare(unique('Alleen prep'), { steps: ['Roer.'], prep_minutes: 10 });
      await page.goto(`/recept/${onlyPrep.id}`);
      await expect(page.getByText(missing.total(lang), { exact: true })).toBeVisible();
      await expect(page.getByText(missing.prep(lang), { exact: true })).toHaveCount(0);
      await expect(page.getByText(text('time.minutes', lang, { m: '10' }), { exact: true })).toBeVisible();
    });
  }

  test('a filled-in 0 shows "0 min", an empty time never does', async ({ page }) => {
    const zero = await bare(unique('Nul'), { steps: ['Roer.'], prep_minutes: 0, total_minutes: 0 });
    await open(page, author, `/recept/${zero.id}`);
    await expect(page.getByText(text('time.minutes', 'nl', { m: '0' }), { exact: true })).toHaveCount(2);
    await expect(page.getByText(missing.prep('nl'), { exact: true })).toHaveCount(0);

    const empty = await bare(unique('Leeg'), { steps: ['Roer.'] });
    await page.goto(`/recept/${empty.id}`);
    await expect(page.getByText(missing.prep('nl'), { exact: true })).toBeVisible();
    await expect(page.getByText(text('time.minutes', 'nl', { m: '0' }), { exact: true })).toHaveCount(0);
  });

  test('a recipe with steps, both times and a photo shows none of the "missing" texts', async ({ page }) => {
    const id = randomUUID();
    const up = await uploadTestPhoto(author.client, id);
    expect(up.error).toBeNull();
    const row = await insertRecipe(author.client, {
      id,
      title: unique('Compleet'),
      photos: [{ path: up.path, main: true }],
    });
    await open(page, author, `/recept/${row.id}`);
    await expect(page.getByText(missing.steps('nl'), { exact: true })).toHaveCount(0);
    await expect(page.getByText(missing.prep('nl'), { exact: true })).toHaveCount(0);
    await expect(page.getByText(missing.total('nl'), { exact: true })).toHaveCount(0);
    await expect(page.getByText(missing.photo('nl'), { exact: true })).toHaveCount(0);
    await expect(completeAction(page)).toHaveCount(0);
  });
});

test.describe('crit. 5: "Aanvullen" only for the author', () => {
  for (const lang of LANGS) {
    test(`${lang}: the author sees four, each at least 44 px high, and a tap opens the edit form`, async ({ page }) => {
      const row = await bare(unique('Aanvullen'));
      await open(page, author, `/recept/${row.id}?tab=bereiding`, lang);
      const actions = completeAction(page, lang);
      await expect(actions).toHaveCount(4);
      for (let i = 0; i < 4; i++) {
        const box = (await actions.nth(i).boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      await actions.first().click();
      await expect(page).toHaveURL(new RegExp(`/recept/${row.id}/bewerken$`));
      await expect(titleField(page, lang)).toHaveValue(row.title);
    });
  }

  test('another user and an administrator see the texts but no "Aanvullen"', async ({ page }) => {
    const row = await bare(unique('Niet van mij'));
    for (const user of [other, boss]) {
      await open(page, user, `/recept/${row.id}?tab=bereiding`);
      await expect(page.getByText(missing.steps('nl'), { exact: true })).toBeVisible();
      await expect(page.getByText(missing.prep('nl'), { exact: true })).toBeVisible();
      await expect(page.getByText(missing.total('nl'), { exact: true })).toBeVisible();
      await expect(page.getByText(missing.photo('nl'), { exact: true })).toBeVisible();
      await expect(completeAction(page)).toHaveCount(0);
    }
  });
});

test.describe('crit. 7: the overview shows nothing for an empty time', () => {
  // R-036 (T-037): the tile shows only the total time (extra "Totale tijd", chosen in the Profile), never the prep time.
  test('only prep: nothing on the tile; only total: "25 min"; none: nothing, no "0 min" or dash', async ({ page }) => {
    const onlyPrep = await bare(unique('Kaart prep'), { prep_minutes: 10 });
    const onlyTotal = await bare(unique('Kaart totaal'), { total_minutes: 25 });
    const none = await bare(unique('Kaart leeg'));
    await seedTileFields(page, ['total']);
    await open(page, author, '/');
    const card = (title: string) => page.getByRole('listitem').filter({ hasText: title });

    await expect(card(onlyPrep.title)).toBeVisible();
    await expect(card(onlyPrep.title).getByTestId('recipe-total')).toHaveCount(0);
    await expect(card(onlyPrep.title).locator('.recipe-times')).toHaveCount(0);
    await expect(card(onlyPrep.title)).not.toContainText(text('time.minutes', 'nl', { m: '10' }));
    await expect(card(onlyPrep.title)).not.toContainText(/–|—/);

    await expect(card(onlyTotal.title).getByTestId('recipe-total')).toContainText(text('time.minutes', 'nl', { m: '25' }));
    await expect(card(onlyTotal.title).locator('.recipe-times')).toHaveCount(0);

    await expect(card(none.title)).toBeVisible();
    await expect(card(none.title).getByTestId('recipe-total')).toHaveCount(0);
    await expect(card(none.title)).not.toContainText(text('time.minutes', 'nl', { m: '0' }));
  });
});

test.describe('crit. 8: a variant of an incomplete recipe is incomplete too', () => {
  test('making a variant and saving at once gives the three "not filled in" texts', async ({ page }) => {
    const src = await bare(unique('Bron leeg'));
    await open(page, other, `/recept/${src.id}`);
    await page.getByRole('link', { name: text('variant.make'), exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/recept/${src.id}/variant$`));
    await saveButton(page).click();
    await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
    expect(page.url()).not.toContain(src.id);
    await page.getByRole('tab', { name: text('recipe.steps'), exact: true }).click();
    await expect(page.getByText(missing.steps('nl'), { exact: true })).toBeVisible();
    await expect(page.getByText(missing.prep('nl'), { exact: true })).toBeVisible();
    await expect(page.getByText(missing.total('nl'), { exact: true })).toBeVisible();
  });
});
