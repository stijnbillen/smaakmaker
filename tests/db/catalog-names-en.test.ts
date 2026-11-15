import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminClient,
  anonClient,
  assertSupabaseUp,
  createTestUser,
  deleteTestUser,
  insertRecipe,
  makeAdmin,
  type TestUser,
} from '../helpers/supabase-admin';
import { sql } from '../helpers/pg';

// T-039 / R-040 against the local Supabase: English (name_en) as third language of ingredients, units, tags and equipment.
// Invented items ("qzvk...") for everything that changes; the starting list is only read.
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_PARAMETER = '22023';

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const nul = (s: string | null) => (s === null ? 'null' : lit(s));
const arr = (items: string[]) => `array[${items.map(lit).join(',')}]::text[]`;
const suffix = () => Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6) || 'abc';
const codeOf = (e: unknown) => (e as { code?: string }).code ?? 'unknown';

type Kind = 'ingredient' | 'unit';
const tableOf = (k: Kind) => (k === 'ingredient' ? 'ingredients' : 'units');
const keysOf = (k: Kind) => (k === 'ingredient' ? 'ingredient_keys' : 'unit_keys');
const colOf = (k: Kind) => (k === 'ingredient' ? 'ingredient_id' : 'unit_id');

const DISH = ['dessert', 'soep', 'bijgerecht', 'tapas', 'hoofdgerecht', 'ontbijt', 'snack', 'saus'];
const TRAIT = ['winter', 'zomer', 'lente', 'herfst', 'licht', 'vegetarisch', 'veganistisch', 'glutenvrij', 'snel'];
const EQUIPMENT = ['oven', 'kookplaat', 'microgolfoven', 'airfryer', 'Thermomix', 'staafmixer', 'blender', 'keukenrobot', 'slowcooker', 'barbecue'];

