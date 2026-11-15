import { afterEach, describe, expect, it } from 'vitest';
import { resetLanguage } from '../helpers/language';
import {
  draftFromRecord,
  parseMinutes,
  pruneDraft,
  toRow,
  validateRecipe,
  type RecipeDraft,
  type RecipeRecord,
} from '../../src/lib/recipe';
import { sortRecipes, type RecipeSort } from '../../src/lib/recipeSort';
import { variantDraft } from '../../src/lib/variant';
import nl from '../../src/i18n/nl.json';
import fr from '../../src/i18n/fr.json';

// T-035 / R-039: incomplete recipes. Title, servings and one ingredient stay required; steps and times are optional.
afterEach(resetLanguage);

const chars = (n: number, c = 'a') => c.repeat(n);
const draft = (over: Partial<RecipeDraft> = {}): RecipeDraft => ({
  title: 'Soep',
  prepMinutes: '10',
  totalMinutes: '20',
  servings: '4',
  source: '',
  note: '',
  ingredients: [{ name: 'Water', quantity: '', unit: '' }],
  steps: ['Kook het water.'],
  ...over,
});
const errors = (d: RecipeDraft) => validateRecipe(d).errors;

describe('crit. 1: steps are optional, a step stays 1-1000 characters, at most 40', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => `Stap ${i}`);

  it('0 steps: no errors.steps and the draft is ok', () => {
    const res = validateRecipe(draft({ steps: [] }));
    expect(res.errors.steps).toBeUndefined();
    expect(res.ok).toBe(true);
  });

  it('40 steps are fine; 41 give stepsTooMany', () => {
    expect(errors(draft({ steps: many(40) })).steps).toBeUndefined();
    expect(errors(draft({ steps: many(41) })).steps).toBe('stepsTooMany');
  });

  it('a step of 1000 characters is fine; 1001 gives stepInvalid on that row', () => {
    expect(validateRecipe(draft({ steps: [chars(1000)] })).ok).toBe(true);
    expect(errors(draft({ steps: ['ok', chars(1001)] })).stepRows).toEqual({ 1: 'stepInvalid' });
  });

  it('a new form with one empty step row is ok after pruneDraft', () => {
    const pruned = pruneDraft(draft({ steps: [''] })).draft;
    expect(pruned.steps).toEqual([]);
    expect(validateRecipe(pruned).ok).toBe(true);
  });

  it('title, servings and at least one ingredient stay required', () => {
    expect(errors(draft({ title: '' })).title).toBe('titleInvalid');
    expect(errors(draft({ servings: '' })).servings).toBeDefined();
    expect(errors(draft({ ingredients: [] })).ingredients).toBe('ingredientsRequired');
  });
});

describe('crit. 2: times are optional; empty is null, not 0; the order counts only when both are filled in', () => {
  const t = (prepMinutes: string, totalMinutes: string) => draft({ prepMinutes, totalMinutes });

  it.each(['', '   '])('parseMinutes("%s") is empty: ok, value null', (input) => {
    expect(parseMinutes(input)).toEqual({ ok: true, value: null });
  });

  it('parseMinutes("0") is the value 0, not empty', () => {
    expect(parseMinutes('0')).toEqual({ ok: true, value: 0 });
  });

  it('empty prep with total 30, the other way round, and both empty are ok', () => {
    expect(validateRecipe(t('', '30')).ok).toBe(true);
    expect(validateRecipe(t('30', '')).ok).toBe(true);
    expect(validateRecipe(t('', '')).ok).toBe(true);
  });

  it('prep 30 / total 29 gives totalBeforePrep; 30 / 30 is valid', () => {
    expect(errors(t('30', '29')).totalMinutes).toBe('totalBeforePrep');
    expect(validateRecipe(t('30', '30')).ok).toBe(true);
  });

  it.each(['4321', '-1', '1,5', 'abc'])('"%s" gives minutesInvalid, also when the other time is empty', (bad) => {
    expect(errors(t(bad, '')).prepMinutes).toBe('minutesInvalid');
    expect(errors(t('', bad)).totalMinutes).toBe('minutesInvalid');
  });

  it('toRow writes null for empty times and 0 for "0"', () => {
    const empty = toRow(t('', '  '));
    expect(empty.prep_minutes).toBeNull();
    expect(empty.total_minutes).toBeNull();
    const zero = toRow(t('0', '0'));
    expect(zero.prep_minutes).toBe(0);
    expect(zero.total_minutes).toBe(0);
  });

  it('draftFromRecord keeps empty and 0 apart', () => {
    const base = { title: 'Soep', ingredients: [{ name: 'Water' }], steps: ['Kook.'] };
    const empty = draftFromRecord({ ...base, prep_minutes: null, total_minutes: null } as never);
    expect([empty.prepMinutes, empty.totalMinutes]).toEqual(['', '']);
    const zero = draftFromRecord({ ...base, prep_minutes: 0, total_minutes: 0 } as never);
    expect([zero.prepMinutes, zero.totalMinutes]).toEqual(['0', '0']);
  });
});

