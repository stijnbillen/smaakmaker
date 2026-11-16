import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { isRecipePost, saveButton, text, titleField } from '../helpers/recipe-form';
import {
  fieldMessage,
  importLinkField,
  importOpen,
  importSubmit,
  importTextField,
  openImportScreen,
  originalTextButton,
  pasteAndImport,
  smallRecipeText,
  stem,
} from '../helpers/recipe-import';
import { recipeIdFromUrl } from '../helpers/photos';
import { seedLanguage, signInViaStorage, supabaseRoutePattern } from '../helpers/session';
import { assertSupabaseUp, createTestUser, deleteTestUser, insertRecipe, insertVariant, type TestUser } from '../helpers/supabase-admin';

// T-040 / R-037 (interface, 360 x 640, local Supabase). The reader itself is tested in tests/unit/importText.test.ts;
// here only what a user sees. Texts and element names come from nl.json / fr.json / en.json through the helpers.
const minestrone = readFileSync('tests/fixtures/import-minestrone.txt', 'utf8');
const onionSauce = readFileSync('tests/fixtures/import-onion-sauce.txt', 'utf8');
const RUN = Date.now();

let user: TestUser;
let other: TestUser;

test.beforeAll(async () => {
  await assertSupabaseUp();
  user = await createTestUser('eimp', { displayName: 'Ina Importeur' });
  other = await createTestUser('eimq', { displayName: 'Olaf Ander' });
});

test.afterAll(async () => {
  for (const u of [user, other]) if (u) await deleteTestUser(u);
});

test.beforeEach(async ({ page }) => {
  await signInViaStorage(page, user.session);
});

const countMine = async (): Promise<number> => {
  const res = await user.client.from('recipes').select('id', { count: 'exact', head: true }).eq('author_id', user.id);
  expect(res.error).toBeNull();
  return res.count ?? 0;
};

const ingredientItems = (page: Page) => page.locator('ul.ingredient-list > li');
const servingsValue = (page: Page) => page.locator('output.servings-value');
const sourceBox = (page: Page) => page.getByTestId('recipe-source');

async function importAndLand(page: Page, pasted: string, link?: string): Promise<string> {
  await openImportScreen(page);
  await pasteAndImport(page, pasted, link);
  await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
  return recipeIdFromUrl(page.url());
}

async function storedRecipe(id: string) {
  const res = await user.client.from('recipes').select('*').eq('id', id).single();
  expect(res.error).toBeNull();
  return res.data as Record<string, unknown> & {
    ingredients: Array<{ name: string; quantity?: number; unit?: string; unit_id?: string; ingredient_id?: string }>;
  };
}

async function unitId(nlName: string): Promise<string> {
  const res = await user.client.from('units').select('id').eq('name_nl', nlName).single();
  expect(res.error).toBeNull();
  return res.data!.id as string;
}

