import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cutCodePoints, parseRecipeText } from '../../src/lib/importText';

// T-040 / R-037 crit. 3, 4, 5, 6, 7, 8 and 9 (name length): the pure reader of pasted recipe text.
// The reader keeps no Supabase knowledge: whether a word after the quantity is a unit from the database is
// decided later (import_match). So for a line like "2 celery sticks" the reader may call "celery" the unit
// candidate; these tests therefore compare "unit text + name" as one string wherever the unit is not
// a known unit (crit. 8: the word moves back into the name), and compare both separately when it is.
const minestrone = readFileSync('tests/fixtures/import-minestrone.txt', 'utf8');
const onionSauce = readFileSync('tests/fixtures/import-onion-sauce.txt', 'utf8');

type Line = { quantity: number | null; unitText: string | null; name: string };
const rest = (l: Line): string => [l.unitText, l.name].filter((s) => s && s.trim() !== '').join(' ');
const unitOf = (l: Line): string | undefined => l.unitText?.toLowerCase();

/** A recipe text with a heading, so that `body` lines (any shape) form the list. */
const withList = (...body: string[]): string => ['Titel', 'Ingredients', ...body].join('\n');
const linesOf = (text: string): Line[] => parseRecipeText(text).lines as Line[];

describe('crit. 3: the title is the first non-empty line, at most 100 code points', () => {
  it('skips empty lines and spaces in front, and trims the end', () => {
    expect(parseRecipeText('\n   \n\t  Soep met ui   \nIngredients\n1 ui').title).toBe('Soep met ui');
  });

  it('cuts a line of 150 characters to the first 100', () => {
    const long = Array.from({ length: 150 }, (_, i) => String.fromCharCode(97 + (i % 26))).join('');
    expect(parseRecipeText(`${long}\nIngredients\n1 ui`).title).toBe(long.slice(0, 100));
  });

  it('keeps an emoji that is the 100th code point', () => {
    const title = `${'a'.repeat(99)}💙`;
    expect(parseRecipeText(`${title}\nIngredients\n1 ui`).title).toBe(title);
  });

  it('never splits an emoji: counting is in code points, not UTF-16 units', () => {
    const title = parseRecipeText(`${'a'.repeat(99)}🧅🧅\nIngredients\n1 ui`).title;
    expect(title).toBe(`${'a'.repeat(99)}🧅`);
    expect(() => encodeURIComponent(title)).not.toThrow(); // a lone surrogate would throw
    expect(Array.from(title)).toHaveLength(100);
  });

  it('cutCodePoints cuts in code points', () => {
    expect(cutCodePoints('a💙b', 2)).toBe('a💙');
    expect(cutCodePoints('abc', 5)).toBe('abc');
    expect(cutCodePoints('🧅🧅🧅', 1)).toBe('🧅');
  });
});

describe('crit. 4: example 1 (minestrone)', () => {
  const parsed = parseRecipeText(minestrone);

  it('title with emoji, 4 servings, 17 lines in the order of the text, no steps', () => {
    expect(parsed.title).toBe('This is my Live to 100 Minestrone 💙');
    expect(parsed.servings).toBe(4);
    expect(parsed.lines).toHaveLength(17);
    expect(parsed.steps).toEqual([]);
  });

  it('keeps the order of the text and leaves "Serves 4" and the hashtag line out', () => {
    const lines = parsed.lines as Line[];
    expect(lines[0].quantity).toBe(100);
    expect(lines[16].name).toBe('Fregula or any small pasta shape (optional)');
    expect(lines.some((l) => /serves/i.test(rest(l)))).toBe(false);
    expect(lines.some((l) => rest(l).includes('#'))).toBe(false);
  });

  it('100g dried borlotti beans… = 100, unit g, name as typed', () => {
    const l = (parsed.lines as Line[])[0];
    expect(l.quantity).toBe(100);
    expect(unitOf(l)).toBe('g');
    expect(l.name).toBe('dried borlotti beans or 250g tinned borlotti beans');
  });

  it('1 onion = quantity 1 and the word "onion"', () => {
    const l = (parsed.lines as Line[])[2];
    expect(l.quantity).toBe(1);
    expect(rest(l)).toBe('onion');
  });

  it('2 celery sticks and 3 sun-dried tomatoes keep their words', () => {
    const lines = parsed.lines as Line[];
    expect(lines[3].quantity).toBe(2);
    expect(rest(lines[3])).toBe('celery sticks');
    expect(lines[7].quantity).toBe(3);
    expect(rest(lines[7])).toBe('sun-dried tomatoes');
  });

  it('2 tablespoons extra virgin olive oil, plus extra for drizzling', () => {
    const l = (parsed.lines as Line[])[5];
    expect(l.quantity).toBe(2);
    expect(unitOf(l)).toBe('tablespoons');
    expect(l.name).toBe('extra virgin olive oil, plus extra for drizzling');
  });

  it('the three lines without a quantity have none and no unit', () => {
    const lines = parsed.lines as Line[];
    const expected = ['Fine sea salt and freshly', 'Ground black pepper', 'Fregula or any small pasta shape (optional)'];
    expected.forEach((name, i) => {
      const l = lines[14 + i];
      expect(l.name).toBe(name);
      expect(l.quantity).toBeNull();
      expect(l.unitText ?? null).toBeNull();
    });
  });

  it('the same text with Windows line ends gives the same result', () => {
    expect(parseRecipeText(minestrone.replace(/\n/g, '\r\n'))).toEqual(parsed);
  });
});

