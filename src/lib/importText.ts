// Pure reader of pasted recipe text (R-037): fixed rules, no AI, no Supabase. It finds the title, the
// servings, the ingredient lines and the steps. Whether a word after the quantity is a catalogue unit is
// decided later (import_match), so the reader only names a unit *candidate*.

import { INGREDIENT_NAME_MAX, MAX_INGREDIENTS, MAX_STEPS, QUANTITY_LIMIT, SERVINGS_MAX, SERVINGS_MIN, STEP_MAX, TITLE_MAX, UNIT_MAX } from './recipe';

export interface ParsedLine {
  quantity: number | null;
  /** The word right after the quantity, when it could be a unit; the import moves it back into the name if it is none. */
  unitText: string | null;
  name: string;
}

export interface ParsedRecipe {
  title: string;
  /** Null when the text names no servings. */
  servings: number | null;
  lines: ParsedLine[];
  steps: string[];
}

/** Cuts in code points, so an emoji is never split (the database counts code points too). */
export function cutCodePoints(text: string, max: number): string {
  const points = Array.from(text);
  return points.length <= max ? text : points.slice(0, max).join('');
}

/**
 * Unit words that are known but have no catalogue item. A word in this list becomes a free-text unit; any
 * other word after the quantity that is no catalogue unit stays part of the name ("1 large carrot").
 * Words that are in the catalogue do not belong here.
 */
export const FREE_UNIT_WORDS: ReadonlySet<string> = new Set([
  'handful', 'handfuls', 'dash', 'dashes', 'oz', 'ounce', 'ounces', 'lb', 'lbs', 'pound', 'pounds',
  'pint', 'pints', 'quart', 'quarts', 'poignee', 'poignees', 'poignée', 'poignées', 'bunch', 'bunches',
  'can', 'cans', 'tin', 'tins', 'slice', 'slices', 'drop', 'drops', 'knob', 'knobs',
]);

const INGREDIENT_HEADINGS = new Set(['ingredients', 'ingredienten']);
const METHOD_HEADINGS = new Set(['method', 'instructions', 'directions', 'bereiding', 'preparation']);
const FRACTIONS: Record<string, number> = { '½': 1 / 2, '⅓': 1 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅔': 2 / 3, '⅛': 1 / 8 };
const FRACTION_CHARS = Object.keys(FRACTIONS).join('');

const stripAccents = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** A heading is a line of only the heading word: punctuation, emoji and ":" do not count, case does not either. */
function headingWord(line: string): string {
  return stripAccents(line.toLowerCase()).replace(/[^\p{L}\s]/gu, '').replace(/\s+/g, ' ').trim();
}

const isHashtag = (line: string): boolean => line.startsWith('#');
const isLinkOnly = (line: string): boolean => /^https?:\/\/\S+$/i.test(line);
const isSeeLess = (line: string): boolean => /^(?:minder weergeven|see less|voir moins)$/i.test(line);
const isStepLine = (line: string): boolean => /^(?:\d+[.)](?:\s|$)|step\s+\d+\b)/i.test(line);
const BULLET = /^[*•-]\s+/;
const startsWithQuantity = (line: string): boolean => new RegExp(`^(?:\\d|[${FRACTION_CHARS}])`).test(line);

