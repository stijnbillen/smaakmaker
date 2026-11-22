import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type Route } from '@playwright/test';
import { autoOpenFilters, openFilters, text as overviewText, type Lang } from '../helpers/overview';
import { seedLanguage, signInViaStorage } from '../helpers/session';
import {
  adminClient,
  assertSupabaseUp,
  createTestUser,
  deleteTestUser,
  insertRecipe,
  insertVariant,
  uploadTestPhoto,
  validRecipe,
  type TestUser,
} from '../helpers/supabase-admin';
import { ALL_TILE_FIELDS, TILE_FIELDS_KEY, box, heart as heartOf, scrollWidth, seedTileFields, tile, tileLink, tilePhoto, tiles, type TileField } from '../helpers/tiles';

// T-037 / R-036: the overview and Favorites as a grid of square tiles. Local Supabase, viewport 360 px wide.
// Texts are found by their keys in nl.json / fr.json. Every test has its own letters-only suffix `s` in titles.
let owner: TestUser;
let longName: TestUser;
let rater1: TestUser;
let rater2: TestUser;
let rater3: TestUser;
let fresh: TestUser;
let s = '';

const LONG_NAME = 'Wilhelmina'.repeat(4); // 40 characters, no spaces

test.beforeAll(async () => {
  await assertSupabaseUp();
  owner = await createTestUser('tilown', { displayName: 'Tina Tegel' });
  longName = await createTestUser('tillong', { displayName: LONG_NAME });
  rater1 = await createTestUser('tilr1');
  rater2 = await createTestUser('tilr2');
  rater3 = await createTestUser('tilr3');
  fresh = await createTestUser('tilnew', { displayName: 'Nina Nieuw' });
});

test.afterAll(async () => {
  for (const u of [owner, longName, rater1, rater2, rater3, fresh]) if (u) await deleteTestUser(u);
});

test.beforeEach(async ({ page }) => {
  s = Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
  await signInViaStorage(page, owner.session);
});

const t = (lang: Lang, key: string): string => overviewText(lang, key);
const duration = (lang: Lang, h: number, m: number): string =>
  [h > 0 ? t(lang, 'time.hours').replace('{h}', String(h)) : null, m > 0 || h === 0 ? t(lang, 'time.minutes').replace('{m}', String(m)) : null]
    .filter(Boolean)
    .join(' ');

async function make(label: string, extra: Record<string, unknown> = {}, who: TestUser = owner) {
  const title = `${label} ${s}`;
  const row = await insertRecipe(who.client, { title, ...extra });
  return { ...row, title };
}

/** A recipe of `who` with a real stored file as main photo. */
async function makeWithPhoto(label: string, who: TestUser = owner) {
  const id = randomUUID();
  const up = await uploadTestPhoto(who.client, id);
  expect(up.error).toBeNull();
  const title = `${label} ${s}`;
  const res = await who.client.from('recipes').insert(validRecipe({ id, title, photos: [{ path: up.path, main: true }] }));
  expect(res.error).toBeNull();
  return { id, title };
}

async function addFavorite(user: TestUser, recipeId: string) {
  const res = await adminClient().from('favorites').insert({ user_id: user.id, recipe_id: recipeId });
  if (res.error) throw res.error;
}

async function rate(recipeId: string, ratings: Array<[TestUser, number]>) {
  const res = await adminClient()
    .from('reviews')
    .insert(ratings.map(([u, rating]) => ({ recipe_id: recipeId, author_id: u.id, rating })));
  if (res.error) throw res.error;
}

async function openAs(page: Page, path: string, lang: Lang = 'nl', fields: TileField[] = []) {
  await seedLanguage(page, lang);
  if (fields.length > 0) await seedTileFields(page, fields);
  await page.goto(path);
}