test.describe('crit. 1: button and screen', () => {
  test('/nieuw shows "Importeren" (tap target >= 44 px); a tap opens the screen with link, text box and button', async ({ page }) => {
    await page.goto('/nieuw');
    const open = importOpen(page);
    await expect(open).toBeVisible();
    const box = await open.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await open.click();
    await expect(importLinkField(page)).toBeVisible();
    await expect(importTextField(page)).toBeVisible();
    await expect(importSubmit(page)).toBeVisible();
  });

  test('the screen has no horizontal scroll at 360 px', async ({ page }) => {
    await openImportScreen(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('10.001 characters: message at the text box, nothing saved, no request', async ({ page }) => {
    const posts: string[] = [];
    page.on('request', (r) => {
      if (isRecipePost(r)) posts.push(r.url());
    });
    const before = await countMine();
    await openImportScreen(page);
    // No maxlength: a pasted text must not be cut silently, otherwise the message could never show.
    await expect(importTextField(page)).not.toHaveAttribute('maxlength', /.*/);
    await pasteAndImport(page, `${smallRecipeText('Te lang')}\n\n${'x'.repeat(10_001 - smallRecipeText('Te lang').length - 2)}`);
    expect(await fieldMessage(page, importTextField(page))).toContain(stem('import.textTooLong'));
    await expect(page).toHaveURL(/\/nieuw\/importeren$/);
    expect(posts).toEqual([]);
    expect(await countMine()).toBe(before);
  });

  test('exactly 10.000 characters: no message, the recipe is saved', async ({ page }) => {
    const head = `${smallRecipeText(`Op de grens ${RUN}`)}\n\n`;
    const pasted = head + 'x'.repeat(10_000 - head.length);
    expect(pasted).toHaveLength(10_000);
    await openImportScreen(page);
    await pasteAndImport(page, pasted);
    await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
  });

  test('10.000 emoji count as 10.000 characters (code points, not UTF-16 units)', async ({ page }) => {
    const head = `${smallRecipeText(`Emoji grens ${RUN}`)}\n\n`;
    const pasted = head + '🍅'.repeat(10_000 - Array.from(head).length);
    expect(Array.from(pasted)).toHaveLength(10_000);
    await openImportScreen(page);
    await pasteAndImport(page, pasted);
    await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
  });
});

test.describe('crit. 2: an empty text box', () => {
  test('only spaces and no link: message at the text box, nothing saved, page stays', async ({ page }) => {
    const posts: string[] = [];
    page.on('request', (r) => {
      if (isRecipePost(r)) posts.push(r.url());
    });
    const before = await countMine();
    await openImportScreen(page);
    await pasteAndImport(page, '   \n  \t ');
    expect(await fieldMessage(page, importTextField(page))).toContain(stem('import.textEmpty'));
    await expect(page).toHaveURL(/\/nieuw\/importeren$/);
    expect(posts).toEqual([]);
    expect(await countMine()).toBe(before);
  });

  test('only a link (the place where R-038 hooks in): no recipe is made from nothing', async ({ page }) => {
    const before = await countMine();
    await openImportScreen(page);
    await pasteAndImport(page, '', 'https://example.com/recept');
    await page.waitForTimeout(750);
    expect(await countMine()).toBe(before);
  });
});

test.describe('crit. 4: example 1 (minestrone)', () => {
  test('saves it: title, 4 servings, 17 lines, and "el" for the olive oil', async ({ page }) => {
    await importAndLand(page, minestrone);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('This is my Live to 100 Minestrone 💙');
    await expect(servingsValue(page)).toHaveText('4');
    await expect(ingredientItems(page)).toHaveCount(17);
    await expect(ingredientItems(page).filter({ hasText: /^2\s*el\b/ })).toHaveCount(1);
  });
});

test.describe('crit. 5: example 2 (onion butter sauce)', () => {
  test('nl: "8 el", "1 kop" and "2 kop"; stored with servings 1, no steps, no times, unit ids of el and kop', async ({ page }) => {
    const id = await importAndLand(page, onionSauce);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('How to make a caramelized onion butter sauce 🧅');
    await expect(ingredientItems(page)).toHaveCount(6);
    await expect(ingredientItems(page).filter({ hasText: /^8\s*el\b/ })).toHaveCount(1);
    await expect(ingredientItems(page).filter({ hasText: /^1\s*kop\b/ })).toHaveCount(1);
    await expect(ingredientItems(page).filter({ hasText: /^2\s*kop\b/ })).toHaveCount(1);

    const row = await storedRecipe(id);
    expect(row.servings).toBe(1);
    expect(row.steps).toEqual([]);
    expect(row.prep_minutes).toBeNull();
    expect(row.total_minutes).toBeNull();
    const el = await unitId('el');
    const kop = await unitId('kop');
    expect(row.ingredients.find((i) => i.quantity === 8)?.unit_id).toBe(el);
    expect(row.ingredients.find((i) => i.quantity === 1 && i.unit_id)?.unit_id).toBe(kop);
    expect(row.ingredients.find((i) => i.quantity === 2)?.unit_id).toBe(kop);
  });

  test('en: "8 tbsp" and "1 cup" (the unit shows in the interface language)', async ({ page }) => {
    await seedLanguage(page, 'en');
    await openImportScreen(page, 'en');
    await pasteAndImport(page, onionSauce, undefined, 'en');
    await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
    await expect(ingredientItems(page).filter({ hasText: /^8\s*tbsp\b/ })).toHaveCount(1);
    await expect(ingredientItems(page).filter({ hasText: /^1\s*cup\b/ })).toHaveCount(1);
  });
});

test.describe('crit. 8: units and free words', () => {
  test('"3 handful x" keeps handful as free unit, "1 large carrot" has no unit, "1 pinch salt" is snuf, "2 garlic cloves" is no teentje', async ({ page }) => {
    const id = await importAndLand(
      page,
      `Eenheden ${RUN}\nIngredients\n3 handful zzzherb\n1 large carrot\n1 pinch salt\n2 garlic cloves`,
    );
    const lines = (await storedRecipe(id)).ingredients;
    const handful = lines.find((l) => l.quantity === 3)!;
    expect(handful.unit).toBe('handful');
    expect(handful.unit_id).toBeUndefined();
    expect(handful.name).toBe('zzzherb');
    const large = lines.find((l) => l.name === 'large carrot')!;
    expect(large, 'name "large carrot"').toBeDefined();
    expect(large.unit).toBeUndefined();
    expect(large.unit_id).toBeUndefined();
    // "pinch" is the unit snuf since the English names (owner decision: one rule, no exception list).
    const snuf = await unitId('snuf');
    expect(lines.filter((l) => l.unit_id === snuf)).toHaveLength(1);
    const garlic = lines.find((l) => l.quantity === 2)!;
    expect(garlic.unit_id).toBeUndefined();
  });
});

test.describe('crit. 10: nothing recognised', () => {
  test('only a title and hashtags: message at the text box, the text stays, nothing saved', async ({ page }) => {
    const pasted = 'Soep 🍲\n#soep #lekker #winter';
    const before = await countMine();
    await openImportScreen(page);
    await pasteAndImport(page, pasted);
    expect(await fieldMessage(page, importTextField(page))).toContain(stem('import.noIngredients'));
    await expect(importTextField(page)).toHaveValue(pasted);
    await expect(page).toHaveURL(/\/nieuw\/importeren$/);
    expect(await countMine()).toBe(before);
  });
});

test.describe('crit. 11: saving and moving on', () => {
  test('after importing the URL is /recept/:id with the notice, the importing user is the author', async ({ page }) => {
    const id = await importAndLand(page, smallRecipeText(`Melding ${RUN}`));
    await expect(page.getByText(text('import.saved'), { exact: true })).toBeVisible();
    expect((await storedRecipe(id)).author_id).toBe(user.id);
  });

  test('a link of 200 characters shows as Bron', async ({ page }) => {
    const link = `https://example.com/${'a'.repeat(180)}`;
    expect(link).toHaveLength(200);
    await importAndLand(page, smallRecipeText(`Bron 200 ${RUN}`), link);
    await expect(sourceBox(page)).toContainText(link);
  });

  test('a link of 201 characters: no Bron, the recipe is saved anyway', async ({ page }) => {
    const link = `https://example.com/${'a'.repeat(181)}`;
    expect(link).toHaveLength(201);
    await importAndLand(page, smallRecipeText(`Bron 201 ${RUN}`), link);
    await expect(sourceBox(page)).toHaveCount(0);
  });

  test('without a link Bron stays empty', async ({ page }) => {
    await importAndLand(page, smallRecipeText(`Zonder link ${RUN}`));
    await expect(sourceBox(page)).toHaveCount(0);
  });
});

test.describe('crit. 12: the original text', () => {
  const original = `Origineel ${RUN}\nIngredients\n1 onion\n\nEERSTE-REGEL-${RUN}\n  tweede regel met spaties  \nderde`;

  test('the button opens the text read-only, keeping the line ends, as plain text', async ({ page }) => {
    const id = await importAndLand(page, original);
    await originalTextButton(page).click();
    const shown = page.getByText(`EERSTE-REGEL-${RUN}`);
    await expect(shown).toBeVisible();
    expect(await shown.evaluate((n) => n.textContent)).toBe(original);
    expect(await shown.evaluate((n) => getComputedStyle(n).whiteSpace)).toMatch(/^pre/);
    // Read-only: the text is not in an input (no way to change it here).
    expect(await shown.evaluate((n) => ['INPUT', 'TEXTAREA'].includes(n.tagName) && !(n as HTMLTextAreaElement).readOnly)).toBe(false);
    expect((await storedRecipe(id)).original_text).toBe(original);
  });

  test('a second user opens the recipe, sees the button and the line ends in the content', async ({ page }) => {
    const text2 = `Eerste regel ${RUN}\nTweede regel ${RUN}`;
    const row = await user.client
      .from('recipes')
      .insert({
        title: `Gedeeld ${RUN}`,
        ingredients: [{ name: 'Zout' }],
        steps: [],
        servings: 1,
        original_text: text2,
      })
      .select('id')
      .single();
    expect(row.error).toBeNull();
    await page.context().clearCookies();
    await page.addInitScript(() => window.localStorage.clear());
    await signInViaStorage(page, other.session);
    await page.goto(`/recept/${row.data!.id}`);
    await originalTextButton(page).click();
    const shown = page.getByText(`Eerste regel ${RUN}`);
    await expect(shown).toBeVisible();
    expect(await shown.evaluate((n) => n.textContent)).toBe(text2);
  });

  test('tags in the text are shown literally: no <b> element, nothing executed', async ({ page }) => {
    const markup = '<b>x</b> & <script>window.__pwned = 1</script>';
    await importAndLand(page, `Markup ${RUN}\nIngredients\n1 onion\n\n${markup}`);
    await originalTextButton(page).click();
    await expect(page.getByText(markup)).toBeVisible();
    await expect(page.locator('b', { hasText: /^x$/ })).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  });

  test('a recipe without original text has no button', async ({ page }) => {
    const plain = await insertRecipe(user.client, { title: `Gewoon ${RUN}` });
    await page.goto(`/recept/${plain.id}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(plain.title);
    await expect(originalTextButton(page)).toHaveCount(0);
  });
});

test.describe('crit. 14: an ordinary recipe', () => {
  test('a variant of an imported recipe has no "Originele tekst" button', async ({ page }) => {
    const src = await user.client
      .from('recipes')
      .insert({ title: `Bron ${RUN}`, ingredients: [{ name: 'Zout' }], steps: [], servings: 1, original_text: 'Bron\nregel' })
      .select('id')
      .single();
    expect(src.error).toBeNull();
    const variant = await insertVariant(other.client, src.data!.id as string, { title: `Variant ${RUN}` });
    await page.addInitScript(() => window.localStorage.clear());
    await signInViaStorage(page, other.session);
    await page.goto(`/recept/${variant.id}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Variant ${RUN}`);
    await expect(originalTextButton(page)).toHaveCount(0);
  });

  test('after editing and saving the imported recipe the button and the text are still there', async ({ page }) => {
    const original = `Bewerkbaar ${RUN}\nIngredients\n1 onion\n\nBLIJFT-${RUN}`;
    const id = await importAndLand(page, original);
    await page.goto(`/recept/${id}/bewerken`);
    await titleField(page).fill(`Bewerkt ${RUN}`);
    await saveButton(page).click();
    await expect(page).toHaveURL(new RegExp(`/recept/${id}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Bewerkt ${RUN}`);
    await originalTextButton(page).click();
    const shown = page.getByText(`BLIJFT-${RUN}`);
    await expect(shown).toBeVisible();
    expect(await shown.evaluate((n) => n.textContent)).toBe(original);
  });
});

test.describe('crit. 15: no connection', () => {
  test.use({ serviceWorkers: 'block' });

  test('the connection message shows and the pasted text stays', async ({ page }) => {
    const pasted = smallRecipeText(`Offline ${RUN}`);
    await openImportScreen(page);
    await page.route(supabaseRoutePattern(), (r) => r.abort());
    await pasteAndImport(page, pasted);
    await expect(page.getByText(text('connection.error'))).toBeVisible();
    await expect(importTextField(page)).toHaveValue(pasted);
    await expect(page).toHaveURL(/\/nieuw\/importeren$/);
  });

  // R-001/R-037 crit. 15 (review T-040 finding 1): the row is saved but the answer is lost; "try again" must find the
  // same row and finish, not fail on the update of original_text, and must not create a second recipe.
  test('the answer to the save is lost: trying again lands on the recipe, one recipe, original text unchanged', async ({ page }) => {
    const title = `Verloren antwoord ${RUN}`;
    const pasted = smallRecipeText(title);
    await openImportScreen(page);
    let dropped = false;
    await page.route(supabaseRoutePattern(), async (route) => {
      if (!dropped && isRecipePost(route.request())) {
        dropped = true;
        await route.fetch(); // the server saves the row ...
        await route.abort(); // ... but the browser never sees the answer
        return;
      }
      await route.continue();
    });
    await pasteAndImport(page, pasted);
    await expect(page.getByText(text('connection.error'))).toBeVisible();
    await expect(page).toHaveURL(/\/nieuw\/importeren$/);
    await importSubmit(page).click();
    await expect(page).toHaveURL(/\/recept\/[0-9a-f-]{36}$/);
    await expect(page.getByText(text('import.saved'), { exact: true })).toBeVisible();
    await expect(page.getByText(text('import.failed'), { exact: true })).toHaveCount(0);
    const rows = await user.client.from('recipes').select('id, original_text').eq('author_id', user.id).eq('title', title);
    expect(rows.error).toBeNull();
    expect(rows.data).toHaveLength(1);
    expect(rows.data![0].original_text).toBe(pasted);
    expect(rows.data![0].id).toBe(recipeIdFromUrl(page.url()));
  });
});

test.describe('crit. 16: the screen in French', () => {
  test('/nieuw and the import screen use the French texts', async ({ page }) => {
    await seedLanguage(page, 'fr');
    await page.goto('/nieuw');
    await expect(importOpen(page, 'fr')).toBeVisible();
    await importOpen(page, 'fr').click();
    await expect(importLinkField(page, 'fr')).toBeVisible();
    await expect(importTextField(page, 'fr')).toBeVisible();
    await expect(importSubmit(page, 'fr')).toBeVisible();
    await pasteAndImport(page, '   ', undefined, 'fr');
    expect(await fieldMessage(page, importTextField(page, 'fr'))).toContain(stem('import.textEmpty', 'fr'));
  });
});
