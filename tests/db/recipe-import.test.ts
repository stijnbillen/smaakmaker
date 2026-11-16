import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminClient,
  anonClient,
  assertSupabaseUp,
  createTestUser,
  deleteTestUser,
  removeRecipeFiles,
  setPhotoSize,
  uploadTestPhoto,
  validRecipe,
  type TestUser,
} from '../helpers/supabase-admin';
import { sql } from '../helpers/pg';
import { IMPORT_BASE, IMPORT_SIZE_CASES } from '../fixtures/import-size-cases';

// T-040 / R-037 against the local Supabase: the original text column, its checks and rights,
// the 2 MB count, and the read-only matching function import_match. All writes go through a normal user's client.
const LIMIT = 2_097_152;
const CHECK_VIOLATION = '23514';
const INSUFFICIENT_PRIVILEGE = '42501';

interface Match {
  kind: string;
  term: string;
  id: string;
  name_nl: string;
  name_fr: string | null;
  name_en: string | null;
}

describe('recipe import (R-037)', () => {
  let a: TestUser;
  let b: TestUser;
  const recipeIds: string[] = [];

  beforeAll(async () => {
    await assertSupabaseUp();
    a = await createTestUser('rimpa');
    b = await createTestUser('rimpb');
  });

  afterAll(async () => {
    for (const id of recipeIds) await removeRecipeFiles(id);
    for (const u of [a, b]) if (u) await deleteTestUser(u);
  });

  const insert = (user: TestUser, fields: Record<string, unknown>) => {
    const id = (fields.id as string | undefined) ?? randomUUID();
    recipeIds.push(id);
    return user.client
      .from('recipes')
      .insert(validRecipe({ id, title: 'Import', ...fields }))
      .select('id,author_id,original_text,servings,steps,prep_minutes,total_minutes,title');
  };

  const textBytes = async (id: string): Promise<number> =>
    Number((await sql<{ n: string }>(`select public.recipe_text_bytes(r)::text as n from public.recipes r where r.id = '${id}'`))[0].n);

  const match = async (user: TestUser, ingredients: string[], units: string[]): Promise<Match[]> => {
    const res = await user.client.rpc('import_match', { p_ingredients: ingredients, p_units: units });
    expect(res.error).toBeNull();
    return (res.data ?? []) as Match[];
  };

  describe('crit. 1: original_text is at most 10.000 characters (code points)', () => {
    it('10.000 characters can be stored', async () => {
      const res = await insert(a, { original_text: 'x'.repeat(10_000) });
      expect(res.error).toBeNull();
      expect(res.data?.[0].original_text).toHaveLength(10_000);
    });

    it('10.001 characters are refused with 23514', async () => {
      const res = await insert(a, { original_text: 'x'.repeat(10_001) });
      expect(res.error?.code).toBe(CHECK_VIOLATION);
    });

    it('the limit counts code points like char_length: 10.000 emoji pass, 10.001 do not', async () => {
      const ok = await insert(a, { original_text: '🍅'.repeat(10_000) });
      expect(ok.error).toBeNull();
      const tooLong = await insert(a, { original_text: '🍅'.repeat(10_001) });
      expect(tooLong.error?.code).toBe(CHECK_VIOLATION);
    });

    it('an empty text is refused (no text means null)', async () => {
      const res = await insert(a, { original_text: '' });
      expect(res.error?.code).toBe(CHECK_VIOLATION);
    });

    it('a recipe without original text stays possible (null)', async () => {
      const res = await insert(a, {});
      expect(res.error).toBeNull();
      expect(res.data?.[0].original_text).toBeNull();
    });
  });

  describe('crit. 5 and 11: what the import stores', () => {
    it('stores servings 1, no steps and no times (null), with the signed-in user as author', async () => {
      const res = await insert(a, {
        servings: 1,
        steps: [],
        prep_minutes: null,
        total_minutes: null,
        ingredients: [{ name: 'butter, cold', quantity: 8, unit: 'el' }, { name: 'Salt to taste' }],
        original_text: 'Sauce\nIngredients\n8 Tbsp butter, cold\nSalt to taste',
      });
      expect(res.error).toBeNull();
      const row = res.data![0];
      expect(row.servings).toBe(1);
      expect(row.steps).toEqual([]);
      expect(row.prep_minutes).toBeNull();
      expect(row.total_minutes).toBeNull();
      expect(row.author_id).toBe(a.id);
    });

    it('an author_id of someone else is refused (existing policy)', async () => {
      const res = await insert(a, { author_id: b.id, original_text: 'x' });
      expect(res.error).not.toBeNull();
    });
  });

  describe('crit. 12: the original text is stored as pasted, and everyone can read it', () => {
    it('is byte-equal after the insert: line ends, leading and trailing spaces and a CRLF stay', async () => {
      const pasted = '  Eerste regel \r\nTweede regel\n\n   derde met emoji 🍅\n  ';
      const res = await insert(a, { original_text: pasted });
      expect(res.error).toBeNull();
      expect(res.data![0].original_text).toBe(pasted);
      const raw = await sql<{ same: boolean }>(
        `select original_text = convert_from(decode('${Buffer.from(pasted, 'utf8').toString('hex')}', 'hex'), 'UTF8') as same
         from public.recipes where id = '${res.data![0].id}'`,
      );
      expect(raw[0].same).toBe(true);
    });

    it('another user reads the original text (existing select policy)', async () => {
      const res = await insert(a, { original_text: 'Regel 1\nRegel 2' });
      const read = await b.client.from('recipes').select('original_text').eq('id', res.data![0].id).single();
      expect(read.error).toBeNull();
      expect(read.data?.original_text).toBe('Regel 1\nRegel 2');
    });
  });

  describe('crit. 13: the original text counts in the 2 MB limit', () => {
    for (const c of IMPORT_SIZE_CASES) {
      it(`recipe_text_bytes gives the shared fixture number for "${c.name}" (${c.bytes})`, async () => {
        const res = await insert(a, {
          title: IMPORT_BASE.title,
          ingredients: [{ name: IMPORT_BASE.ingredientName }],
          steps: [IMPORT_BASE.step],
          original_text: c.originalText,
        });
        expect(res.error).toBeNull();
        expect(await textBytes(res.data![0].id)).toBe(c.bytes);
      });
    }

    it('a row exactly at the limit is accepted; 1 byte more only through the original text is refused with recipe_too_large', async () => {
      const base = {
        title: IMPORT_BASE.title,
        ingredients: [{ name: IMPORT_BASE.ingredientName }],
        steps: [IMPORT_BASE.step],
      };
      // Photo size is set before the row exists (as in recipe-size.test.ts); the text takes the rest.
      let overId = '';
      const fill = async (extra: number) => {
        const id = randomUUID();
        if (extra > 0) overId = id;
        recipeIds.push(id);
        const up = await uploadTestPhoto(a.client, id);
        expect(up.error).toBeNull();
        const original = 'x'.repeat(100 + extra);
        await setPhotoSize(up.path, LIMIT - IMPORT_BASE.bytes - 100);
        return a.client
          .from('recipes')
          .insert(validRecipe({ id, ...base, photos: [{ path: up.path, main: true }], original_text: original }))
          .select('id');
      };
      const atLimit = await fill(0);
      expect(atLimit.error).toBeNull();
      const over = await fill(1);
      expect(over.error?.code).toBe(CHECK_VIOLATION);
      expect(over.error?.message).toBe('recipe_too_large');
      const rows = await adminClient().from('recipes').select('id').eq('id', overId);
      expect(rows.data ?? []).toEqual([]);
    });
  });

  describe('crit. 14: an imported recipe is an ordinary recipe', () => {
    it('the author cannot update original_text (no column right, 42501)', async () => {
      const created = await insert(a, { original_text: 'Origineel' });
      const upd = await a.client.from('recipes').update({ original_text: 'Anders' }).eq('id', created.data![0].id).select('id');
      expect(upd.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      const stored = await adminClient().from('recipes').select('original_text').eq('id', created.data![0].id).single();
      expect(stored.data?.original_text).toBe('Origineel');
    });

    it('a normal update of the title leaves original_text as it was', async () => {
      const created = await insert(a, { original_text: 'Blijft staan\nmet regeleinde' });
      const upd = await a.client.from('recipes').update({ title: 'Nieuwe titel' }).eq('id', created.data![0].id).select('title');
      expect(upd.error).toBeNull();
      expect(upd.data?.[0].title).toBe('Nieuwe titel');
      const stored = await adminClient().from('recipes').select('original_text').eq('id', created.data![0].id).single();
      expect(stored.data?.original_text).toBe('Blijft staan\nmet regeleinde');
    });

    it('a variant with original_text is refused by a check (23514)', async () => {
      const src = await insert(a, { original_text: 'Bron' });
      const res = await insert(b, { variant_of: src.data![0].id, original_text: 'Gekopieerd' });
      expect(res.error?.code).toBe(CHECK_VIOLATION);
    });

    it('a variant without original_text of an imported recipe works', async () => {
      const src = await insert(a, { original_text: 'Bron' });
      const res = await insert(b, { variant_of: src.data![0].id });
      expect(res.error).toBeNull();
      expect(res.data![0].original_text).toBeNull();
    });

    it('another user cannot update original_text either', async () => {
      const created = await insert(a, { original_text: 'Van A' });
      const upd = await b.client.from('recipes').update({ original_text: 'Van B' }).eq('id', created.data![0].id).select('id');
      // Refused with an error or (row-level security) with 0 rows changed: either way nothing changes.
      expect(upd.error !== null || (upd.data ?? []).length === 0).toBe(true);
      const stored = await adminClient().from('recipes').select('original_text').eq('id', created.data![0].id).single();
      expect(stored.data?.original_text).toBe('Van A');
    });
  });

  describe('crit. 8: import_match gives the right unit', () => {
    const unitCases: Array<[string, string]> = [
      ['Tbsp', 'el'],
      ['tablespoons', 'el'],
      ['tablespoon', 'el'],
      ['tsp', 'tl'],
      ['clove', 'teentje'],
      ['cloves', 'teentje'],
      ['cup', 'kop'],
      ['cups', 'kop'],
      ['g', 'g'],
      ['pièce', 'stuk'],
      ['pinch', 'snuf'],
    ];

    for (const [term, nlName] of unitCases) {
      it(`unit "${term}" gives the unit ${nlName}`, async () => {
        const rows = (await match(a, [], [term])).filter((r) => r.term === term);
        expect(rows).toHaveLength(1);
        expect(rows[0].name_nl).toBe(nlName);
      });
    }

    it('words that are no unit give nothing: handful, large, onion', async () => {
      const rows = await match(a, [], ['handful', 'large', 'onion', 'celery']);
      expect(rows).toEqual([]);
    });

    it('"cup" is the unit kop (decision of the owner: no exception list)', async () => {
      const rows = await match(a, [], ['cup']);
      expect(rows[0].name_nl).toBe('kop');
      expect(rows[0].name_en).toBe('cup');
    });
  });

  describe('crit. 9: import_match gives the right ingredient', () => {
    it('"onion", "Onions" and "ui" give the ingredient ui (case and plural "s" do not count)', async () => {
      const terms = ['onion', 'Onions', 'ui'];
      const rows = await match(a, terms, []);
      for (const term of terms) {
        const found = rows.filter((r) => r.term === term);
        expect(found, term).toHaveLength(1);
        expect(found[0].name_nl).toBe('ui');
      }
    });

    it('an accent does not count: "Oignon" gives ui', async () => {
      const rows = await match(a, ['Oignon'], []);
      expect(rows[0]?.name_nl).toBe('ui');
    });

    it('"onion, julienned" and "white wine and more" give nothing (exact match only)', async () => {
      expect(await match(a, ['onion, julienned', 'completely unknown thing'], [])).toEqual([]);
    });

    it('an ingredient and a unit with the same word do not clash: "cloves" is kruidnagel and teentje', async () => {
      const ing = (await match(a, ['cloves'], [])).filter((r) => r.term === 'cloves');
      const unit = (await match(a, [], ['cloves'])).filter((r) => r.term === 'cloves');
      expect(ing[0].name_nl).toBe('kruidnagel');
      expect(unit[0].name_nl).toBe('teentje');
    });

    it('"garlic" is knoflook: "2 garlic cloves" gets no unit because the word after the quantity is "garlic"', async () => {
      const rows = await match(a, ['garlic'], ['garlic']);
      expect(rows.map((r) => r.name_nl)).toEqual(['knoflook']);
    });

    it('a call with several terms returns every hit once, in one call', async () => {
      const rows = await match(a, ['onion', 'garlic'], ['Tbsp', 'cup']);
      expect(rows.map((r) => r.name_nl).sort()).toEqual(['el', 'knoflook', 'kop', 'ui']);
    });

    it('an empty call is fine and returns nothing', async () => {
      expect(await match(a, [], [])).toEqual([]);
    });
  });

  describe('crit. 9: the import never adds anything to the catalogue', () => {
    it('the number of rows in ingredients and units is the same after matching and saving unknown text', async () => {
      const count = async () =>
        (
          await sql<{ i: string; u: string }>(
            'select (select count(*) from public.ingredients)::text as i, (select count(*) from public.units)::text as u',
          )
        )[0];
      const before = await count();
      await match(a, ['onion', 'zzz unknown ingredient', 'garlic cloves, minced'], ['Tbsp', 'handful', 'large']);
      const saved = await insert(a, {
        ingredients: [{ name: 'zzz unknown ingredient', quantity: 3, unit: 'handful' }],
        original_text: '3 handful zzz unknown ingredient',
      });
      expect(saved.error).toBeNull();
      expect(await count()).toEqual(before);
    });

    it('import_match is read-only and only for signed-in users', async () => {
      const anon = await anonClient().rpc('import_match', { p_ingredients: ['onion'], p_units: [] });
      expect(anon.error).not.toBeNull();
      const meta = await sql<{ sec: boolean; vol: string }>(
        `select prosecdef as sec, provolatile as vol from pg_proc where proname = 'import_match' and pronamespace = 'public'::regnamespace`,
      );
      expect(meta).toHaveLength(1);
      expect(meta[0].sec).toBe(false); // security invoker
      expect(meta[0].vol).toBe('s'); // stable: writes nothing
    });
  });
});