for (const [path, name] of [
  ['/', 'overview'],
  ['/favorieten', 'favourites'],
] as const) {
  test.describe(`crit. 1: two-column grid, ${name}`, () => {
    test('tiles 1 and 2 share a row, tile 3 starts the next; equal gaps; no sideways scroll; each tile >= 44 px and one link', async ({ page }) => {
      const made = [];
      for (const label of ['Een', 'Twee', 'Drie', 'Vier']) {
        const r = await make(label);
        await addFavorite(owner, r.id);
        made.push(r);
      }
      await openAs(page, path);
      await expect(tile(page, made[3].title)).toBeVisible();
      const [t1, t2, t3] = [await box(tiles(page).nth(0)), await box(tiles(page).nth(1)), await box(tiles(page).nth(2))];
      expect(t2.y).toBeCloseTo(t1.y, 0);
      expect(t2.x).toBeGreaterThan(t1.x + 10);
      expect(t3.y).toBeGreaterThan(t1.y + 10);
      expect(t3.x).toBeCloseTo(t1.x, 0);
      const columnGap = t2.x - (t1.x + t1.width);
      const rowGap = t3.y - (t1.y + t1.height);
      expect(columnGap).toBeGreaterThan(0);
      expect(Math.abs(columnGap - rowGap)).toBeLessThanOrEqual(1);
      expect(await scrollWidth(page)).toBeLessThanOrEqual(360);
      for (const r of made) {
        const card = tile(page, r.title);
        expect((await box(card)).height).toBeGreaterThanOrEqual(44);
        await expect(tileLink(card)).toHaveCount(1);
        await expect(tileLink(card)).toHaveAttribute('href', `/recept/${r.id}`);
      }
    });

    test('a tap on the photo and a tap on the title both open the recipe', async ({ page }) => {
      const r = await make('Tik');
      await addFavorite(owner, r.id);
      await openAs(page, path);
      await tilePhoto(tile(page, r.title)).click();
      await expect(page).toHaveURL(new RegExp(`/recept/${r.id}$`));
      await page.goBack();
      await tile(page, r.title).locator('.recipe-title').click();
      await expect(page).toHaveURL(new RegExp(`/recept/${r.id}$`));
    });
  });
}

test.describe('crit. 2: photo and title', () => {
  test('the photo frame is square, the image covers it; without a photo the placeholder shows', async ({ page }) => {
    const withPhoto = await makeWithPhoto('Foto');
    const bare = await make('Kaal');
    await openAs(page, '/');
    const photoTile = tile(page, withPhoto.title);
    await expect(photoTile.getByTestId('recipe-main-photo')).toHaveCount(1);
    const frame = await box(tilePhoto(photoTile));
    expect(Math.abs(frame.width - frame.height)).toBeLessThanOrEqual(1);
    await expect(photoTile.getByTestId('recipe-main-photo')).toHaveCSS('object-fit', 'cover');

    const bareTile = tile(page, bare.title);
    await expect(bareTile.getByTestId('recipe-photo-placeholder')).toHaveCount(1);
    await expect(bareTile.getByTestId('recipe-main-photo')).toHaveCount(0);
    const bareFrame = await box(tilePhoto(bareTile));
    expect(Math.abs(bareFrame.width - bareFrame.height)).toBeLessThanOrEqual(1);
  });

  test('a title of 100 characters is cut after 2 lines, the whole title stays in the link name', async ({ page }) => {
    const words = Array.from({ length: 12 }, (_, i) => `woord${i}`).join(' ');
    const title = `${s} ${words} ${'x'.repeat(100)}`.slice(0, 100);
    const row = await insertRecipe(owner.client, { title });
    await openAs(page, '/');
    const card = tile(page, s);
    await expect(card).toHaveCount(1);
    const titleBox = card.locator('.recipe-title');
    const metrics = await titleBox.evaluate((el) => {
      const style = getComputedStyle(el);
      const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
      return { height: el.getBoundingClientRect().height, line, scroll: el.scrollHeight, client: el.clientHeight };
    });
    expect(metrics.height).toBeLessThanOrEqual(metrics.line * 2 + 1);
    expect(metrics.scroll).toBeGreaterThan(metrics.client);
    await expect(tileLink(card)).toHaveAttribute('href', `/recept/${row.id}`);
    await expect(tileLink(card)).toHaveAccessibleName(new RegExp(s));
    expect(await scrollWidth(page)).toBeLessThanOrEqual(360);
  });
});

