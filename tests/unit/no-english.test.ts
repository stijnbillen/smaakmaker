import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// T-039 / R-040: R-026 crit. 3 and 7 ("no English name column, no English catalogue terms") are reversed:
// English is the third language, so `name_en` exists and the starting lists have English names.
// What remains of the old scan: it reads the repository, and the migrations still carry both name columns.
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

const files = ROOTS.flatMap(walk).filter((f) => TEXT_EXT.test(f));
const read = (f: string) => readFileSync(f, 'utf8');

describe('the scan reads the repository (negative control)', () => {
  it('reads files in every root', () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files.some((f) => f.startsWith('src'))).toBe(true);
    expect(files.some((f) => f.includes('migrations'))).toBe(true);
    expect(files.some((f) => f.startsWith('tests'))).toBe(true);
    expect(files.some((f) => f.startsWith('scripts'))).toBe(true);
  });
});

describe('the database has a name column for each of the three languages (R-040 crit. 1)', () => {
  const sql = files.filter((f) => f.includes('migrations')).map(read).join('\n');

  it('migrations use name_fr', () => {
    expect(sql).toContain('name_fr');
  });

  it('a migration adds name_en (reverses R-026 crit. 3)', () => {
    expect(sql).toMatch(/name_en\b/);
  });

  it('the client reads the English name (nameEn)', () => {
    const src = files.filter((f) => f.startsWith('src') && /\.tsx?$/.test(f)).map(read).join('\n');
    expect(src).toMatch(/\bnameEn\b/);
  });
});