describe('crit. 5: example 2 (caramelized onion butter sauce)', () => {
  const parsed = parseRecipeText(onionSauce);

  it('title with emoji, no servings in the text, 6 lines, no steps, "Follow the below link…" and hashtags excluded', () => {
    expect(parsed.title).toBe('How to make a caramelized onion butter sauce 🧅');
    expect(parsed.servings).toBeNull();
    expect(parsed.lines).toHaveLength(6);
    expect(parsed.steps).toEqual([]);
    for (const l of parsed.lines as Line[]) expect(rest(l)).not.toMatch(/follow|https?:|#/i);
  });

  it('"Tbsp" and "cup" are the unit candidates (bullets are removed)', () => {
    const lines = parsed.lines as Line[];
    expect([lines[0].quantity, unitOf(lines[0]), lines[0].name]).toEqual([8, 'tbsp', 'butter, cold']);
    expect([lines[4].quantity, unitOf(lines[4]), lines[4].name]).toEqual([1, 'cup', 'white wine']);
    expect([lines[5].quantity, unitOf(lines[5]), lines[5].name]).toEqual([2, 'cup', 'chicken stock']);
  });

  it('the other lines: 1 onion, julienned / Salt to taste (no quantity) / 3 garlic cloves, minced', () => {
    const lines = parsed.lines as Line[];
    expect([lines[1].quantity, rest(lines[1])]).toEqual([1, 'onion, julienned']);
    expect(lines[2].quantity).toBeNull();
    expect(rest(lines[2])).toBe('Salt to taste');
    expect([lines[3].quantity, rest(lines[3])]).toEqual([3, 'garlic cloves, minced']);
  });
});

describe('crit. 6: where the list begins and ends', () => {
  it.each([
    ['Ingredients', 'a heading in English'],
    ['ingredients', 'a heading in lower case'],
    ['INGREDIËNTEN', 'a Dutch heading in capitals'],
    ['Ingrediënten:', 'a Dutch heading with a colon'],
    ['Ingrédients :', 'a French heading with a space before the colon'],
    ['Ingrédients', 'a French heading'],
  ])('heading %s (%s) opens the list, and every following line belongs to it', (heading) => {
    const parsed = parseRecipeText(`Titel\nEen zin.\n${heading}\nzout\n1 ui\npeper`);
    expect((parsed.lines as Line[]).map(rest)).toEqual(['zout', 'ui', 'peper']);
  });

  it.each([
    ['* ', 'an asterisk'],
    ['- ', 'a hyphen'],
    ['• ', 'a bullet'],
  ])('a line that starts with %s (%s) opens the list and the bullet is removed', (bullet) => {
    const parsed = parseRecipeText(`Titel\nEen zin.\n${bullet}1 ui\n${bullet}2 wortels\nNog een zin.`);
    const lines = parsed.lines as Line[];
    expect(lines).toHaveLength(2);
    expect(lines[0].quantity).toBe(1);
    expect(rest(lines[1])).toBe('wortels');
    expect(lines.every((l) => !/^[*\-•]/.test(rest(l)))).toBe(true);
  });

  it('a line with a quantity opens the list when there is no heading; lines without quantity then belong to it', () => {
    const parsed = parseRecipeText('Titel\nEen intro zonder getal.\n100 g bloem\nzout\n#tag #tag2');
    const lines = parsed.lines as Line[];
    expect(lines.map((l) => l.quantity)).toEqual([100, null]);
    expect(lines[1].name).toBe('zout');
  });

  it('a bullet list ends at the first line without a bullet ("Follow the below link…")', () => {
    const parsed = parseRecipeText('Titel\n* 1 ui\n* 2 wortels\nVolg de link hieronder\n* 3 prei');
    expect((parsed.lines as Line[]).map((l) => l.quantity)).toEqual([1, 2]);
  });

  it.each([
    ['an empty line', ['1 ui', '', 'nog een zin']],
    ['a hashtag line', ['1 ui', '#soep #lekker', 'nog een zin']],
    ['a line with only a link', ['1 ui', 'https://example.com/recept', 'nog een zin']],
    ['"Minder weergeven"', ['1 ui', 'Minder weergeven', 'nog een zin']],
    ['"See less"', ['1 ui', 'See less', 'nog een zin']],
    ['"Voir moins"', ['1 ui', 'Voir moins', 'nog een zin']],
    ['"Method"', ['1 ui', 'Method', 'nog een zin']],
    ['"Instructions"', ['1 ui', 'Instructions', 'nog een zin']],
    ['"Directions"', ['1 ui', 'Directions', 'nog een zin']],
    ['"Bereiding"', ['1 ui', 'Bereiding', 'nog een zin']],
    ['"Préparation"', ['1 ui', 'Préparation', 'nog een zin']],
  ])('the list ends at %s', (_name, body) => {
    const lines = linesOf(withList(...body));
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(1);
  });

  it('"See less" and "Voir moins" at the end of a hashtag line also end the list (as in the fixtures)', () => {
    expect(linesOf(withList('1 ui', '#soep #lekker See less', 'nog een zin'))).toHaveLength(1);
    expect(linesOf(withList('1 ui', '#soep Voir moins', 'nog een zin'))).toHaveLength(1);
  });

  it('a heading word inside a sentence is not a heading: "Here are the ingredients 👇" opens nothing', () => {
    const parsed = parseRecipeText('Titel\nHere are the ingredients 👇 Or you can find the recipe.\nzout\npeper');
    expect(parsed.lines).toHaveLength(0);
  });

  it('a servings line before the list sets the servings but does not open the list', () => {
    const parsed = parseRecipeText('Titel\nServes 4\nzout\npeper');
    expect(parsed.servings).toBe(4);
    expect(parsed.lines).toHaveLength(0);
  });

  it('a list that is never opened gives no lines (title and hashtags only)', () => {
    expect(parseRecipeText('Soep 🍲\n#soep #lekker').lines).toEqual([]);
  });
});

describe('crit. 6: servings lines give the number and are not ingredients', () => {
  it.each([
    ['Serves 4', 4],
    ['serves 4', 4],
    ['Makes 6', 6],
    ['voor 4 personen', 4],
    ['Voor 4 personen', 4],
    ['VOOR 8 PERSONEN', 8],
    ['pour 4 personen', 4],
    ['pour 4 personnes', 4],
    ['Pour 2 personnes', 2],
    ['4 portions', 4],
    ['12 portions', 12],
  ])('"%s" gives servings %i', (line, n) => {
    const parsed = parseRecipeText(`Titel\n${line}\nIngredients\n1 ui\n2 wortels`);
    expect(parsed.servings).toBe(n);
    expect(parsed.lines).toHaveLength(2);
  });

  it('a servings line inside the list is no ingredient either', () => {
    const parsed = parseRecipeText('Titel\nIngredients\n1 ui\nServes 4\n2 wortels');
    expect(parsed.servings).toBe(4);
    for (const l of parsed.lines as Line[]) expect(rest(l)).not.toMatch(/serves/i);
  });

  it('without servings in the text the reader gives null (the import then stores 1)', () => {
    expect(parseRecipeText('Titel\nIngredients\n1 ui').servings).toBeNull();
  });
});

describe('crit. 7: steps and times', () => {
  it('a "Method" heading and three lines give 3 steps', () => {
    const parsed = parseRecipeText('Titel\nIngredients\n1 ui\n\nMethod\nSnijd de ui.\nBak de ui.\nServeer.');
    expect(parsed.steps).toEqual(['Snijd de ui.', 'Bak de ui.', 'Serveer.']);
    expect(parsed.lines).toHaveLength(1);
  });

  it('numbered lines after the list ("1.", "2)", "Step 3") are steps without the number', () => {
    const parsed = parseRecipeText('Titel\n100 g bloem\n200 ml melk\n\n1. Meng.\n2) Roer.\nStep 3 Bak.');
    expect(parsed.steps).toEqual(['Meng.', 'Roer.', 'Bak.']);
    expect(parsed.lines).toHaveLength(2);
  });

  it('45 numbered lines give 40 steps', () => {
    const numbered = Array.from({ length: 45 }, (_, i) => `${i + 1}. Doe stap ${i + 1}.`);
    const parsed = parseRecipeText(['Titel', '1 ui', '', ...numbered].join('\n'));
    expect(parsed.steps).toHaveLength(40);
    expect(parsed.steps[0]).toBe('Doe stap 1.');
    expect(parsed.steps[39]).toBe('Doe stap 40.');
  });

  it('a step of 1200 characters is cut to 1000', () => {
    const parsed = parseRecipeText(`Titel\nIngredients\n1 ui\n\nMethod\n${'x'.repeat(1200)}`);
    expect(parsed.steps).toHaveLength(1);
    expect(parsed.steps[0]).toHaveLength(1000);
  });

  it('a step that is empty after removing its number is dropped', () => {
    const parsed = parseRecipeText('Titel\n1 ui\n\n1. Meng.\n2.\n3. Bak.');
    expect(parsed.steps).toEqual(['Meng.', 'Bak.']);
  });

  it('without steps in the text the steps are empty', () => {
    expect(parseRecipeText('Titel\nIngredients\n1 ui\n2 wortels').steps).toEqual([]);
  });

  it('"Prep 10 min" in the text sets no time and is no ingredient', () => {
    const parsed = parseRecipeText('Titel\nIngredients\n1 ui\n\nPrep 10 min\nCook 20 min');
    expect(parsed.lines).toHaveLength(1);
    const times = Object.entries(parsed as unknown as Record<string, unknown>).filter(
      ([key, value]) => /minute|time|prep|total/i.test(key) && value !== null && value !== undefined,
    );
    expect(times).toEqual([]);
  });
});

describe('crit. 8: quantity, unit and name of a line', () => {
  it.each([
    ['2 ui', 2],
    ['1,5 kg bloem', 1.5],
    ['1.5 kg bloem', 1.5],
    ['1/2 tl zout', 0.5],
    ['½ tl zout', 0.5],
    ['1 ½ el olie', 1.5],
    ['2-3 el olie', 2],
    ['2–3 el olie', 2],
    ['2 to 3 el olie', 2],
    ['¼ tl zout', 0.25],
    ['¾ kop melk', 0.75],
    ['1/3 kop melk', 0.33],
    ['⅓ kop melk', 0.33],
    ['2/3 kop melk', 0.67],
  ])('"%s" has quantity %d (at most 2 decimals, so the database accepts it)', (line, q) => {
    expect(linesOf(withList(line))[0].quantity).toBe(q);
  });

  it('"100g bloem" (attached) gives 100, unit g and name bloem', () => {
    const l = linesOf(withList('100g bloem'))[0];
    expect([l.quantity, unitOf(l), l.name]).toEqual([100, 'g', 'bloem']);
  });

  it('a line without quantity has no quantity and no unit', () => {
    const l = linesOf(withList('zout en peper'))[0];
    expect(l.quantity).toBeNull();
    expect(l.unitText ?? null).toBeNull();
    expect(l.name).toBe('zout en peper');
  });

  it('a quantity of 0, or of 1.000.000 and more, is left out; the line stays', () => {
    const lines = linesOf(withList('0 g zout', '1000000 g zout', '999999 g zout'));
    expect(lines).toHaveLength(3);
    expect(lines[0].quantity).toBeNull();
    expect(lines[1].quantity).toBeNull();
    expect(lines[2].quantity).toBe(999999);
  });

  it('"3 handful basil": quantity 3, the words "handful basil" are kept (unit or name)', () => {
    const l = linesOf(withList('3 handful basil'))[0];
    expect(l.quantity).toBe(3);
    expect(rest(l)).toBe('handful basil');
  });

  it('a long line without quantity is cut to a name of at most 80 characters (crit. 9)', () => {
    const long = `Zout ${'x'.repeat(90)}`;
    expect(long).toHaveLength(95);
    const l = linesOf(withList(long))[0];
    expect(l.name).toHaveLength(80);
    expect(l.name).toBe(long.slice(0, 80));
  });
});

describe('limits', () => {
  it('at most 60 ingredient lines are kept', () => {
    const body = Array.from({ length: 70 }, (_, i) => `${i + 1} ui`);
    expect(linesOf(withList(...body)).length).toBeLessThanOrEqual(60);
    expect(linesOf(withList(...body))).toHaveLength(60);
  });
});
