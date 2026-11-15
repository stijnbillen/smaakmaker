import { expect, test, type Page } from '@playwright/test';
import { ingredientNameFields, quantityFields, text, unitFields } from '../helpers/recipe-form';
import { autoOpenFilters } from '../helpers/overview';
import { sql } from '../helpers/pg';
import { seedLanguage, signInViaStorage } from '../helpers/session';
import { seedMenu } from '../helpers/shopping';
import {
  assertSupabaseUp,
  createTestUser,
  deleteTestUser,
  insertRecipe,
  makeAdmin,
  type TestUser,
} from '../helpers/supabase-admin';

// T-039 / R-040: English names of ingredients, units, tags and equipment on every screen. Local Supabase, 360 x 640.
// Texts come from the key files (nl.json, fr.json, en.json); the catalogue names are the starting list's own.
test.beforeEach(({ page }) => autoOpenFilters(page));

type Lang = 'nl' | 'fr' | 'en';
let user: TestUser;
let boss: TestUser;
const items: Array<{ table: 'ingredients' | 'units'; id: string }> = [];
const recipeIds: string[] = [];
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const rand = () => Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6) || 'abc';
const unique = (label: string) => `${label} ${Date.now()}-${rand()}`;

const keyId = async (table: 'ingredient_keys' | 'unit_keys', key: string) =>
  (await sql<{ id: string }>(`select ${table === 'ingredient_keys' ? 'ingredient_id' : 'unit_id'} as id from public.${table} where key = ${lit(key)}`))[0].id;

test.beforeAll(async () => {
  await assertSupabaseUp();
  user = await createTestUser('enm', { displayName: 'Els English' });
  boss = await createTestUser('enmboss', { displayName: 'Bea Beheer' });
  await makeAdmin(boss.id);
});

test.afterAll(async () => {
  if (recipeIds.length) await sql(`delete from public.recipes where id in (${recipeIds.map(lit).join(',')})`).catch(() => undefined);
  for (const i of items.reverse()) await sql(`delete from public.${i.table} where id = ${lit(i.id)}`).catch(() => undefined);
  for (const u of [user, boss]) if (u) await deleteTestUser(u);
});

async function start(page: Page, lang: Lang, path: string, as: TestUser = user) {
  await seedLanguage(page, lang);
  await signInViaStorage(page, as.session);
  await page.goto(path);
}

/** A recipe with potato, tbsp, tag soup and a stick blender, all from the starting list. */
async function soupRecipe(title: string, extra: Record<string, unknown> = {}) {
  const potato = await keyId('ingredient_keys', 'aardappel');
  const el = await keyId('unit_keys', 'el');
  const row = await insertRecipe(user.client, {
    title,
    ingredients: [{ name: 'aardappel', quantity: 2, unit: 'el', ingredient_id: potato, unit_id: el }],
    dish_tags: ['soep'],
    equipment: ['staafmixer'],
    ...extra,
  });
  recipeIds.push(row.id);
  return row;
}

const group = (page: Page, lang: Lang, key: string) => page.getByRole('group', { name: text(key, lang), exact: true });
const button = (page: Page, lang: Lang, key: string, name: string) => group(page, lang, key).getByRole('button', { name, exact: true });
const tile = (page: Page, title: string) => page.locator('.recipe-list > li').filter({ hasText: title });