describe('English as third language in the database (R-040)', () => {
  let a: TestUser;
  let b: TestUser;
  let boss: TestUser;
  const items: Array<{ table: string; id: string }> = [];
  const recipeIds: string[] = [];

  /** Insert through pg (the only way to set synonyms). Returns the new id, or the error code. */
  async function addItem(kind: Kind, it: { nl?: string | null; fr?: string | null; en?: string | null; syn?: string[] }): Promise<string> {
    const rows = await sql<{ id: string }>(
      `insert into public.${tableOf(kind)} (name_nl, name_fr, name_en, synonyms)
       values (${nul(it.nl ?? null)}, ${nul(it.fr ?? null)}, ${nul(it.en ?? null)}, ${arr(it.syn ?? [])}) returning id`,
    );
    items.push({ table: tableOf(kind), id: rows[0].id });
    return rows[0].id;
  }

  async function insertCode(kind: Kind, nl: string | null, fr: string | null, en: string | null): Promise<string | null> {
    try {
      const rows = await sql<{ id: string }>(
        `insert into public.${tableOf(kind)} (name_nl, name_fr, name_en) values (${nul(nl)}, ${nul(fr)}, ${nul(en)}) returning id`,
      );
      items.push({ table: tableOf(kind), id: rows[0].id });
      return null;
    } catch (e) {
      return codeOf(e);
    }
  }

  const keyOwner = async (kind: Kind, key: string) =>
    (await sql<{ id: string }>(`select ${colOf(kind)} as id from public.${keysOf(kind)} where key = ${lit(key)}`))[0]?.id;

  const seededId = async (kind: Kind, key: string) => {
    const id = await keyOwner(kind, key);
    if (!id) throw new Error(`${kind} ${key} not in the starting list`);
    return id;
  };

  beforeAll(async () => {
    await assertSupabaseUp();
    a = await createTestUser('ena');
    b = await createTestUser('enb');
    boss = await createTestUser('enboss');
    await makeAdmin(boss.id);
  });

  afterAll(async () => {
    if (recipeIds.length) await adminClient().from('recipes').delete().in('id', recipeIds);
    for (const i of items.reverse()) await sql(`delete from public.${i.table} where id = ${lit(i.id)}`).catch(() => undefined);
    for (const u of [a, b, boss]) if (u) await deleteTestUser(u);
  });

  describe('crit. 1: optional English name, at least one name, no loss', () => {
    it('an ingredient and a unit with only name_en can exist', async () => {
      const s = suffix();
      expect(await insertCode('ingredient', null, null, `qzvk${s}only`)).toBeNull();
      expect(await insertCode('unit', null, null, `qzvk${s}`)).toBeNull();
    });

    it.each(['ingredient', 'unit'] as const)('a %s with three empty names is refused (23514)', async (kind) => {
      expect(await insertCode(kind, null, null, null)).toBe(CHECK_VIOLATION);
      expect(await insertCode(kind, '  ', '', '   ')).toBe(CHECK_VIOLATION);
      // An empty English name alone is no name either.
      expect(await insertCode(kind, null, null, '')).toBe(CHECK_VIOLATION);
    });

    it.each([
      ['ingredient', 80],
      ['unit', 20],
    ] as const)('name_en of a %s: %i characters fit, one more is refused (23514)', async (kind, max) => {
      const s = suffix();
      expect(await insertCode(kind, null, null, s + 'x'.repeat(max - s.length))).toBeNull();
      expect(await insertCode(kind, null, null, s + 'y'.repeat(max + 1 - s.length))).toBe(CHECK_VIOLATION);
      // Characters, not bytes.
      expect(await insertCode(kind, null, null, s + 'é'.repeat(max - s.length))).toBeNull();
    });

    it.each([
      ['tags', (n: string) => `insert into public.tags (kind, name, name_key, name_en) values ('dish', ${lit('qzvk' + n)}, ${lit('qzvk' + n)}, `],
      ['equipment', (n: string) => `insert into public.equipment (name, name_key, name_en) values (${lit('qzvk' + n)}, ${lit('qzvk' + n)}, `],
    ] as const)('name_en of %s: 30 characters fit, 31 are refused (23514)', async (table, head) => {
      const s = suffix();
      const run = async (n: string, en: string) => {
        try {
          await sql(`${head(n)}${lit(en)})`);
          return null;
        } catch (e) {
          return codeOf(e);
        }
      };
      try {
        expect(await run(s + 'a', s + 'x'.repeat(30 - s.length))).toBeNull();
        expect(await run(s + 'b', s + 'y'.repeat(31 - s.length))).toBe(CHECK_VIOLATION);
      } finally {
        await sql(`delete from public.${table} where name_key like ${lit('qzvk' + s + '%')}`);
      }
    });

    it('running the seed merge again loses no data: recipe jsonb, tags, equipment and row counts stay equal', async () => {
      const ui = await seededId('ingredient', 'ui');
      const gram = (await sql<{ id: string }>(`select id from public.units where name_nl = 'gram' limit 1`))[0]?.id;
      const s = suffix();
      const recipe = await insertRecipe(a.client, {
        title: `Migratie ${s}`,
        ingredients: [
          { name: 'ui', quantity: 2, unit: 'stuk', ingredient_id: ui },
          ...(gram ? [{ name: 'zout', quantity: 5, unit: 'gram', unit_id: gram }] : []),
          { name: `vrije tekst ${s}`, quantity: 1, unit: 'snuf' },
        ],
        dish_tags: ['soep'],
        trait_tags: ['vegetarisch'],
        equipment: ['oven', 'staafmixer'],
      });
      recipeIds.push(recipe.id);
      const snap = async () =>
        JSON.stringify({
          recipe: (await sql(`select ingredients, dish_tags, trait_tags, equipment from public.recipes where id = ${lit(recipe.id)}`))[0],
          counts: (
            await sql(
              `select (select count(*) from public.ingredients) as i, (select count(*) from public.units) as u,
                      (select count(*) from public.tags) as t, (select count(*) from public.equipment) as e`,
            )
          )[0],
        });
      const before = await snap();
      await sql(`select public.merge_seeded_names()`);
      expect(await snap()).toBe(before);
    });
  });

  describe('crit. 2: the starting lists in English', () => {
    it('has at least 150 ingredients and 25 units with name_en', async () => {
      const i = await sql<{ n: string }>(`select count(*) as n from public.ingredients where name_en is not null and name_nl is not null`);
      const u = await sql<{ n: string }>(`select count(*) as n from public.units where name_en is not null and name_nl is not null`);
      expect(Number(i[0].n)).toBeGreaterThanOrEqual(150);
      expect(Number(u[0].n)).toBeGreaterThanOrEqual(25);
    });

    it('every start tag and every start equipment item has name_en', async () => {
      const tags = await sql<{ name: string; name_en: string | null }>(
        `select name, name_en from public.tags where name in (${[...DISH, ...TRAIT].map(lit).join(',')})`,
      );
      expect(tags.length).toBeGreaterThanOrEqual(DISH.length + TRAIT.length);
      for (const t of tags) expect(t.name_en, `tag ${t.name}`).toBeTruthy();
      const gear = await sql<{ name: string; name_en: string | null }>(
        `select name, name_en from public.equipment where name in (${EQUIPMENT.map(lit).join(',')})`,
      );
      expect(gear).toHaveLength(EQUIPMENT.length);
      for (const g of gear) expect(g.name_en, `equipment ${g.name}`).toBeTruthy();
    });

    it('the examples are there: potato, tbsp/tablespoon, tsp/teaspoon, clove, soup, oven, stick blender', async () => {
      const ing = await sql<{ name_en: string }>(`select name_en from public.ingredients where name_nl = 'aardappel'`);
      expect(ing[0].name_en).toBe('potato');
      const unit = async (nl: string) =>
        (await sql<{ name_en: string; synonyms: string[] }>(`select name_en, synonyms from public.units where name_nl = ${lit(nl)}`))[0];
      expect((await unit('el')).name_en).toBe('tbsp');
      expect((await unit('el')).synonyms).toContain('tablespoon');
      expect((await unit('tl')).name_en).toBe('tsp');
      expect((await unit('tl')).synonyms).toContain('teaspoon');
      expect((await unit('teentje')).name_en).toBe('clove');
      const tag = await sql<{ name_en: string }>(`select name_en from public.tags where kind = 'dish' and name = 'soep'`);
      expect(tag[0].name_en).toBe('soup');
      const gear = async (nl: string) => (await sql<{ name_en: string }>(`select name_en from public.equipment where name = ${lit(nl)}`))[0].name_en;
      expect(await gear('oven')).toBe('oven');
      expect(await gear('staafmixer')).toBe('stick blender');
    });

    it('"tablespoon" finds the unit el in any language (synonyms are language neutral)', async () => {
      expect(await keyOwner('unit', 'tablespoon')).toBe(await keyOwner('unit', 'el'));
      expect(await keyOwner('unit', 'tbsp')).toBe(await keyOwner('unit', 'el'));
    });

    it('a plain user cannot change name_en of a tag or of equipment (no update right)', async () => {
      const t = await a.client.from('tags').update({ name_en: 'hacked' }).eq('name', 'soep');
      expect(t.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      const e = await a.client.from('equipment').update({ name_en: 'hacked' }).eq('name', 'oven');
      expect(e.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      expect(await sql(`select 1 from public.tags where name_en = 'hacked'`)).toHaveLength(0);
    });

    it('a plain user cannot insert a tag or equipment with a name_en either', async () => {
      const t = await a.client.from('tags').insert({ kind: 'dish', name: `qzvk${suffix()}`, name_key: 'qzvkx', name_en: 'x' });
      expect(t.error).not.toBeNull();
      const e = await a.client.from('equipment').insert({ name: `qzvk${suffix()}`, name_key: 'qzvky', name_en: 'y' });
      expect(e.error).not.toBeNull();
    });

    it('there is no admin function for tags or equipment (owner decision, VRAGEN.md T-039)', async () => {
      const rows = await sql<{ proname: string }>(
        `select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and proname like 'admin\\_%' and (proname like '%tag%' or proname like '%equipment%')`,
      );
      expect(rows.map((r) => r.proname)).toEqual([]);
      const res = await boss.client.rpc('admin_update_catalog', {
        p_kind: 'tag',
        p_id: (await sql<{ id: string }>(`select id from public.tags limit 1`))[0].id,
        p_name_nl: 'x',
        p_name_fr: null,
        p_name_en: 'x',
        p_synonyms: [],
      });
      expect(res.error).not.toBeNull();
    });
  });

  describe('crit. 4: items of users', () => {
    it.each([
      ['add_ingredient', 'ingredients'],
      ['add_unit', 'units'],
    ] as const)('%s with lang "en" fills only name_en', async (rpc, table) => {
      const name = `qzvk${suffix()}`;
      const res = await a.client.rpc(rpc, { p_name: name, p_lang: 'en' });
      expect(res.error).toBeNull();
      const id = (res.data as Array<{ id: string }>)[0].id;
      items.push({ table, id });
      const rows = await sql<{ name_nl: string | null; name_fr: string | null; name_en: string | null }>(
        `select name_nl, name_fr, name_en from public.${table} where id = ${lit(id)}`,
      );
      expect(rows).toEqual([{ name_nl: null, name_fr: null, name_en: name }]);
    });

    it('add_unit with measure and factor also accepts "en"', async () => {
      const name = `qzvk${suffix()}`;
      const res = await a.client.rpc('add_unit', { p_name: name, p_lang: 'en', p_measure: 'volume', p_factor: 240 });
      expect(res.error).toBeNull();
      items.push({ table: 'units', id: (res.data as Array<{ id: string }>)[0].id });
      expect((await sql(`select 1 from public.units where name_en = ${lit(name)} and measure = 'volume'`))).toHaveLength(1);
    });

    it.each(['add_ingredient', 'add_unit'])('%s refuses a language other than nl, fr, en (22023)', async (rpc) => {
      const res = await a.client.rpc(rpc, { p_name: `qzvk${suffix()}`, p_lang: 'de' });
      expect(res.error?.code).toBe(INVALID_PARAMETER);
    });

    it('a direct insert of name_en into ingredients and units is allowed (column right), update is not', async () => {
      const s = suffix();
      const ins = await a.client.from('ingredients').insert({ name_en: `qzvkdirect${s}` });
      expect(ins.error).toBeNull();
      const row = (await sql<{ id: string }>(`select id from public.ingredients where name_en = ${lit('qzvkdirect' + s)}`))[0];
      items.push({ table: 'ingredients', id: row.id });
      await a.client.from('ingredients').update({ name_en: 'gekaapt' }).eq('id', row.id).select();
      expect(await sql(`select 1 from public.ingredients where id = ${lit(row.id)} and name_en = ${lit('qzvkdirect' + s)}`)).toHaveLength(1);
    });

    it('a tag or equipment that a recipe creates has no French and no English name', async () => {
      const tag = `Fondue${suffix()}`;
      const gear = `Raclette${suffix()}`;
      const recipe = await insertRecipe(a.client, { dish_tags: [tag], equipment: [gear] });
      recipeIds.push(recipe.id);
      const t = await adminClient().from('tags').select('name,name_fr,name_en').eq('name', tag);
      expect(t.data).toEqual([{ name: tag, name_fr: null, name_en: null }]);
      const e = await adminClient().from('equipment').select('name,name_fr,name_en').eq('name', gear);
      expect(e.data).toEqual([{ name: gear, name_fr: null, name_en: null }]);
    });
  });

  describe('crit. 5: search and suggestions over three languages', () => {
    const search = (terms: string[]) => a.client.rpc('search_recipes', { p_terms: terms, p_without: [], p_min: 1 });
    const ownHits = async (terms: string[], ids: string[]) => {
      const res = await search(terms);
      expect(res.error).toBeNull();
      return ((res.data ?? []) as Array<{ id: string }>).map((h) => h.id).filter((id) => ids.includes(id));
    };

    it('"onion" finds a recipe whose line is linked to "ui"; "ui" finds it too (English interface or not)', async () => {
      const s = suffix();
      const ui = await seededId('ingredient', 'ui');
      const r = await insertRecipe(a.client, { title: `Ui ${s}`, ingredients: [{ name: `gele knol ${s}`, quantity: 1, unit: 'stuk', ingredient_id: ui }] });
      recipeIds.push(r.id);
      expect(await ownHits(['onion'], [r.id])).toEqual([r.id]);
      expect(await ownHits(['ui'], [r.id])).toEqual([r.id]);
    });

    it('a part of an English name finds the recipe, like a part of a Dutch name', async () => {
      const s = suffix();
      const id = await addItem('ingredient', { nl: `qzvknl${s}`, en: `qzvkwhisked${s}` });
      const r = await insertRecipe(a.client, { title: `Deel ${s}`, ingredients: [{ name: `iets ${s}`, quantity: 1, unit: 'stuk', ingredient_id: id }] });
      recipeIds.push(r.id);
      expect(await ownHits([`qzvkwhisk`], [r.id])).toEqual([r.id]);
    });

    it('search_term_info gives the same item for "onion" in nl, fr and en', async () => {
      const ui = await seededId('ingredient', 'ui');
      for (const lang of ['nl', 'fr', 'en']) {
        const res = await a.client.rpc('search_term_info', { p_terms: ['onion'], p_lang: lang });
        expect(res.error, lang).toBeNull();
        const row = ((res.data ?? []) as Array<{ term: string; item_id: string | null }>).find((r) => r.term === 'onion');
        expect(row?.item_id, lang).toBe(ui);
      }
    });

    it('suggest_ingredients("potatoe") gives aardappel (distance 1) with the same id in nl, fr and en', async () => {
      const potato = await seededId('ingredient', 'aardappel');
      for (const lang of ['nl', 'fr', 'en']) {
        const res = await a.client.rpc('suggest_ingredients', { p_term: 'potatoe', p_autocomplete: false, p_lang: lang });
        expect(res.error, lang).toBeNull();
        const rows = (res.data ?? []) as Array<{ id: string; name_en: string | null; distance: number | null }>;
        const hit = rows.find((r) => r.id === potato);
        expect(hit, lang).toBeDefined();
        expect(Number(hit!.distance), lang).toBe(1);
        expect(hit!.name_en, lang).toBe('potato');
      }
    });

    it('suggest_ingredients and suggest_units accept "en", and "tablespoon" is an exact hit on el', async () => {
      const el = await seededId('unit', 'el');
      const res = await a.client.rpc('suggest_units', { p_term: 'tablespoon', p_autocomplete: false, p_lang: 'en' });
      expect(res.error).toBeNull();
      const rows = (res.data ?? []) as Array<{ id: string; match_kind: string }>;
      expect(rows.find((r) => r.id === el)?.match_kind).toBe('exact');
    });

    it('with p_lang "en", ties are sorted by the English name', async () => {
      const s = suffix();
      // Same score (same prefix); the Dutch order is the reverse of the English order.
      const first = await addItem('ingredient', { nl: `qzvkz${s}`, en: `qzvkprefix${s}a` });
      const second = await addItem('ingredient', { nl: `qzvka${s}`, en: `qzvkprefix${s}b` });
      const res = await a.client.rpc('suggest_ingredients', { p_term: `qzvkprefix${s}`, p_autocomplete: true, p_lang: 'en' });
      expect(res.error).toBeNull();
      const ids = ((res.data ?? []) as Array<{ id: string }>).map((r) => r.id).filter((id) => [first, second].includes(id));
      expect(ids).toEqual([first, second]);
    });
  });

  describe('crit. 6: "exists already" over three languages', () => {
    it('add_ingredient("Potato", "nl") returns aardappel with created = false and adds no row', async () => {
      const potato = await seededId('ingredient', 'aardappel');
      const before = await sql<{ n: string }>(`select count(*) as n from public.ingredients`);
      const res = await a.client.rpc('add_ingredient', { p_name: 'Potato', p_lang: 'nl' });
      expect(res.error).toBeNull();
      expect((res.data as Array<{ id: string; created: boolean }>)[0]).toMatchObject({ id: potato, created: false });
      expect((await sql<{ n: string }>(`select count(*) as n from public.ingredients`))[0].n).toBe(before[0].n);
    });

    it('add_unit("Tablespoon", "fr") returns el with created = false', async () => {
      const el = await seededId('unit', 'el');
      const res = await a.client.rpc('add_unit', { p_name: 'Tablespoon', p_lang: 'fr' });
      expect(res.error).toBeNull();
      expect((res.data as Array<{ id: string; created: boolean }>)[0]).toMatchObject({ id: el, created: false });
    });

    it("dish_tags ['Soup'] stores ['soep'] and creates no tag row", async () => {
      const res = await a.client.from('recipes').insert({
        title: `Soup ${Date.now()}`,
        ingredients: [{ name: 'Water' }],
        steps: ['Kook.'],
        prep_minutes: 5,
        total_minutes: 10,
        servings: 2,
        dish_tags: ['Soup'],
      }).select('id,dish_tags');
      expect(res.error).toBeNull();
      recipeIds.push(res.data![0].id as string);
      expect(res.data![0].dish_tags).toEqual(['soep']);
      expect(await sql(`select 1 from public.tags where kind = 'dish' and name_key = 'soup'`)).toHaveLength(0);
    });

    it("equipment ['stick blender'] stores ['staafmixer'] and creates no equipment row", async () => {
      const res = await a.client.from('recipes').insert({
        title: `Stick ${Date.now()}`,
        ingredients: [{ name: 'Water' }],
        steps: ['Mix.'],
        prep_minutes: 5,
        total_minutes: 10,
        servings: 2,
        equipment: ['stick blender'],
      }).select('id,equipment');
      expect(res.error).toBeNull();
      recipeIds.push(res.data![0].id as string);
      expect(res.data![0].equipment).toEqual(['staafmixer']);
      expect(await sql(`select 1 from public.equipment where name_key = 'stick blender'`)).toHaveLength(0);
    });

    it('the key check refuses a name equal to the English key of another item, and the other way round (23505)', async () => {
      const bad = async (query: string) => {
        try {
          await sql(query);
          return null;
        } catch (e) {
          return codeOf(e);
        }
      };
      const s = suffix();
      // "soup" is the English key of the tag soep.
      expect(await bad(`insert into public.tags (kind, name, name_key) values ('dish', 'Soup', 'soup')`)).toBe(UNIQUE_VIOLATION);
      // "soep" is the Dutch key of another tag: a new tag with that as English name.
      expect(await bad(`insert into public.tags (kind, name, name_key, name_en) values ('dish', ${lit('qzvk' + s)}, ${lit('qzvk' + s)}, 'Soep')`)).toBe(UNIQUE_VIOLATION);
      expect(await bad(`insert into public.equipment (name, name_key) values ('Stick Blender', 'stick blender')`)).toBe(UNIQUE_VIOLATION);
      expect(await bad(`insert into public.equipment (name, name_key, name_en) values (${lit('qzvk' + s)}, ${lit('qzvk' + s)}, 'Staafmixer')`)).toBe(UNIQUE_VIOLATION);
      await sql(`delete from public.tags where name_key like ${lit('qzvk' + s)}`);
      await sql(`delete from public.equipment where name_key like ${lit('qzvk' + s)}`);
    });

    it('the same key in two languages of one item is fine ("oven" is Dutch and English)', async () => {
      const rows = await sql<{ name: string; name_en: string }>(`select name, name_en from public.equipment where name = 'oven'`);
      expect(rows).toEqual([{ name: 'oven', name_en: 'oven' }]);
    });
  });

  describe('crit. 8 and 9: administration with the English name', () => {
    const update = (kind: Kind, id: string, nl: string | null, fr: string | null, en: string | null, syn: string[] = [], c = boss.client) =>
      c.rpc('admin_update_catalog', { p_kind: kind, p_id: id, p_name_nl: nl, p_name_fr: fr, p_name_en: en, p_synonyms: syn });
    const list = async (kind: Kind, term: string, lang: 'nl' | 'fr' | 'en' = 'nl') => {
      const res = await boss.client.rpc('admin_list_catalog', { p_kind: kind, p_term: term, p_lang: lang });
      expect(res.error, `list ${term}`).toBeNull();
      return (res.data ?? []) as Array<{ id: string; name_nl: string | null; name_fr: string | null; name_en: string | null }>;
    };

    it('admin_update_catalog saves the English name; the key then belongs to the item', async () => {
      const id = await addItem('ingredient', { nl: 'qzvkupdnl' });
      expect((await update('ingredient', id, 'qzvkupdnl', null, 'qzvkupden')).error).toBeNull();
      expect((await sql<{ name_en: string }>(`select name_en from public.ingredients where id = ${lit(id)}`))[0].name_en).toBe('qzvkupden');
      expect(await keyOwner('ingredient', 'qzvkupden')).toBe(id);
    });

    it('works for units, with the unit limit of 20 characters (23514 above)', async () => {
      const id = await addItem('unit', { nl: 'qzvkunl' });
      expect((await update('unit', id, 'qzvkunl', null, 'q'.repeat(20))).error).toBeNull();
      expect((await update('unit', id, 'qzvkunl', null, 'q'.repeat(21))).error?.code).toBe(CHECK_VIOLATION);
    });

    it('an English name whose key belongs to another item gives 23505 with that id in the detail, and changes nothing', async () => {
      const other = await addItem('ingredient', { nl: 'qzvkbezet' });
      const mine = await addItem('ingredient', { nl: 'qzvkmijn' });
      const res = await update('ingredient', mine, 'qzvkmijn', null, 'QZVKBEZET');
      expect(res.error?.code).toBe(UNIQUE_VIOLATION);
      expect(res.error?.details ?? '').toContain(other);
      expect((await sql<{ name_en: string | null }>(`select name_en from public.ingredients where id = ${lit(mine)}`))[0].name_en).toBeNull();
    });

    it('a plain user gets 42501 and nothing changes', async () => {
      const id = await addItem('ingredient', { nl: 'qzvkplain' });
      const res = await update('ingredient', id, 'qzvkplain', null, 'qzvkplainen', [], b.client);
      expect(res.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      expect((await sql<{ name_en: string | null }>(`select name_en from public.ingredients where id = ${lit(id)}`))[0].name_en).toBeNull();
    });

    it('admin_list_catalog returns name_en and finds an item by its English name', async () => {
      const id = await addItem('ingredient', { nl: 'qzvklistnl', en: 'qzvklistenglish' });
      const hit = (await list('ingredient', 'qzvklistenglish', 'en')).find((r) => r.id === id);
      expect(hit?.name_en).toBe('qzvklistenglish');
      expect((await list('ingredient', 'qzvklistenglish', 'nl')).map((r) => r.id)).toContain(id);
    });

    it('admin_merge_catalog keeps name_en of A as a synonym of B, next to its Dutch and French name and synonyms', async () => {
      const a1 = await addItem('ingredient', { nl: 'qzvkmnl', fr: 'qzvkmfr', en: 'qzvkmen', syn: ['qzvkmsyn'] });
      const b1 = await addItem('ingredient', { nl: 'qzvkmdoel' });
      const res = await boss.client.rpc('admin_merge_catalog', { p_kind: 'ingredient', p_from: a1, p_into: b1 });
      expect(res.error).toBeNull();
      const syn = (await sql<{ synonyms: string[] }>(`select synonyms from public.ingredients where id = ${lit(b1)}`))[0].synonyms.map((x) => x.toLowerCase());
      expect(syn).toEqual(expect.arrayContaining(['qzvkmnl', 'qzvkmfr', 'qzvkmen', 'qzvkmsyn']));
      expect(await keyOwner('ingredient', 'qzvkmen')).toBe(b1);
    });

    it('without a term and with p_lang "en", the list is sorted on coalesce(name_en, name_nl, name_fr)', async () => {
      // The Dutch order of these two is the reverse of the English order.
      await addItem('ingredient', { nl: 'aaaaqzvkvolg', en: 'zzzzqzvkvolg' });
      await addItem('ingredient', { nl: 'zzzzqzvkvolg2', en: 'aaaaqzvkvolg2' });
      const all = await list('ingredient', '', 'en');
      const shown = all.map((r) => (r.name_en || r.name_nl || r.name_fr || '').toLowerCase());
      expect(shown.indexOf('aaaaqzvkvolg2')).toBeGreaterThanOrEqual(0);
      expect(shown.indexOf('aaaaqzvkvolg2')).toBeLessThan(shown.indexOf('zzzzqzvkvolg'));
      expect(shown).toEqual([...shown].sort((x, y) => x.localeCompare(y, 'en')));
    });
  });

  describe('rights on the new functions', () => {
    it('anon cannot call the catalogue functions with "en"', async () => {
      const i = await anonClient().rpc('add_ingredient', { p_name: `qzvk${suffix()}`, p_lang: 'en' });
      expect(i.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      const s = await anonClient().rpc('suggest_ingredients', { p_term: 'potato', p_autocomplete: false, p_lang: 'en' });
      expect(s.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    });

    it('equipment_choices() returns name_en, so the filter and form can show it', async () => {
      const res = await a.client.rpc('equipment_choices');
      expect(res.error).toBeNull();
      const rows = res.data as Array<{ name: string; name_en: string | null }>;
      expect(rows.find((r) => r.name === 'staafmixer')?.name_en).toBe('stick blender');
    });
  });
});
