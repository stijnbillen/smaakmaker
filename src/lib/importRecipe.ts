import { displayName, type CatalogItem } from './catalog';
import { getLanguage } from '../i18n/language';
import { cutCodePoints, FREE_UNIT_WORDS, parseRecipeText, type ParsedLine } from './importText';
import { emptyDraft, INGREDIENT_NAME_MAX, SOURCE_MAX, validateRecipe, type IngredientDraft, type RecipeDraft } from './recipe';
import { checkRecipeSize, recipeTextBytes } from './recipeSize';
import { createRecipe, newSaveSession, type SaveSession } from './recipes';
import { supabase } from './supabase';

/** The most characters (code points) of a pasted text; the database enforces the same limit. */
export const ORIGINAL_TEXT_MAX = 10_000;

export type ImportResult =
  | { status: 'ok'; id: string }
  | { status: 'tooLong' }
  | { status: 'noIngredients' }
  | { status: 'tooLarge' }
  | { status: 'error'; error: unknown; httpStatus: number | undefined };

interface MatchRow {
  kind: 'ingredient' | 'unit';
  term: string;
  id: string;
  name_nl: string | null;
  name_fr: string | null;
  name_en: string | null;
}

const asItem = (r: MatchRow): CatalogItem => ({ id: r.id, nameNl: r.name_nl, nameFr: r.name_fr, nameEn: r.name_en });

/** The name of a line when its unit candidate turns out to be a plain word of the name ("2 celery sticks"). */
const joinedName = (line: ParsedLine): string => cutCodePoints([line.unitText, line.name].filter(Boolean).join(' '), INGREDIENT_NAME_MAX);

/**
 * Builds the draft of an import from the parsed lines and the catalogue matches: a catalogue unit or ingredient
 * becomes a link, a word of FREE_UNIT_WORDS a free-text unit, and anything else stays text of the name.
 */
export function draftFromParsed(
  text: string,
  link: string,
  parsed: ReturnType<typeof parseRecipeText>,
  matches: readonly MatchRow[],
): RecipeDraft {
  const lang = getLanguage();
  const found = new Map<string, CatalogItem>();
  for (const m of matches) found.set(`${m.kind}:${m.term}`, asItem(m));

  const ingredients = parsed.lines.map((line): IngredientDraft => {
    const unitItem = line.unitText ? found.get(`unit:${line.unitText}`) : undefined;
    const freeUnit = !unitItem && line.unitText && line.name !== '' && FREE_UNIT_WORDS.has(line.unitText.toLowerCase()) ? line.unitText : undefined;
    // A unit without a name after it ("2 el") is no unit: the word is the name.
    const hasUnit = (unitItem || freeUnit) && line.name !== '';
    const nameText = hasUnit ? line.name : joinedName(line);
    const ingredient = found.get(`ingredient:${nameText}`);
    const row: IngredientDraft = {
      name: ingredient ? displayName(ingredient, lang) || nameText : nameText,
      quantity: line.quantity === null ? '' : String(line.quantity),
      unit: hasUnit ? (unitItem ? displayName(unitItem, lang) || line.unitText! : freeUnit!) : '',
    };
    if (ingredient) row.ingredient = ingredient;
    if (hasUnit && unitItem) row.unitItem = unitItem;
    return row;
  });

  return {
    ...emptyDraft(),
    title: parsed.title,
    servings: String(parsed.servings ?? 1),
    // A link that does not fit in Bron is left out; the recipe is saved anyway.
    source: [...link].length <= SOURCE_MAX ? link : '',
    ingredients,
    steps: parsed.steps,
    originalText: text,
  };
}

/**
 * Reads the pasted text, matches it with the catalogues in one read-only call, and saves the recipe at once
 * with the original text. Nothing is ever added to the catalogues.
 */
export async function importRecipe(text: string, link: string, session: SaveSession = newSaveSession()): Promise<ImportResult> {
  if ([...text].length > ORIGINAL_TEXT_MAX) return { status: 'tooLong' };
  const parsed = parseRecipeText(text);
  if (parsed.lines.length === 0) return { status: 'noIngredients' };

  // Both readings of a line are offered: the name without its unit candidate, and the whole text.
  const unitTerms = new Set<string>();
  const nameTerms = new Set<string>();
  for (const line of parsed.lines) {
    if (line.unitText) unitTerms.add(line.unitText);
    if (line.name !== '') nameTerms.add(line.name);
    const whole = joinedName(line);
    if (whole !== '') nameTerms.add(whole);
  }
  const res = await supabase.rpc('import_match', { p_ingredients: [...nameTerms], p_units: [...unitTerms] });
  if (res.error) return { status: 'error', error: res.error, httpStatus: res.status };

  const draft = draftFromParsed(text, link.trim(), parsed, (res.data ?? []) as unknown as MatchRow[]);
  if (!validateRecipe(draft).ok) return { status: 'noIngredients' };
  if (checkRecipeSize(recipeTextBytes(draft), []) !== 'ok') return { status: 'tooLarge' };

  const saved = await createRecipe(draft, session);
  if (saved.sizeProblem) return { status: 'tooLarge' };
  if (saved.error || !saved.id) return { status: 'error', error: saved.error, httpStatus: saved.status };
  return { status: 'ok', id: saved.id };
}