test.describe('crit. 3: shown in the language of the reader', () => {
  test('English: potato, tbsp, soup and stick blender on the detail page', async ({ page }) => {
    const row = await soupRecipe(unique('Soup EN'));
    await start(page, 'en', `/recept/${row.id}`);
    const main = page.getByRole('main');
    await expect(main).toContainText('potato');
    await expect(main).toContainText('tbsp');
    await expect(page.getByTestId('recipe-dish-tags')).toContainText('soup');
    await expect(page.getByTestId('recipe-equipment')).toContainText('stick blender');
    await expect(main).not.toContainText('aardappel');
    await expect(page.getByTestId('recipe-dish-tags')).not.toContainText('soep');
  });

  test('English: the same names in the edit form', async ({ page }) => {
    const row = await soupRecipe(unique('Form EN'));
    await start(page, 'en', `/recept/${row.id}/bewerken`);
    await expect(ingredientNameFields(page).first()).toHaveValue('potato');
    await expect(unitFields(page).first()).toHaveValue('tbsp');
    await expect(button(page, 'en', 'tags.dish', 'soup')).toHaveAttribute('aria-pressed', 'true');
    await expect(button(page, 'en', 'form.equipment', 'stick blender')).toHaveAttribute('aria-pressed', 'true');
  });

  test('English: the suggestion list offers "potato" for "pot"', async ({ page }) => {
    await start(page, 'en', '/nieuw');
    await ingredientNameFields(page).first().fill('pota');
    await expect(page.getByRole('option', { name: /potato/ }).first()).toBeVisible();
  });

  test('English: the filters show soup and stick blender', async ({ page }) => {
    await start(page, 'en', '/');
    await expect(button(page, 'en', 'tags.dish', 'soup')).toBeVisible();
    await expect(button(page, 'en', 'filter.equipment', 'stick blender')).toBeVisible();
  });

  // The shopping list converts a volume unit like el to the base unit (ml), so "tbsp" is not shown there;
  // the English unit name itself is covered on the detail page and in the form.
  test('English: the shopping list shows potato, in the base unit ml', async ({ page }) => {
    const me = await createTestUser('enshop', { displayName: 'Wim Winkel' });
    try {
      const row = await soupRecipe(unique('Shop EN'));
      await seedMenu(me.id, [row.id], 4);
      await start(page, 'en', '/weekmenu/boodschappen', me);
      const main = page.getByRole('main');
      await expect(main).toContainText('potato');
      await expect(main).toContainText(text('shopping.unitMl', 'en'));
      await expect(main).not.toContainText('aardappel');
    } finally {
      await deleteTestUser(me);
    }
  });

  test('Dutch and French stay exactly as they are (no English name where a Dutch or French one exists)', async ({ page }) => {
    const row = await soupRecipe(unique('Soup NL FR'));
    await start(page, 'nl', `/recept/${row.id}`);
    let main = page.getByRole('main');
    await expect(main).toContainText('aardappel');
    await expect(page.getByTestId('recipe-dish-tags')).toContainText('soep');
    await expect(page.getByTestId('recipe-equipment')).toContainText('staafmixer');
    await expect(main).not.toContainText('potato');
    await expect(page.getByTestId('recipe-dish-tags')).not.toContainText('soup');

    const frPage = await page.context().newPage();
    await seedLanguage(frPage, 'fr');
    await signInViaStorage(frPage, user.session);
    await frPage.goto(`/recept/${row.id}`);
    main = frPage.getByRole('main');
    await expect(main).toContainText('pomme de terre');
    await expect(frPage.getByTestId('recipe-dish-tags')).toContainText('soupe');
    await expect(frPage.getByTestId('recipe-equipment')).toContainText('mixeur plongeant');
    await expect(main).not.toContainText('potato');
  });
});

test.describe('crit. 7: filtering over languages', () => {
  test('English: tapping "soup" shows the recipe with tag soep, "stick blender" the one with a staafmixer', async ({ page }) => {
    const withBoth = unique('Filter EN both');
    const other = unique('Filter EN other');
    await soupRecipe(withBoth);
    const row = await insertRecipe(user.client, { title: other, dish_tags: ['dessert'], equipment: ['blender'] });
    recipeIds.push(row.id);

    await start(page, 'en', '/');
    await button(page, 'en', 'tags.dish', 'soup').click();
    await expect(tile(page, withBoth)).toHaveCount(1);
    await expect(tile(page, other)).toHaveCount(0);
    await expect(page).toHaveURL(/soort=soep/); // the URL keeps the canonical name
    await button(page, 'en', 'tags.dish', 'soup').click();
    await button(page, 'en', 'filter.equipment', 'stick blender').click();
    await expect(tile(page, withBoth)).toHaveCount(1);
    await expect(tile(page, other)).toHaveCount(0);
    await expect(page).toHaveURL(/gerief=staafmixer/);
  });
});

test.describe('crit. 5: search over three languages', () => {
  const searchFor = async (page: Page, lang: Lang, term: string) => {
    await page.getByLabel(text('search.with', lang), { exact: true }).fill(term);
    await page.getByRole('button', { name: text('search.submit', lang), exact: true }).click();
  };

  test('in Dutch "onion" finds the recipe with ui, and in English "ui" finds it too', async ({ page }) => {
    const ui = await keyId('ingredient_keys', 'ui');
    const title = unique('Ui zoek');
    const row = await insertRecipe(user.client, {
      title,
      ingredients: [{ name: `gele knol ${rand()}`, quantity: 1, unit: 'stuk', ingredient_id: ui }],
    });
    recipeIds.push(row.id);
    await start(page, 'nl', '/');
    await searchFor(page, 'nl', 'onion');
    await expect(tile(page, title)).toHaveCount(1);

    await seedLanguage(page, 'en');
    await page.goto('/');
    await searchFor(page, 'en', 'ui');
    await expect(tile(page, title)).toHaveCount(1);
  });
});