/** The servings of a "Serves 4" style line; `undefined` when the line is no servings line. null: a number out of range. */
function servingsOf(line: string): number | null | undefined {
  const m =
    /^(?:serves|makes)\s+(\d+)[\s.:!]*$/i.exec(line) ??
    /^(?:voor|pour)\s+(\d+)\s+(?:personen|personnes)[\s.:!]*$/i.exec(line) ??
    /^(\d+)\s+portions?[\s.:!]*$/i.exec(line);
  if (!m) return undefined;
  const n = Number(m[1]);
  return n >= SERVINGS_MIN && n <= SERVINGS_MAX ? n : null;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
const toNumber = (s: string): number => Number(s.replace(',', '.'));

/** A number at the start of `text`: whole, decimal, fraction or mixed. Returns its value and what is left. */
function leadingNumber(text: string): { value: number; rest: string } | null {
  let m = /^(\d+)\s*([½⅓¼¾⅔⅛])/.exec(text);
  if (m) return { value: Number(m[1]) + FRACTIONS[m[2]], rest: text.slice(m[0].length) };
  m = /^(\d+)\s+(\d+)\/(\d+)(?!\d)/.exec(text);
  if (m && Number(m[3]) > 0) return { value: Number(m[1]) + Number(m[2]) / Number(m[3]), rest: text.slice(m[0].length) };
  m = /^(\d+)\/(\d+)(?!\d)/.exec(text);
  if (m && Number(m[2]) > 0) return { value: Number(m[1]) / Number(m[2]), rest: text.slice(m[0].length) };
  m = /^([½⅓¼¾⅔⅛])/.exec(text);
  if (m) return { value: FRACTIONS[m[1]], rest: text.slice(1) };
  m = /^(\d+(?:[.,]\d+)?)/.exec(text);
  if (m) return { value: toNumber(m[1]), rest: text.slice(m[0].length) };
  return null;
}

/** "2-3", "2–3" and "2 to 3": the lowest number counts. */
function leadingQuantity(text: string): { value: number; rest: string } | null {
  const first = leadingNumber(text);
  if (!first) return null;
  const range = /^(?:\s*[-–—]\s*|\s+to\s+)(?=[\d½⅓¼¾⅔⅛])/i.exec(first.rest);
  if (range) {
    const second = leadingNumber(first.rest.slice(range[0].length));
    if (second) return { value: Math.min(first.value, second.value), rest: second.rest };
  }
  return first;
}

function parseIngredient(raw: string): ParsedLine | null {
  const text = raw.replace(BULLET, '').trim();
  if (text === '') return null;
  const q = startsWithQuantity(text) ? leadingQuantity(text) : null;
  if (!q) return { quantity: null, unitText: null, name: cutCodePoints(text, INGREDIENT_NAME_MAX) };
  const value = round2(q.value);
  const quantity = value > 0 && value < QUANTITY_LIMIT ? value : null;
  const rest = q.rest.trim();
  if (rest === '') return null; // a bare number is no ingredient
  const space = rest.search(/\s/);
  const token = space === -1 ? rest : rest.slice(0, space);
  // Only a plain word can be a unit ("tsp.", "Tbsp"); "onion," or "sun-dried" belong to the name.
  if (/^\p{L}+\.?$/u.test(token) && Array.from(token.replace(/\.$/, '')).length <= UNIT_MAX) {
    const unitText = token.replace(/\.$/, '');
    return { quantity, unitText, name: cutCodePoints(space === -1 ? '' : rest.slice(space).trim(), INGREDIENT_NAME_MAX) };
  }
  return { quantity, unitText: null, name: cutCodePoints(rest, INGREDIENT_NAME_MAX) };
}

const stepText = (line: string): string =>
  cutCodePoints(line.replace(/^(?:\d+[.)]|step\s+\d+[.:)]?)\s*/i, '').trim(), STEP_MAX);

type State = 'before' | 'list' | 'method' | 'after';

export function parseRecipeText(text: string): ParsedRecipe {
  // Split on "\n" only: trim() removes the "\r" of a Windows line end (a doubled "\r" must not make an empty line).
  const all = text.split('\n').map((l) => l.trim());
  const titleIndex = all.findIndex((l) => l !== '');
  if (titleIndex === -1) return { title: '', servings: null, lines: [], steps: [] };

  const lines: ParsedLine[] = [];
  const steps: string[] = [];
  let servings: number | null = null;
  let state: State = 'before';
  // Decided by the first ingredient line: a bullet list only holds bulleted lines, any other list runs to its end.
  let bulleted: boolean | null = null;
  let seen = false; // an ingredient line was read: blank lines after a bare heading are skipped until then

  const addStep = (line: string): void => {
    const step = stepText(line);
    if (step !== '' && steps.length < MAX_STEPS) steps.push(step);
  };
  const takeServings = (n: number | null): void => {
    if (servings === null && n !== null) servings = n;
  };
  const isEnd = (line: string): boolean => isHashtag(line) || isLinkOnly(line) || isSeeLess(line);

  for (let i = titleIndex + 1; i < all.length; i++) {
    const line = all[i];
    const sv = servingsOf(line);
    const heading = headingWord(line);
    const isMethod = line !== '' && METHOD_HEADINGS.has(heading);

    if (state === 'before') {
      if (sv !== undefined) takeServings(sv);
      else if (INGREDIENT_HEADINGS.has(heading)) state = 'list';
      else if (isMethod) state = 'method';
      else if (BULLET.test(line) || (startsWithQuantity(line) && !isStepLine(line))) {
        state = 'list';
        i--; // read this line again as the first ingredient line
      }
      continue;
    }

    if (state === 'list') {
      if (sv !== undefined) {
        takeServings(sv);
        continue;
      }
      if (line === '' && !seen) continue;
      if (line === '' || isEnd(line) || isStepLine(line) || (bulleted === true && !BULLET.test(line))) {
        state = 'after';
        i--;
        continue;
      }
      if (isMethod) {
        state = 'method';
        continue;
      }
      const parsed = parseIngredient(line);
      if (!parsed) continue;
      if (bulleted === null) bulleted = BULLET.test(line);
      seen = true;
      if (lines.length < MAX_INGREDIENTS) lines.push(parsed);
      continue;
    }

    if (state === 'method') {
      if (isEnd(line)) state = 'after';
      else if (line !== '') addStep(line);
      continue;
    }

    // after the list: only numbered lines and a method heading matter
    if (sv !== undefined) takeServings(sv);
    else if (isMethod) state = 'method';
    else if (isStepLine(line)) addStep(line);
  }

  return { title: cutCodePoints(all[titleIndex], TITLE_MAX), servings, lines, steps };
}
