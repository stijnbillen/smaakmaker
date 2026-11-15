// Keys of the ingredient and unit catalogues (R-018). No Supabase import, so unit tests load it without
// environment variables.
import type { Language } from '../i18n/language';

/** Same idea as the database's item_key(): trimmed, lower case, no accents, runs of whitespace as one space. */
export function itemKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** A line's pointer to a catalogue item, with the key of the text at the time it was loaded. */
export interface IngredientRef {
  id: string;
  key: string;
}

/** A catalogue item as the screens use it: the id and the three names (each may be missing). */
export interface CatalogItem {
  id: string;
  nameNl: string | null;
  nameFr: string | null;
  nameEn: string | null;
}

/** The name in the reader's language, then the fallbacks: en -> nl -> fr, nl -> fr -> en, fr -> nl -> en. */
export function pickName(nl: string | null, fr: string | null, en: string | null, lang: Language): string {
  const order = lang === 'en' ? [en, nl, fr] : lang === 'fr' ? [fr, nl, en] : [nl, fr, en];
  return order.find((n) => !!n) || '';
}

/** The name in the interface language; when that one is missing, the next one (see pickName). */
export function displayName(item: CatalogItem, lang: Language): string {
  return pickName(item.nameNl, item.nameFr, item.nameEn, lang);
}

/** A suggestion row, as much as the label needs (structurally the same as `Suggestion` of suggest.ts). */
interface LabelRow extends CatalogItem {
  matched: string;
}

/** "name", or "synonym → name" when the hit came from another key than the shown name. */
export function suggestionLabel(row: LabelRow, lang: Language): string {
  const name = displayName(row, lang);
  return itemKey(row.matched) === itemKey(name) ? name : `${row.matched} → ${name}`;
}
