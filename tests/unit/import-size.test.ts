import { describe, expect, it } from 'vitest';
import { emptyDraft, toRow, type RecipeDraft, type RecipeRecord } from '../../src/lib/recipe';
import { recipeTextBytes } from '../../src/lib/recipeSize';
import { variantDraft } from '../../src/lib/variant';
import { IMPORT_BASE, IMPORT_SIZE_CASES } from '../fixtures/import-size-cases';

// T-040 / R-037 crit. 13 and 14 (client side). The database side lives in tests/db/recipe-import.test.ts and
// uses the same fixture numbers, so client and database count the same bytes.
const withOriginal = (originalText: string | undefined): RecipeDraft =>
  Object.assign(
    {
      ...emptyDraft(),
      title: IMPORT_BASE.title,
      ingredients: [{ name: IMPORT_BASE.ingredientName, quantity: '', unit: '' }],
      steps: [IMPORT_BASE.step],
    },
    originalText === undefined ? {} : { originalText },
  );

describe('crit. 13: recipeTextBytes counts the original text (2 MB limit, same count as the database)', () => {
  it('without an original text the base recipe is 13 bytes', () => {
    expect(recipeTextBytes(withOriginal(undefined))).toBe(IMPORT_BASE.bytes);
  });

  for (const c of IMPORT_SIZE_CASES) {
    it(`shared case "${c.name}" = ${c.bytes}`, () => {
      expect(recipeTextBytes(withOriginal(c.originalText))).toBe(c.bytes);
    });
  }
});

describe('crit. 14: an edit never sends the original text', () => {
  it('toRow of a draft without originalText has no original_text key (the update path stays as it is)', () => {
    expect(toRow(withOriginal(undefined))).not.toHaveProperty('original_text');
  });

  it('toRow of a draft with originalText writes it unchanged (insert path)', () => {
    const text = '  Regel 1\r\nregel 2\n ';
    expect((toRow(withOriginal(text)) as unknown as Record<string, unknown>).original_text).toBe(text);
  });
});

describe('crit. 14: a variant does not copy the original text', () => {
  it('variantDraft leaves originalText out, also when the source has one', () => {
    const record = {
      id: 'src-1',
      authorId: 'a',
      authorName: 'A',
      createdAt: '2026-01-01T00:00:00Z',
      title: 'Soep',
      ingredients: [{ name: 'Zout' }],
      steps: ['Meng.'],
      prepMinutes: null,
      totalMinutes: null,
      servings: 1,
      source: null,
      note: null,
      equipment: [],
      dishTags: [],
      traitTags: [],
      photos: [],
      variantOf: null,
      familyId: 'src-1',
      sourceTitle: null,
      originalText: 'De originele tekst',
      original_text: 'De originele tekst',
    } as unknown as RecipeRecord;
    const draft = variantDraft(record, new Map()) as RecipeDraft & { originalText?: string };
    expect(draft.originalText).toBeUndefined();
    expect(JSON.stringify(draft)).not.toContain('De originele tekst');
  });
});
