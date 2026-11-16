import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { text } from '../helpers/recipe-form';
import {
  fieldMessage,
  importLinkField,
  importSubmit,
  importTextField,
  openImportScreen,
  originalTextButton,
  pasteAndImport,
} from '../helpers/recipe-import';
import { recipeIdFromUrl } from '../helpers/photos';
import { seedLanguage, signInViaStorage } from '../helpers/session';
import { fakeFacebookCount, fakeFacebookLink, resetFakeFacebook } from '../helpers/fake-facebook';
import { sql } from '../helpers/pg';
import { assertSupabaseUp, createTestUser, deleteTestUser, type TestUser } from '../helpers/supabase-admin';

// T-041 / R-038 (interface, 360 x 640, local Supabase + local Edge Function + the fake Facebook on port 54399, started
// by playwright.config.ts). Real Facebook is never asked. Texts and element names come from nl/fr/en.json.
const minestrone = readFileSync('tests/fixtures/import-minestrone.txt', 'utf8');
const onionSauce = readFileSync('tests/fixtures/import-onion-sauce.txt', 'utf8');
const plain = (s: string): string => s.replace(/\r\n/g, '\n').trim();
const FUNCTION_PATTERN = '**/functions/v1/import-link';

let user: TestUser;

test.beforeAll(async () => {
  await assertSupabaseUp();
  user = await createTestUser('eilk', { displayName: 'Lien Linkt' });
});

test.afterAll(async () => {
  if (user) await deleteTestUser(user);
});

// Each test starts with an unused allowance and a zeroed fake-server counter.
test.beforeEach(async ({ page }) => {
  await sql(`delete from public.import_fetches where user_id = '${user.id}'`);
  await resetFakeFacebook();
  await signInViaStorage(page, user.session);
});

const attempts = async (): Promise<number> =>
  Number((await sql<{ n: string }>(`select count(*)::text as n from public.import_fetches where user_id = '${user.id}'`))[0].n);

const countMine = async (): Promise<number> => {
  const res = await user.client.from('recipes').select('id', { count: 'exact', head: true }).eq('author_id', user.id);
  expect(res.error).toBeNull();
  return res.count ?? 0;
};

const ingredientItems = (page: Page) => page.locator('ul.ingredient-list > li');
const servingsValue = (page: Page) => page.locator('output.servings-value');

async function storedRecipe(id: string) {
  const res = await user.client.from('recipes').select('*').eq('id', id).single();
  expect(res.error).toBeNull();
  return res.data as Record<string, unknown> & { ingredients: unknown[] };
}

test.describe('crit. 1: only a link', () => {
    test('example 1: the text is fetched and imported like pasted text, Bron is the link, the original text is the fetched text', async ({ page }) => {
      const link = fakeFacebookLink('/minestrone');
      await openImportScreen(page);
      await importLinkField(page).fill(link);
      await importSubmit(page).click();
      await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('This is my Live to 100 Minestrone 💙');
      await expect(servingsValue(page)).toHaveText('4');
      await expect(ingredientItems(page)).toHaveCount(17);
      await expect(page.getByText(text('import.saved'), { exact: true })).toBeVisible();
      await expect(page.getByTestId('recipe-source')).toContainText(link);
      await expect(originalTextButton(page)).toBeVisible();
      const row = await storedRecipe(recipeIdFromUrl(page.url()));
      expect(row.original_text).toBe(plain(minestrone));
      expect(row.source).toBe(link);
      expect(await attempts()).toBe(1);
    });

    test('both fields filled: nothing is fetched (no call, no attempt counted) and the pasted text is used', async ({ page }) => {
      const calls: string[] = [];
      page.on('request', (r) => {
        if (r.url().includes('/functions/v1/import-link')) calls.push(r.url());
      });
      await openImportScreen(page);
      const title = `Geplakt boven link ${Date.now()}`;
      await pasteAndImport(page, `${title}\nIngredients\n1 onion\n2 carrots`, fakeFacebookLink('/minestrone'));
      await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
      expect(calls).toEqual([]);
      expect(await attempts()).toBe(0);
      expect(await fakeFacebookCount()).toBe(0);
    });
});

test.describe('crit. 3: not a Facebook link', () => {
  test('https://example.com/recept: message at the Link field, nothing saved, nothing fetched', async ({ page }) => {
    const calls: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/functions/v1/')) calls.push(r.url());
    });
    const before = await countMine();
    await openImportScreen(page);
    await importLinkField(page).fill('https://example.com/recept');
    await importSubmit(page).click();
    await expect(page.getByText(text('import.linkNotFacebook'), { exact: true })).toBeVisible();
    expect(await fieldMessage(page, importLinkField(page))).toContain(text('import.linkNotFacebook'));
    await expect(importLinkField(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveURL(/\/nieuw\/importeren$/);
    expect(calls).toEqual([]);
    expect(await countMine()).toBe(before);
    expect(await attempts()).toBe(0);
  });
});