describe('crit. 6: sorting puts recipes without a time last, in both directions', () => {
  interface Row {
    id: string;
    title: string;
    created_at: string;
    rating_avg: number | null;
    rating_count: number;
    prep_minutes: number | null;
    total_minutes: number | null;
  }
  const make = (column: 'prep_minutes' | 'total_minutes'): Row[] =>
    [30, null, 10, null, 60].map((m, i) => ({
      id: `id-${i}`,
      title: String(m ?? `leeg${i}`),
      created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
      rating_avg: null,
      rating_count: 0,
      prep_minutes: 5,
      total_minutes: 5,
      [column]: m,
    }));

  for (const [field, column] of [
    ['prep', 'prep_minutes'],
    ['total', 'total_minutes'],
  ] as const) {
    for (const direction of ['asc', 'desc'] as const) {
      it(`${field} ${direction}: the two rows with null are the last two`, () => {
        const sort: RecipeSort = { field, direction };
        const sorted = sortRecipes(make(column), sort, 'nl-BE');
        expect(sorted.slice(0, 3).every((r) => r[column] !== null)).toBe(true);
        expect(sorted.slice(3).every((r) => r[column] === null)).toBe(true);
      });
    }
  }
});

describe('crit. 8: the variant of an incomplete recipe is incomplete too', () => {
  it('variantDraft + pruneDraft + toRow: steps [], both times null', () => {
    const record = {
      id: 'src',
      authorId: 'u',
      authorName: 'A',
      createdAt: '2026-01-01T00:00:00Z',
      title: 'Kaal',
      ingredients: [{ name: 'Zout' }],
      steps: [],
      prepMinutes: null,
      totalMinutes: null,
      servings: 4,
      source: null,
      note: null,
      equipment: [],
      dishTags: [],
      traitTags: [],
      photos: [],
      variantOf: null,
      familyId: 'src',
      sourceTitle: null,
    } as unknown as RecipeRecord;
    const pruned = pruneDraft(variantDraft(record, new Map())).draft;
    expect(validateRecipe(pruned).ok).toBe(true);
    const row = toRow(pruned);
    expect(row.steps).toEqual([]);
    expect(row.prep_minutes).toBeNull();
    expect(row.total_minutes).toBeNull();
  });
});

describe('crit. 9: new texts exist in nl.json and fr.json, are not empty, and the old "required" texts are gone', () => {
  const NEW_KEYS = ['recipe.stepsMissing', 'time.prepMissing', 'time.totalMissing', 'photos.none', 'recipe.complete'];
  const files = { nl, fr } as Record<string, Record<string, string>>;

  for (const lang of ['nl', 'fr']) {
    it.each(NEW_KEYS)(`${lang}: "%s" exists and is not empty`, (key) => {
      expect(files[lang][key]?.trim()).toBeTruthy();
    });

    it(`${lang}: form.stepsRequired and form.minutesRequired are removed (no dead texts)`, () => {
      expect(files[lang]['form.stepsRequired']).toBeUndefined();
      expect(files[lang]['form.minutesRequired']).toBeUndefined();
    });
  }

  it('the Dutch texts are the ones from the requirement', () => {
    expect(files.nl['recipe.stepsMissing']).toBe('Bereiding nog niet ingevuld.');
    expect(files.nl['time.prepMissing']).toBe('Preptijd nog niet ingevuld.');
    expect(files.nl['time.totalMissing']).toBe('Totale tijd nog niet ingevuld.');
    expect(files.nl['photos.none']).toBe('Nog geen foto');
    expect(files.nl['recipe.complete']).toBe('Aanvullen');
  });

  it('nl.json and fr.json have the same keys', () => {
    expect(Object.keys(files.fr).sort()).toEqual(Object.keys(files.nl).sort());
  });
});
