// T-040 / R-037 crit. 13: the original text counts in the 2 MB limit, as plain UTF-8 bytes (NOT trimmed:
// the text stays as it was pasted). Shared by the unit test (client count) and the database test
// (recipe_text_bytes), so both counts stay equal.
// Base recipe: title "Soep" (4) + ingredient "Zout" (4) + step "Meng." (5) = 13 bytes.
export const IMPORT_BASE = { title: 'Soep', ingredientName: 'Zout', step: 'Meng.', bytes: 13 } as const;

export interface ImportSizeCase {
  name: string;
  originalText: string;
  /** Bytes of the whole text of the recipe (base + original text). */
  bytes: number;
}

export const IMPORT_SIZE_CASES: ImportSizeCase[] = [
  { name: 'plain ASCII', originalText: 'abc', bytes: 16 },
  { name: 'é (2) + € (3) + tomato emoji (4)', originalText: 'é€🍅', bytes: 22 },
  { name: 'spaces and a line end at both ends are counted, not trimmed', originalText: '  x \n', bytes: 18 },
  { name: 'CRLF line ends are 2 bytes each', originalText: 'a\r\nb', bytes: 17 },
];