test.describe('crit. 3: the choice on Profile', () => {
  for (const lang of ['nl', 'fr'] as const) {
    test(`fieldset with 4 checkboxes, all off by default, saved on the device, ${lang}`, async ({ page }) => {
      await openAs(page, '/profiel', lang);
      const group = page.getByRole('group', { name: t(lang, 'tiles.legend'), exact: true });
      await expect(group).toBeVisible();
      await expect(group.getByRole('checkbox')).toHaveCount(4);
      const boxes = ALL_TILE_FIELDS.map((f) => group.getByRole('checkbox', { name: t(lang, `tiles.${f}`), exact: true }));
      for (const b of boxes) {
        await expect(b).not.toBeChecked();
        // The whole row (the label around the checkbox) is the tap target.
        const rowHeight = await b.evaluate((el) => (el.closest('label') ?? el).getBoundingClientRect().height);
        expect(rowHeight).toBeGreaterThanOrEqual(44);
        // Layout: a normal-sized box at the left edge with its label right next to it, not stretched over the row.
        const geo = await b.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const label = el.closest('label')!.querySelector('span')!.getBoundingClientRect();
          return { width: box.width, height: box.height, left: box.left, gap: label.left - box.right };
        });
        expect(geo.width).toBeLessThanOrEqual(32);
        expect(geo.height).toBeLessThanOrEqual(32);
        expect(geo.left).toBeLessThanOrEqual(40);
        expect(geo.gap).toBeGreaterThanOrEqual(0);
        expect(geo.gap).toBeLessThanOrEqual(24);
      }
      expect(await scrollWidth(page)).toBeLessThanOrEqual(360);
    });
  }

  test('"Auteur" stays checked after a reload and the author shows on the tiles; no call to profiles', async ({ page }) => {
    const r = await make('Keuze');
    await openAs(page, '/profiel');
    const author = page.getByRole('checkbox', { name: t('nl', 'tiles.author'), exact: true });
    const profileCalls: string[] = [];
    page.on('request', (req) => {
      if (/\/rest\/v1\/profiles/.test(req.url()) && req.method() !== 'GET') profileCalls.push(req.url());
    });
    await author.check();
    await expect(author).toBeChecked();
    await page.reload();
    await expect(page.getByRole('checkbox', { name: t('nl', 'tiles.author'), exact: true })).toBeChecked();
    expect(profileCalls).toEqual([]);
    await page.goto('/');
    await expect(tile(page, r.title).getByTestId('recipe-author')).toHaveText('Tina Tegel');
  });
});

test.describe('crit. 4: rating, total time, author', () => {
  for (const lang of ['nl', 'fr'] as const) {
    test(`with the three on: "★ 4,3", total time, author; none when empty, ${lang}`, async ({ page }) => {
      const rated = await make('Beoordeeld', { prep_minutes: 10, total_minutes: 90 });
      await rate(rated.id, [
        [rater1, 4],
        [rater2, 4],
        [rater3, 5],
      ]);
      const plain = await make('Gewoon', { prep_minutes: 10, total_minutes: null });
      await openAs(page, '/', lang, ['rating', 'total', 'author']);
      const withAll = tile(page, rated.title);
      await expect(withAll.getByTestId('recipe-rating')).toHaveText('★ 4,3');
      await expect(withAll.getByTestId('recipe-total')).toContainText(duration(lang, 1, 30));
      await expect(withAll.getByTestId('recipe-author')).toHaveText('Tina Tegel');
      // R-036 crit. 6: no date on the tile.
      await expect(withAll).not.toContainText(/20\d\d/);
      await expect(withAll.locator('.author-line')).toHaveCount(0);

      const empty = tile(page, plain.title);
      await expect(empty).toBeVisible();
      await expect(empty.getByTestId('recipe-rating')).toHaveCount(0);
      await expect(empty.getByTestId('recipe-total')).toHaveCount(0);
      // R-039: an empty time shows nothing, and the prep time is not on the tile at all.
      await expect(empty).not.toContainText(duration(lang, 0, 10));
      await expect(empty).not.toContainText(duration(lang, 0, 0));
      await expect(empty).not.toContainText(/–|—/);
      await expect(empty.getByTestId('recipe-author')).toHaveText('Tina Tegel');
    });
  }

  test('with everything off none of the three exists', async ({ page }) => {
    const r = await make('Alles uit', { total_minutes: 45 });
    await rate(r.id, [[rater1, 5]]);
    await openAs(page, '/');
    await expect(tile(page, r.title)).toBeVisible();
    for (const id of ['recipe-rating', 'recipe-total', 'recipe-author']) {
      await expect(tile(page, r.title).getByTestId(id)).toHaveCount(0);
    }
    await expect(heartOf(tile(page, r.title))).toHaveCount(0);
  });

  test('the prep time is never on the tile, also with all extras on', async ({ page }) => {
    const r = await make('Prep', { prep_minutes: 17, total_minutes: 60 });
    await openAs(page, '/', 'nl', ALL_TILE_FIELDS);
    await expect(tile(page, r.title)).toBeVisible();
    await expect(tile(page, r.title)).not.toContainText(duration('nl', 0, 17));
    await expect(tile(page, r.title).locator('.recipe-times')).toHaveCount(0);
  });
});

