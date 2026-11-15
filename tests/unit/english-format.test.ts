import { afterEach, describe, expect, it } from 'vitest';
import { resetLanguage, useLanguage } from '../helpers/language';
import { formatDate, formatDateTime, formatDuration } from '../../src/lib/format';
import { formatQuantity, ingredientLine, parseQuantity } from '../../src/lib/recipe';
import { formatRecipeSize } from '../../src/lib/recipeSize';
import { formatRating } from '../../src/lib/reviews';
import { format, t } from '../../src/i18n/t';

// T-038 / R-035 crit. 5: number, time and date notation follow the language (en-GB for English).
// Dutch and French keep their comma; typing a quantity accepts comma and point in every language.
process.env.TZ = 'Europe/Brussels';

afterEach(resetLanguage);

describe('dates and durations in English (R-035 crit. 5)', () => {
  it('formatDate is "1 November 2026" (day first, capital month)', () => {
    useLanguage('en');
    expect(formatDate('2026-11-01T12:00:00Z')).toBe('1 November 2026');
  });

  it('keeps the Brussels day in English too', () => {
    useLanguage('en');
    expect(formatDate('2026-11-01T23:30:00Z')).toBe('2 November 2026');
  });

  it('formatDateTime is "9 November 2026 at 14:05"', () => {
    useLanguage('en');
    expect(formatDateTime('2026-11-09T13:05:00Z')).toBe('9 November 2026 at 14:05');
  });

  it('switching back to Dutch leaves no English formatter behind', () => {
    useLanguage('en');
    formatDate('2026-11-01T12:00:00Z');
    useLanguage('nl');
    expect(formatDate('2026-11-01T12:00:00Z')).toBe('1 november 2026');
  });

  it.each([
    [0, '0 min'],
    [45, '45 min'],
    [60, '1 h'],
    [90, '1 h 30 min'],
    [4320, '72 h'],
  ])('formatDuration(%s) is "%s"', (minutes, text) => {
    useLanguage('en');
    expect(formatDuration(minutes)).toBe(text);
  });
});

describe('quantities in English (R-035 crit. 5)', () => {
  it.each([
    [0.25, '0.25'],
    [1.5, '1.5'],
    [2, '2'],
    [1000, '1000'], // no thousands separator: it would be ambiguous when typed again
    [0.1 + 0.2, '0.3'],
  ])('formatQuantity(%s) is "%s" in English; Dutch and French keep the comma', (value, text) => {
    useLanguage('en');
    expect(formatQuantity(value)).toBe(text);
    useLanguage('nl');
    expect(formatQuantity(value)).toBe(text.replace('.', ','));
    useLanguage('fr');
    expect(formatQuantity(value)).toBe(text.replace('.', ','));
  });

  it.each(['nl', 'fr', 'en'] as const)('parseQuantity in %s reads comma and point alike', (lang) => {
    useLanguage(lang);
    expect(parseQuantity('0,25')).toEqual({ ok: true, value: 0.25 });
    expect(parseQuantity('0.25')).toEqual({ ok: true, value: 0.25 });
    expect(parseQuantity('1,5')).toEqual({ ok: true, value: 1.5 });
    expect(parseQuantity('1.5')).toEqual({ ok: true, value: 1.5 });
  });

  it('ingredientLine shows a decimal point in English', () => {
    useLanguage('en');
    expect(ingredientLine({ name: 'ei', quantity: 1 }, 4, 6)).toBe('1.5 ei');
    expect(ingredientLine({ name: 'zout', quantity: 0.01 }, 99, 1)).toContain('< 0.01');
  });
});

describe('recipe size and rating in English (R-035 crit. 5)', () => {
  it('formatRecipeSize is "1.3 of 2 MB" in English and "1,3 van 2 MB" in Dutch', () => {
    useLanguage('en');
    expect(formatRecipeSize(1_363_148)).toBe('1.3 of 2 MB');
    expect(formatRecipeSize(0)).toBe('0.0 of 2 MB');
    expect(formatRecipeSize(2_097_153)).toBe('2.1 of 2 MB');
    useLanguage('nl');
    expect(formatRecipeSize(1_363_148)).toBe('1,3 van 2 MB');
  });

  it('the rating on a tile reads "★ 4.3" in English and "★ 4,3" in Dutch', () => {
    useLanguage('en');
    expect(t('tiles.ratingValue').replace('{avg}', formatRating(4.3))).toBe('★ 4.3');
    expect(formatRating(4)).toBe('4.0');
    useLanguage('nl');
    expect(t('tiles.ratingValue').replace('{avg}', formatRating(4.3))).toBe('★ 4,3');
  });

  it('English texts for time units use the placeholders', () => {
    useLanguage('en');
    expect(format('time.hours', { h: 3 })).toBe('3 h');
    expect(format('time.minutes', { m: 5 })).toBe('5 min');
  });
});