test.describe('crit. 4: items of users', () => {
  test('English: "Yes" at "New ingredient" saves one name that Dutch shows as well', async ({ page }) => {
    const name = `qzvktempeh${rand()}`;
    await start(page, 'en', '/nieuw');
    await ingredientNameFields(page).first().fill(name);
    await quantityFields(page).first().click(); // leaving the field raises the question
    const question = page.getByRole('group', { name: text('form.newIngredientQuestion', 'en', { name }), exact: true });
    await expect(question).toBeVisible();
    await question.getByRole('button', { name: text('form.yes', 'en'), exact: true }).click();
    await expect
      .poll(async () => (await sql(`select 1 from public.ingredients where name_en = ${lit(name)} and name_nl is null and name_fr is null`)).length)
      .toBe(1);
    const id = (await sql<{ id: string }>(`select id from public.ingredients where name_en = ${lit(name)}`))[0].id;
    items.push({ table: 'ingredients', id });

    const row = await insertRecipe(user.client, { title: unique('Terugval'), ingredients: [{ name, quantity: 1, unit: 'stuk', ingredient_id: id }] });
    recipeIds.push(row.id);
    await start(page, 'nl', `/recept/${row.id}`);
    await expect(page.getByRole('main')).toContainText(name);
  });
});

test.describe('crit. 8: administration with the English name', () => {
  const addItem = async (nl: string, en: string | null = null) => {
    const rows = await sql<{ id: string }>(
      `insert into public.ingredients (name_nl, name_en) values (${lit(nl)}, ${en ? lit(en) : 'null'}) returning id`,
    );
    items.push({ table: 'ingredients', id: rows[0].id });
    return rows[0].id;
  };
  const search = (page: Page, lang: Lang) => page.getByRole('searchbox', { name: text('catalogAdmin.search', lang), exact: true });

  for (const lang of ['nl', 'fr', 'en'] as const) {
    test(`the edit panel has the field "${text('catalogAdmin.nameEn', lang)}" and saves the name (${lang})`, async ({ page }) => {
      const nl = `qzvkbeheer${lang}${rand()}`;
      const en = `qzvkenglish${lang}${rand()}`;
      const id = await addItem(nl);
      await start(page, lang, '/databank', boss);
      await search(page, lang).fill(nl);
      await page.getByRole('listitem').filter({ hasText: nl }).first().click();
      const field = page.getByLabel(text('catalogAdmin.nameEn', lang), { exact: true });
      await expect(field).toBeVisible();
      await field.fill(en);
      await page.getByRole('button', { name: text('form.save', lang), exact: true }).click();
      await expect(page.getByRole('listitem').filter({ hasText: en }).first()).toBeVisible();
      expect((await sql<{ name_en: string }>(`select name_en from public.ingredients where id = ${lit(id)}`))[0].name_en).toBe(en);
    });
  }

  test('an English name that belongs to another item shows "Already exists at ..." (en)', async ({ page }) => {
    const otherName = `qzvkbezet${rand()}`;
    const mine = `qzvkmijn${rand()}`;
    await addItem(otherName);
    await addItem(mine);
    await start(page, 'en', '/databank', boss);
    await search(page, 'en').fill(mine);
    await page.getByRole('listitem').filter({ hasText: mine }).first().click();
    await page.getByLabel(text('catalogAdmin.nameEn', 'en'), { exact: true }).fill(otherName);
    await page.getByRole('button', { name: text('form.save', 'en'), exact: true }).click();
    await expect(page.getByText(text('catalogAdmin.exists', 'en', { item: otherName }), { exact: true })).toBeVisible();
  });
});

test.describe('crit. 9: sorted on the shown name', () => {
  test('English: the equipment chips of the filter are in alphabetical order of their English names', async ({ page }) => {
    await start(page, 'en', '/');
    await expect(button(page, 'en', 'filter.equipment', 'stick blender')).toBeVisible();
    const names = (await group(page, 'en', 'filter.equipment').getByRole('button').allInnerTexts()).map((n) => n.trim());
    expect(names.length).toBeGreaterThanOrEqual(10);
    const collator = new Intl.Collator('en-GB', { sensitivity: 'base' });
    expect(names).toEqual([...names].sort(collator.compare));
  });
});