test.describe('crit. 5: heart on the photo', () => {
  test('inside the photo frame, >= 44 x 44, not inside the link; one tap flips it and does not open the recipe', async ({ page }) => {
    const r = await make('Hartje');
    await openAs(page, '/', 'nl', ['favorite']);
    const card = tile(page, r.title);
    const heart = heartOf(card);
    await expect(heart).toHaveCount(1);
    await expect(heart).toHaveAttribute('aria-pressed', 'false');
    const [h, frame] = [await box(heart), await box(tilePhoto(card))];
    expect(h.x).toBeGreaterThanOrEqual(frame.x - 0.5);
    expect(h.y).toBeGreaterThanOrEqual(frame.y - 0.5);
    expect(h.x + h.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5);
    expect(h.y + h.height).toBeLessThanOrEqual(frame.y + frame.height + 0.5);
    expect(h.width).toBeGreaterThanOrEqual(44);
    expect(h.height).toBeGreaterThanOrEqual(44);
    await expect(heartOf(tileLink(card))).toHaveCount(0);

    await heart.click();
    await expect(heart).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/\/$/);
    await expect
      .poll(async () => (await adminClient().from('favorites').select('recipe_id').eq('user_id', owner.id).eq('recipe_id', r.id)).data?.length)
      .toBe(1);

    await heart.click();
    await expect(heart).toHaveAttribute('aria-pressed', 'false');
    await expect
      .poll(async () => (await adminClient().from('favorites').select('recipe_id').eq('user_id', owner.id).eq('recipe_id', r.id)).data?.length)
      .toBe(0);
  });

  test('aria-pressed follows the stored state; with the heart off the tile has none but the detail page does', async ({ page }) => {
    const r = await make('Hartstand');
    await addFavorite(owner, r.id);
    await openAs(page, '/');
    await expect(tile(page, r.title)).toBeVisible();
    await expect(heartOf(tile(page, r.title))).toHaveCount(0);
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify(['favorite'])), TILE_FIELDS_KEY);
    await page.reload();
    await expect(heartOf(tile(page, r.title))).toHaveAttribute('aria-pressed', 'true');
    await page.goto(`/recept/${r.id}`);
    await expect(heartOf(page)).toHaveCount(1);
  });
});

