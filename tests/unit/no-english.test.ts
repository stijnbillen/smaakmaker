import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
// (relative and sep are used by the style-scan exception below)
import { describe, expect, it } from 'vitest';
import { ENGLISH_SCAN_TERMS } from '../helpers/english-terms';

// T-022 / R-026 crit. 2, 3 and 7: the second language is French; the code "en", the Engelse naam kolom
// and English test data are gone everywhere. The patterns are assembled from parts, so this file never matches itself.
const EN = ['e', 'n'].join('');
const SELF = join('tests', 'unit', 'no-english.test.ts');

const ROOTS = ['src', 'supabase/migrations', 'supabase/templates', 'scripts', 'tests'];
const TEXT_EXT = /\.(tsx?|mjs|cjs|js|json|sql|html|toml|ps1|psd1|css|md)$/;

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (['node_modules', 'dist', 'test-results', 'playwright-report'].includes(name)) return [];
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = ROOTS.flatMap(walk).filter((f) => TEXT_EXT.test(f) && f !== SELF);
const read = (f: string) => readFileSync(f, 'utf8');

/** Lines (file:line) that match a pattern; `skip` lists files where the pattern is no language code. */
function hits(pattern: RegExp, skip: (f: string) => boolean = () => false): string[] {
  const out: string[] = [];
  for (const f of files) {
    if (skip(f)) continue;
    read(f)
      .split(/\r?\n/)
      .forEach((line, i) => {
        if (pattern.test(line)) out.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`);
      });
  }
  return out;
}

// T-038 / R-035 turns R-026 crit. 1-2 around for the interface: the code "en", en.json and en-GB are now wanted.
// What still holds until the task for R-040 (English names in the database): no English name column, no English catalogue terms.
describe('the scan reads the repository (negative control)', () => {
  it('reads files in every root', () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files.some((f) => f.startsWith('src'))).toBe(true);
    expect(files.some((f) => f.includes('migrations'))).toBe(true);
    expect(files.some((f) => f.startsWith('tests'))).toBe(true);
    expect(files.some((f) => f.startsWith('scripts'))).toBe(true);
  });

  it('the name-column pattern finds what it looks for', () => {
    const p = new RegExp(`name_${EN}\\b|name${EN[0].toUpperCase()}${EN[1]}\\b`);
    expect(p.test(`select name_${EN} from x`)).toBe(true);
    expect(p.test('select name_fr from x')).toBe(false);
  });
});

describe('the database still has no English name column (R-026 crit. 3, until R-040)', () => {
  it(`no name_${EN} or nameEn in code, migrations or tests`, () => {
    expect(hits(new RegExp(`name_${EN}\\b|name${EN[0].toUpperCase()}${EN[1]}\\b`))).toEqual([]);
  });

  it('migrations use name_fr', () => {
    const sql = files.filter((f) => f.includes('migrations')).map(read).join('\n');
    expect(sql).toContain('name_fr');
  });
});

describe('no English catalogue test data (R-026 crit. 7, until R-040)', () => {
  // Terms of the old starting list as a whole string literal; "tomato" is also a CSS colour name in the style scan.
  const allowed = (f: string) => relative('.', f).split(sep).join('/') === 'tests/helpers/style-scan.ts';

  it('the term list is not empty (negative control)', () => {
    expect(ENGLISH_SCAN_TERMS.length).toBeGreaterThanOrEqual(8);
  });

  it('no source or test uses an old English catalogue term as a string literal', () => {
    const out: string[] = [];
    const quote = '[\'"`]';
    const p = new RegExp(`${quote}(?:${ENGLISH_SCAN_TERMS.join('|')})${quote}`, 'i');
    for (const f of files.filter((f) => /\.(tsx?|mjs|sql)$/.test(f) && !allowed(f))) {
      read(f)
        .split(/\r?\n/)
        .forEach((line, i) => {
          if (p.test(line)) out.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`);
        });
    }
    expect(out).toEqual([]);
  });
});