test.describe('crit. 6: fetching fails', () => {
  test('a login page: message at the text box, focus there, link kept, nothing saved; pasting then works with the link as Bron', async ({ page }) => {
    const link = fakeFacebookLink('/login');
    const before = await countMine();
    await openImportScreen(page);
    await importLinkField(page).fill(link);
    await importSubmit(page).click();
    await expect(page.getByText(text('import.fetchFailed'), { exact: true })).toBeVisible();
    expect(await fieldMessage(page, importTextField(page))).toContain(text('import.fetchFailed'));
    await expect(importTextField(page)).toBeFocused();
    await expect(importLinkField(page)).toHaveValue(link);
    await expect(importTextField(page)).toHaveValue('');
    expect(await countMine()).toBe(before);
    expect(await attempts()).toBe(1); // a failed attempt counts (crit. 7)

    await importTextField(page).fill(plain(minestrone));
    await importSubmit(page).click();
    await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId('recipe-source')).toContainText(link);
    expect(await attempts()).toBe(1); // pasting fetches nothing
  });

  test('crit. 6 in French: the message is the French one', async ({ page }) => {
    await seedLanguage(page, 'fr');
    await openImportScreen(page, 'fr');
    await importLinkField(page, 'fr').fill(fakeFacebookLink('/error'));
    await importSubmit(page, 'fr').click();
    await expect(page.getByText(text('import.fetchFailed', 'fr'), { exact: true })).toBeVisible();
    expect(await fieldMessage(page, importTextField(page, 'fr'))).toContain(text('import.fetchFailed', 'fr'));
  });

  test('crit. 3 in English: the not-Facebook message is the English one', async ({ page }) => {
    await seedLanguage(page, 'en');
    await openImportScreen(page, 'en');
    await importLinkField(page, 'en').fill('https://example.com/x');
    await importSubmit(page, 'en').click();
    expect(await fieldMessage(page, importLinkField(page, 'en'))).toContain(text('import.linkNotFacebook', 'en'));
  });
});

test.describe('crit. 7: at most 20 attempts per 24 hours', () => {
  test('with 20 attempts used: the message at the Link field, nothing saved, nothing fetched', async ({ page }) => {
    await sql(
      `insert into public.import_fetches (id, user_id, fetched_at)
       select gen_random_uuid(), '${user.id}', now() - interval '1 hour' from generate_series(1, 20)`,
    );
    const before = await countMine();
    await openImportScreen(page);
    await importLinkField(page).fill(fakeFacebookLink('/minestrone'));
    await importSubmit(page).click();
    await expect(page.getByText(text('import.tooManyAttempts'), { exact: true })).toBeVisible();
    expect(await fieldMessage(page, importLinkField(page))).toContain(text('import.tooManyAttempts'));
    expect(await countMine()).toBe(before);
    expect(await fakeFacebookCount()).toBe(0);
    expect(await attempts()).toBe(20);
  });
});

test.describe('crit. 8: link and paste give the same recipe', () => {
  for (const [name, path, fixture] of [
    ['example 1 (minestrone)', '/minestrone', minestrone],
    ['example 2 (onion butter sauce)', '/onion-sauce', onionSauce],
  ] as const) {
    test(`${name}: only the id, Bron and dates differ`, async ({ page }) => {
      await openImportScreen(page);
      await importLinkField(page).fill(fakeFacebookLink(path));
      await importSubmit(page).click();
      await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
      const viaLink = await storedRecipe(recipeIdFromUrl(page.url()));

      await openImportScreen(page);
      await pasteAndImport(page, plain(fixture));
      await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
      const viaPaste = await storedRecipe(recipeIdFromUrl(page.url()));

      expect(viaLink.id).not.toBe(viaPaste.id);
      for (const key of ['title', 'servings', 'ingredients', 'steps', 'original_text', 'prep_minutes', 'total_minutes']) {
        expect(viaLink[key], key).toEqual(viaPaste[key]);
      }
      expect((viaLink.ingredients as unknown[]).length).toBeGreaterThan(0);
    });
  }
});

test.describe('crit. 9: unreachable', () => {
  test.use({ serviceWorkers: 'block' });

  test('the function call is aborted: connection message, link kept, text box unchanged', async ({ page }) => {
    const link = fakeFacebookLink('/minestrone');
    await openImportScreen(page);
    await page.route(FUNCTION_PATTERN, (r) => r.abort());
    await importLinkField(page).fill(link);
    await importSubmit(page).click();
    await expect(page.getByText(text('connection.error'))).toBeVisible();
    await expect(importLinkField(page)).toHaveValue(link);
    await expect(importTextField(page)).toHaveValue('');
    await expect(page).toHaveURL(/\/nieuw\/importeren$/);
  });

  test('the function answers 503 (database unreachable): also the connection message', async ({ page }) => {
    const link = fakeFacebookLink('/minestrone');
    await openImportScreen(page);
    await page.route(FUNCTION_PATTERN, (r) =>
      r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) }),
    );
    await importLinkField(page).fill(link);
    await importSubmit(page).click();
    await expect(page.getByText(text('connection.error'))).toBeVisible();
    await expect(importLinkField(page)).toHaveValue(link);
    await expect(importTextField(page)).toHaveValue('');
  });

  test('"try again" after a lost answer fetches again and then imports', async ({ page }) => {
    const link = fakeFacebookLink('/minestrone');
    await openImportScreen(page);
    let first = true;
    await page.route(FUNCTION_PATTERN, (r) => {
      if (first) {
        first = false;
        return r.abort();
      }
      return r.continue();
    });
    await importLinkField(page).fill(link);
    await importSubmit(page).click();
    await expect(page.getByText(text('connection.error'))).toBeVisible();
    await importSubmit(page).click();
    await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
  });
});

// Crit. 2 and 5 (401, limits) are tested against the function itself in tests/db/import-link.test.ts.