test.describe('crit. 6: variant label, "k van n", no equipment or date', () => {
  test('"Variant" only on the variant tile; "k van n" only when searching; both under the title', async ({ page }) => {
    autoOpenFilters(page);
    const terms = ['feta', 'tomaat', 'olijf', 'ui', 'look'].map((x) => `${x}${s}`);
    const source = await make('Bron', { ingredients: terms.slice(0, 4).map((name) => ({ name, quantity: 1 })), equipment: ['Oven'] });
    const variant = await insertVariant(owner.client, source.id, {
      title: `Variant ${s}`,
      ingredients: terms.slice(0, 4).map((name) => ({ name, quantity: 1 })),
    });
    await openAs(page, '/', 'nl', ALL_TILE_FIELDS);
    await expect(tile(page, source.title).getByTestId('variant-label')).toHaveCount(0);
    await expect(tile(page, variant.title).getByTestId('variant-label')).toHaveText(t('nl', 'variant.label'));
    await expect(page.getByTestId('recipe-matches')).toHaveCount(0);

    await page.getByLabel(t('nl', 'search.with'), { exact: true }).fill(terms.join(', '));
    // The default minimum is "all 5"; "4 of 5" needs the minimum set to 4 explicitly.
    await page.getByLabel(t('nl', 'search.min'), { exact: true }).selectOption('4');
    await page.getByRole('button', { name: t('nl', 'search.submit'), exact: true }).click();
    const found = tile(page, variant.title);
    const matches = found.getByTestId('recipe-matches');
    await expect(matches).toHaveText(t('nl', 'search.matches').replace('{count}', '4').replace('{total}', '5'));
    const titleBox = await box(found.locator('.recipe-title'));
    for (const el of [matches, found.getByTestId('variant-label')]) {
      expect((await box(el)).y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height - 1);
    }
  });

  test('equipment and date are on no tile, even with all extras on, but still on the detail page', async ({ page }) => {
    const gear = `Mixer${s}`;
    const r = await make('Gerief', { equipment: [gear] });
    await openAs(page, '/', 'nl', ALL_TILE_FIELDS);
    const card = tile(page, r.title);
    await expect(card).toBeVisible();
    await expect(card.getByTestId('recipe-equipment')).toHaveCount(0);
    await expect(card).not.toContainText(gear);
    await expect(card.locator('.author-line')).toHaveCount(0);
    await expect(card).not.toContainText(/20\d\d/);

    await page.goto(`/recept/${r.id}`);
    await expect(page.getByTestId('recipe-equipment')).toContainText(gear);
    await expect(page.locator('.author-line').first()).toContainText('Tina Tegel');
    await expect(page.locator('.author-line').first()).toContainText(/20\d\d/);
  });
});

test.describe('crit. 7: extras stay small', () => {
  for (const lang of ['nl', 'fr'] as const) {
    test(`a 40-character name is cut with an ellipsis, tile width unchanged, <= 2 lines, ${lang}`, async ({ page }) => {
      await signInViaStorage(page, longName.session);
      const long = await make('Lang', { total_minutes: 90 }, longName);
      await rate(long.id, [[rater1, 4]]);
      await openAs(page, '/', lang);
      const baseline = await box(tile(page, long.title));
      await page.evaluate(
        (k) => localStorage.setItem(k, JSON.stringify(['rating', 'total', 'author'])),
        TILE_FIELDS_KEY,
      );
      await page.reload();
      const card = tile(page, long.title);
      await expect(card.getByTestId('recipe-author')).toHaveText(LONG_NAME);
      expect((await box(card)).width).toBeCloseTo(baseline.width, 0);
      const author = card.getByTestId('recipe-author');
      expect(await author.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
      await expect(author).toHaveCSS('text-overflow', 'ellipsis');
      const extras = card.locator('[data-testid=recipe-rating], [data-testid=recipe-total], [data-testid=recipe-author]');
      const rects = await extras.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
      const top = Math.min(...rects.map((r) => r.top));
      const bottom = Math.max(...rects.map((r) => r.bottom));
      const line = await author.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.2);
      expect(bottom - top).toBeLessThanOrEqual(line * 2 + 4);
      expect(await scrollWidth(page)).toBeLessThanOrEqual(360);
    });
  }
});

