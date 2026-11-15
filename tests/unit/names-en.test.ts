import { describe, expect, it } from 'vitest';
import { displayName, suggestionLabel } from '../../src/lib/catalog';
import { addNamed, findItem, shownName, sortByShownName } from '../../src/lib/namedItems';
import { addTag } from '../../src/lib/tags';
import { addEquipment, shownName as shownEquipment } from '../../src/lib/equipment';
import nl from '../../src/i18n/nl.json';
import fr from '../../src/i18n/fr.json';
import en from '../../src/i18n/en.json';

// T-039 / R-040: the English name as third name of ingredients, units, tags and equipment.
type Names = { nameNl: string | null; nameFr: string | null; nameEn: string | null };
const item = (nameNl: string | null, nameFr: string | null, nameEn: string | null): Names & { id: string } => ({ id: '1', nameNl, nameFr, nameEn });
const tag = (name: string, nameFr: string | null, nameEn: string | null) => ({ name, nameFr, nameEn });

describe('displayName with English (R-040 crit. 3)', () => {
  const potato = item('aardappel', 'pomme de terre', 'potato');

  it('gives the name of the reader language in nl, fr and en', () => {
    expect(displayName(potato, 'nl')).toBe('aardappel');
    expect(displayName(potato, 'fr')).toBe('pomme de terre');
    expect(displayName(potato, 'en')).toBe('potato');
  });

  it('English without an English name falls back to Dutch, then French', () => {
    expect(displayName({ ...potato, nameEn: null }, 'en')).toBe('aardappel');
    expect(displayName({ ...potato, nameEn: null, nameNl: null }, 'en')).toBe('pomme de terre');
  });

  it('Dutch falls back nl → fr → en, French fr → nl → en', () => {
    expect(displayName(item(null, 'pomme de terre', 'potato'), 'nl')).toBe('pomme de terre');
    expect(displayName(item(null, null, 'potato'), 'nl')).toBe('potato');
    expect(displayName(item('aardappel', null, 'potato'), 'fr')).toBe('aardappel');
    expect(displayName(item(null, null, 'potato'), 'fr')).toBe('potato');
  });

  it('an item with only an English name shows it in all three languages', () => {
    for (const lang of ['nl', 'fr', 'en'] as const) expect(displayName(item(null, null, 'tempeh'), lang)).toBe('tempeh');
  });

  it('never shows the English name in nl or fr while a Dutch or French name exists (nl and fr stay as they are)', () => {
    expect(displayName(item('aardappel', 'pomme de terre', 'potato'), 'nl')).not.toBe('potato');
    expect(displayName(item(null, 'pomme de terre', 'potato'), 'nl')).not.toBe('potato');
    expect(displayName(item('aardappel', null, 'potato'), 'fr')).not.toBe('potato');
  });

  it('suggestionLabel shows "synonym → English name" in English when the hit came from another key', () => {
    const row = { ...item('aardappel', 'pomme de terre', 'potato'), matched: 'aardappel' };
    expect(suggestionLabel(row, 'en')).toBe('aardappel → potato');
    expect(suggestionLabel({ ...row, matched: 'Potato' }, 'en')).toBe('potato');
  });
});

describe('shownName of tags and equipment with English (R-040 crit. 3)', () => {
  const soup = tag('soep', 'soupe', 'soup');

  it('gives soup in English, soupe in French, soep in Dutch', () => {
    expect(shownName(soup, 'en')).toBe('soup');
    expect(shownName(soup, 'fr')).toBe('soupe');
    expect(shownName(soup, 'nl')).toBe('soep');
    expect(shownEquipment(tag('staafmixer', 'mixeur plongeant', 'stick blender'), 'en')).toBe('stick blender');
  });

  it('English without an English name falls back to the canonical Dutch name, then French', () => {
    expect(shownName(tag('soep', 'soupe', null), 'en')).toBe('soep');
    // A user item has one name for all languages (R-024): the canonical name.
    expect(shownName(tag('Fondue', null, null), 'en')).toBe('Fondue');
    expect(shownName(tag('Fondue', null, null), 'fr')).toBe('Fondue');
  });

  it('French falls back to the canonical name, and then to the English name only when nothing else is there', () => {
    expect(shownName(tag('soep', null, 'soup'), 'fr')).toBe('soep');
  });
});

describe('findItem / addNamed with an English name (R-040 crit. 6)', () => {
  const catalog = [tag('soep', 'soupe', 'soup'), tag('dessert', 'dessert', 'dessert')];

  it('finds an item by its English name, ignoring case and accents', () => {
    expect(findItem(catalog, 'SOUP')?.name).toBe('soep');
    expect(findItem(catalog, '  Soup ')?.name).toBe('soep');
    expect(findItem(catalog, 'soupe')?.name).toBe('soep');
    expect(findItem(catalog, 'soep')?.name).toBe('soep');
    expect(findItem(catalog, 'stew')).toBeUndefined();
  });

  it('typing "soup" while soep is selected adds nothing', () => {
    expect(addNamed(['soep'], catalog, 'soup')).toEqual(['soep']);
    expect(addTag(['soep'], catalog, 'Soup')).toEqual(['soep']);
  });

  it('typing "soup" selects the canonical name "soep", not a new tag', () => {
    expect(addNamed([], catalog, 'soup')).toEqual(['soep']);
    expect(addEquipment([], [tag('staafmixer', 'mixeur plongeant', 'stick blender')], 'Stick Blender')).toEqual(['staafmixer']);
  });

  it('an unknown name is still added trimmed', () => {
    expect(addNamed(['soep'], catalog, ' Fondue ')).toEqual(['soep', 'Fondue']);
  });
});

describe('sortByShownName in English (R-040 crit. 9)', () => {
  const oven = tag('oven', 'four', 'oven');
  const hob = tag('kookplaat', 'plaque de cuisson', 'hob');
  const stick = tag('staafmixer', 'mixeur plongeant', 'stick blender');

  it('sorts on the English name: hob < oven < stick blender (Dutch order is kookplaat < oven < staafmixer)', () => {
    expect(sortByShownName([stick, oven, hob], 'en').map((i) => i.name)).toEqual(['kookplaat', 'oven', 'staafmixer']);
    // Order flips against the Dutch one for these:
    const a = tag('aaa', null, 'zebra');
    const z = tag('zzz', null, 'apple');
    expect(sortByShownName([a, z], 'en').map((i) => i.name)).toEqual(['zzz', 'aaa']);
    expect(sortByShownName([a, z], 'nl').map((i) => i.name)).toEqual(['aaa', 'zzz']);
  });

  it('items without an English name sort on their fallback name, and the input is not changed', () => {
    const input = [tag('Fondue', null, null), tag('soep', 'soupe', 'soup'), tag('bijgerecht', null, 'side dish')];
    const copy = structuredClone(input);
    expect(sortByShownName(input, 'en').map((i) => shownName(i, 'en'))).toEqual(['Fondue', 'side dish', 'soup']);
    expect(input).toEqual(copy);
  });
});

describe('texts (R-040 crit. 10)', () => {
  it('catalogAdmin.nameEn exists in nl, fr and en with the agreed text', () => {
    expect((nl as Record<string, string>)['catalogAdmin.nameEn']).toBe('Engelse naam');
    expect((fr as Record<string, string>)['catalogAdmin.nameEn']).toBe('Nom anglais');
    expect((en as Record<string, string>)['catalogAdmin.nameEn']).toBe('English name');
  });
});
