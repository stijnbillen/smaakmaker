import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyTimeFilter } from '../../src/lib/timeFilter';
import {
  assertSupabaseUp,
  createTestUser,
  deleteTestUser,
  insertRecipe,
  validRecipe,
  type TestUser,
} from '../helpers/supabase-admin';

// T-035 / R-039 against the local Supabase: steps and both times are optional, the other limits stay.
const CHECK_VIOLATION = '23514';
const DB_URL = process.env.SUPABASE_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const steps = (n: number) => Array.from({ length: n }, (_, i) => `Stap ${i}`);

describe('incomplete recipes (R-039)', () => {
  let a: TestUser;

  beforeAll(async () => {
    await assertSupabaseUp(); // fails loudly, never skips
    a = await createTestUser('inca');
  });

  afterAll(async () => {
    if (a) await deleteTestUser(a);
  });

  const insert = (overrides: Record<string, unknown>) => a.client.from('recipes').insert(validRecipe(overrides));

  describe('crit. 1: 0 steps allowed; a step is 1-1000 characters, at most 40', () => {
    it('accepts steps = []', async () => {
      expect((await insert({ steps: [] })).error).toBeNull();
    });

    it('accepts 40 steps and refuses 41 (23514)', async () => {
      expect((await insert({ steps: steps(40) })).error).toBeNull();
      expect((await insert({ steps: steps(41) })).error?.code).toBe(CHECK_VIOLATION);
    });

    it('refuses an empty step "" and a step of 1001 characters (23514); accepts 1000', async () => {
      expect((await insert({ steps: [''] })).error?.code).toBe(CHECK_VIOLATION);
      expect((await insert({ steps: ['a'.repeat(1001)] })).error?.code).toBe(CHECK_VIOLATION);
      expect((await insert({ steps: ['a'.repeat(1000)] })).error).toBeNull();
    });

    it('lets the author empty the steps of a stored recipe by update', async () => {
      const row = await insertRecipe(a.client);
      const res = await a.client.from('recipes').update({ steps: [] }).eq('id', row.id).select('steps');
      expect(res.error).toBeNull();
      expect(res.data).toEqual([{ steps: [] }]);
    });

    it('still requires a title and an ingredient (the rest of R-039 is not a free-for-all)', async () => {
      expect((await insert({ title: '' })).error?.code).toBe(CHECK_VIOLATION);
      expect((await insert({ ingredients: [] })).error?.code).toBe(CHECK_VIOLATION);
    });
  });

  describe('crit. 2: both times optional; null stays null; range and order stay', () => {
    it('accepts null for prep, for total and for both, and reads null back (not 0)', async () => {
      for (const times of [
        { prep_minutes: null, total_minutes: null },
        { prep_minutes: null, total_minutes: 30 },
        { prep_minutes: 30, total_minutes: null },
      ]) {
        const row = await insertRecipe(a.client, times);
        const read = await a.client.from('recipes').select('prep_minutes,total_minutes').eq('id', row.id).single();
        expect(read.data).toEqual(times);
      }
    });

    it('refuses prep 30 / total 29, 4321 and -1 (23514)', async () => {
      expect((await insert({ prep_minutes: 30, total_minutes: 29 })).error?.code).toBe(CHECK_VIOLATION);
      expect((await insert({ prep_minutes: 4321, total_minutes: null })).error?.code).toBe(CHECK_VIOLATION);
      expect((await insert({ prep_minutes: null, total_minutes: 4321 })).error?.code).toBe(CHECK_VIOLATION);
      expect((await insert({ prep_minutes: -1, total_minutes: null })).error?.code).toBe(CHECK_VIOLATION);
      expect((await insert({ prep_minutes: null, total_minutes: -1 })).error?.code).toBe(CHECK_VIOLATION);
    });

    it('keeps a stored 0 as 0', async () => {
      const row = await insertRecipe(a.client, { prep_minutes: 0, total_minutes: 0 });
      const read = await a.client.from('recipes').select('prep_minutes,total_minutes').eq('id', row.id).single();
      expect(read.data).toEqual({ prep_minutes: 0, total_minutes: 0 });
    });

    it('lets the author clear a time by update; the other time stays; the order check still works on the rest', async () => {
      const row = await insertRecipe(a.client, { prep_minutes: 10, total_minutes: 20 });
      const res = await a.client.from('recipes').update({ prep_minutes: null }).eq('id', row.id).select('prep_minutes,total_minutes');
      expect(res.error).toBeNull();
      expect(res.data).toEqual([{ prep_minutes: null, total_minutes: 20 }]);
      const bad = await a.client.from('recipes').update({ prep_minutes: 21 }).eq('id', row.id).select('id');
      expect(bad.error?.code).toBe(CHECK_VIOLATION);
    });
  });

  describe('crit. 3: existing recipes keep their steps and times', () => {
    const dir = join(process.cwd(), 'supabase', 'migrations');
    const file = () => readdirSync(dir).find((f) => f.endsWith('_incomplete_recipes.sql'));

    it('the migration exists and contains no update or delete of recipe rows', () => {
      const name = file();
      expect(name, 'migration *_incomplete_recipes.sql').toBeTruthy();
      const body = readFileSync(join(dir, name!), 'utf8')
        .split('\n')
        .map((l) => l.replace(/--.*$/, ''))
        .join('\n');
      expect(body).not.toMatch(/\bupdate\s+(public\.)?recipes\b/i);
      expect(body).not.toMatch(/\bdelete\s+from\b/i);
      expect(body).not.toMatch(/\btruncate\b/i);
    });

    it('applying the migration over rows from before leaves their steps and times as they were', async () => {
      const name = file();
      expect(name).toBeTruthy();
      const migration = readFileSync(join(dir, name!), 'utf8');
      const client = new pg.Client({ connectionString: DB_URL });
      await client.connect();
      try {
        await client.query('begin');
        // Put the database back to the state before this migration (inside a transaction that is rolled back).
        await client.query(`alter table public.recipes
          drop constraint if exists recipes_prep_required,
          drop constraint if exists recipes_total_required`);
        await client.query(`alter table public.recipes
          add constraint recipes_prep_required check (prep_minutes is not null) not valid,
          add constraint recipes_total_required check (total_minutes is not null) not valid`);
        const old = [
          ['Oud A', ['Een.', 'Twee.'], 15, 45],
          ['Oud B', ['Alleen.'], 0, 0],
        ] as const;
        const ids: string[] = [];
        for (const [title, st, prep, total] of old) {
          const res = await client.query(
            `insert into public.recipes (title, ingredients, steps, prep_minutes, total_minutes, servings, author_id)
             values ($1, '[{"name":"Zout"}]'::jsonb, $2::jsonb, $3, $4, 4, $5) returning id`,
            [title, JSON.stringify(st), prep, total, a.id],
          );
          ids.push(res.rows[0].id as string);
        }
        const snapshot = async () =>
          (await client.query('select id, steps, prep_minutes, total_minutes from public.recipes where id = any($1) order by title', [ids])).rows;
        const before = await snapshot();
        await client.query(migration);
        expect(await snapshot()).toEqual(before);
        expect(before.map((r) => [r.prep_minutes, r.total_minutes])).toEqual([[15, 45], [0, 0]]);
      } finally {
        await client.query('rollback').catch(() => undefined);
        await client.end();
      }
    });
  });

  describe('crit. 6: the time filter leaves out recipes without that time (also inside the favourites)', () => {
    it('?prep=240 drops a recipe without prep time; without a filter it stays; same for total', async () => {
      const tag = `Filter ${Date.now()}`;
      const noPrep = await insertRecipe(a.client, { title: `${tag} zonder prep`, prep_minutes: null, total_minutes: 30 });
      const noTotal = await insertRecipe(a.client, { title: `${tag} zonder totaal`, prep_minutes: 10, total_minutes: null });
      const both = await insertRecipe(a.client, { title: `${tag} compleet`, prep_minutes: 10, total_minutes: 30 });
      const ids = (rows: Array<{ id: string }> | null) => (rows ?? []).map((r) => r.id).sort();
      const run = async (filter: { maxPrep: number | null; maxTotal: number | null }, scope: 'all' | 'fav') => {
        // The favourites list joins the favourites table (inner), and applies the same filter.
        const columns = (scope === 'fav' ? 'id, favorites!inner(recipe_id)' : 'id') as 'id';
        const q = a.client.from('recipes').select(columns).like('title', `${tag}%`);
        return ids((await applyTimeFilter(q, filter)).data as Array<{ id: string }> | null);
      };

      // Everything is a favourite of the author, so the favourites list is the same set.
      for (const r of [noPrep, noTotal, both]) await a.client.from('favorites').insert({ recipe_id: r.id });

      for (const scope of ['all', 'fav'] as const) {
        expect(await run({ maxPrep: null, maxTotal: null }, scope)).toEqual([noPrep.id, noTotal.id, both.id].sort());
        expect(await run({ maxPrep: 240, maxTotal: null }, scope)).toEqual([noTotal.id, both.id].sort());
        expect(await run({ maxPrep: null, maxTotal: 240 }, scope)).toEqual([noPrep.id, both.id].sort());
      }
    });
  });
});