test.describe('crit. 8: states take the full width', () => {
  test('empty state of Favorites, no-match state and loading text are as wide as the list', async ({ page }) => {
    await seedLanguage(page, 'nl');
    await page.goto('/');
    await expect(tiles(page).first()).toBeVisible();
    const listWidth = (await box(page.locator('ul.recipe-list'))).width;

    await openFilters(page);
    await page.getByLabel(t('nl', 'search.with'), { exact: true }).fill(`zzz${s}`);
    await page.getByRole('button', { name: t('nl', 'search.submit'), exact: true }).click();
    const noMatch = page.getByText(t('nl', 'overview.noMatch'), { exact: true });
    await expect(noMatch).toBeVisible();
    expect(Math.abs((await box(noMatch)).width - listWidth)).toBeLessThanOrEqual(2);

    await signInViaStorage(page, fresh.session);
    await page.goto('/favorieten');
    const empty = page.getByText(t('nl', 'favorites.empty'), { exact: true });
    await expect(empty).toBeVisible();
    expect(Math.abs((await box(empty)).width - listWidth)).toBeLessThanOrEqual(2);
  });

  test('the loading text is as wide as the list too', async ({ page }) => {
    await make('Laden');
    await seedLanguage(page, 'nl');
    await page.goto('/');
    await expect(tiles(page).first()).toBeVisible();
    const listWidth = (await box(page.locator('ul.recipe-list'))).width;

    let held: Route | undefined;
    await page.route(/\/rest\/v1\/recipes/, (route) => {
      if (route.request().method() === 'GET' && !held) held = route;
      else void route.continue();
    });
    await page.reload();
    const loading = page.getByRole('status').filter({ hasText: t('nl', 'overview.loading') });
    await expect(loading).toBeVisible();
    expect(Math.abs((await box(loading)).width - listWidth)).toBeLessThanOrEqual(2);
    await held?.continue();
  });
});

test.describe('crit. 9: 100 recipes stay usable', () => {
  test.use({ viewport: { width: 360, height: 800 } });
  test.setTimeout(180_000);

  test('photos load lazily with a fixed frame; scrolling reaches the last tile', async ({ page }) => {
    const batch = Array.from({ length: 100 }, () => randomUUID());
    const photos = new Map<string, string>();
    for (let i = 0; i < batch.length; i += 10) {
      await Promise.all(
        batch.slice(i, i + 10).map(async (id) => {
          const up = await uploadTestPhoto(owner.client, id);
          expect(up.error).toBeNull();
          photos.set(id, up.path);
        }),
      );
    }
    const rows = batch.map((id, i) =>
      validRecipe({ id, title: `Honderd ${String(i).padStart(3, '0')} ${s}`, photos: [{ path: photos.get(id), main: true }] }),
    );
    const ins = await owner.client.from('recipes').insert(rows);
    expect(ins.error).toBeNull();

    // File downloads only: a GET on a stored object, not the POST that asks for the signed URLs.
    const downloads = new Set<string>();
    page.on('response', (res) => {
      const url = res.url();
      if (res.request().method() === 'GET' && /\/storage\/v1\/object\/.*recipe-photos\//.test(url)) downloads.add(url.split('?')[0]);
    });
    await openAs(page, '/');
    await expect(tile(page, s).first()).toBeVisible();
    await expect(tile(page, s)).toHaveCount(100);
    await expect(tiles(page).first().getByTestId('recipe-main-photo')).toHaveCount(1);
    await page.waitForLoadState('networkidle');

    const photoEls = page.getByTestId('recipe-main-photo');
    const total = await photoEls.count();
    expect(total).toBeGreaterThanOrEqual(100);
    for (const loading of await photoEls.evaluateAll((els) => els.map((e) => e.getAttribute('loading')))) expect(loading).toBe('lazy');
    // A fixed frame (aspect-ratio) so the list does not jump when pictures arrive.
    expect(await tilePhoto(tiles(page).first()).evaluate((el) => getComputedStyle(el).aspectRatio)).not.toBe('auto');
    expect(downloads.size).toBeGreaterThan(0);
    expect(downloads.size).toBeLessThan(100);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(360);

    const last = tile(page, `Honderd 099 ${s}`);
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    await expect.poll(() => downloads.size).toBeGreaterThan(0);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(360);
  });
});
