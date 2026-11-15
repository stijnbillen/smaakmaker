import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../../src/i18n/en.json';
import fr from '../../src/i18n/fr.json';
import nl from '../../src/i18n/nl.json';

const flat = nl as Record<string, string>;
const TEMPLATES = ['supabase/templates/confirmation.html', 'supabase/templates/magic_link.html'];

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Splits a template into its four branches: French, Dutch, English and the three-language fallback (T-027, T-038). */
function branches(html: string): { fr: string; nl: string; en: string; fallback: string } {
  const m =
    /\{\{ if eq \.Data\.lang "fr" \}\}([\s\S]*?)\{\{ else if eq \.Data\.lang "nl" \}\}([\s\S]*?)\{\{ else if eq \.Data\.lang "en" \}\}([\s\S]*?)\{\{ else \}\}([\s\S]*?)\{\{ end \}\}/.exec(
      html,
    );
  if (!m) return { fr: '', nl: '', en: '', fallback: '' };
  return { fr: m[1], nl: m[2], en: m[3], fallback: m[4] };
}

// T-003 crit. 6 (R-002): the mail has the link AND the 6-digit code, and all texts come from nl.json.
describe('e-mail templates (R-002 crit. 6)', () => {
  for (const file of TEMPLATES) {
    describe(file, () => {
      it('exists', () => expect(existsSync(file)).toBe(true));

      it('contains the login link and the 6-digit code placeholders', () => {
        const html = readFileSync(file, 'utf8');
        expect(html).toContain('{{ .ConfirmationURL }}');
        expect(html).toContain('{{ .Token }}');
      });
    });
  }

  it('has email.* texts in nl.json', () => {
    const keys = Object.keys(flat).filter((k) => k.startsWith('email.'));
    expect(keys.length).toBeGreaterThan(0);
  });

  it('every email.* text appears in a template or in config.toml (subject)', () => {
    const haystack =
      TEMPLATES.map((f) => (existsSync(f) ? readFileSync(f, 'utf8') : '')).join('\n') +
      '\n' +
      readFileSync('supabase/config.toml', 'utf8');
    for (const key of Object.keys(flat).filter((k) => k.startsWith('email.'))) {
      const value = flat[key];
      expect(haystack.includes(value) || haystack.includes(escapeHtml(value)), key).toBe(true);
    }
  });

  // T-018 / R-023 crit. 7 + T-022 / R-026 crit. 6 + T-038 / R-035 crit. 6: Dutch, French and English in the same mail, in that order.
  describe('three-language mail (R-035 crit. 6)', () => {
    const frFlat = fr as Record<string, string>;
    const enFlat = en as Record<string, string>;
    const subject = `${flat['email.subject']} / ${frFlat['email.subject']} / ${enFlat['email.subject']}`;
    const inTemplate = (html: string, value: string) => html.includes(value) || html.includes(escapeHtml(value));

    for (const file of TEMPLATES) {
      it(`${file}: has every email.* text of nl.json, fr.json AND en.json (subject is in config.toml)`, () => {
        const html = readFileSync(file, 'utf8');
        for (const [name, map] of [['nl', flat], ['fr', frFlat], ['en', enFlat]] as const) {
          for (const key of Object.keys(map).filter((k) => k.startsWith('email.') && k !== 'email.subject')) {
            expect(inTemplate(html, map[key]), `${name}:${key}`).toBe(true);
          }
        }
      });

      // T-027 / R-027 crit. 3: without a language (existing users) the mail stays bilingual, Dutch first.
      it(`${file}: in the fallback block the headings come in the order Dutch, French, English (strictly rising)`, () => {
        const html = branches(readFileSync(file, 'utf8')).fallback;
        const nlAt = html.indexOf(escapeHtml(flat['email.heading']));
        const frAt = html.indexOf(escapeHtml(frFlat['email.heading']));
        const enAt = html.indexOf(escapeHtml(enFlat['email.heading']));
        expect(nlAt).toBeGreaterThanOrEqual(0);
        expect(frAt).toBeGreaterThanOrEqual(0);
        expect(enAt).toBeGreaterThanOrEqual(0);
        expect(nlAt).toBeLessThan(frAt);
        expect(frAt).toBeLessThan(enAt);
      });

      it(`${file}: every block has its own link and code, with lang attributes`, () => {
        const html = readFileSync(file, 'utf8');
        // French block + Dutch block + English block + the three blocks of the fallback
        expect(html.match(/\{\{ \.ConfirmationURL \}\}/g)?.length).toBe(6);
        expect(html.match(/\{\{ \.Token \}\}/g)?.length).toBe(6);
        expect(html).toMatch(/lang="nl"/);
        expect(html).toMatch(/lang="fr"/);
        expect(html).toMatch(/lang="en"/);
      });

      // T-027 / R-027 crit. 3: "in de taal van de beheerder" = the template follows user_metadata.lang.
      it(`${file}: lang fr, nl or en gives only that block, anything else all three`, () => {
        const html = readFileSync(file, 'utf8');
        expect(html).toContain('{{ if eq .Data.lang "fr" }}');
        expect(html).toContain('{{ else if eq .Data.lang "nl" }}');
        expect(html).toContain('{{ else if eq .Data.lang "en" }}');
        expect(html).toContain('{{ else }}');
        expect(html).toContain('{{ end }}');
        const b = branches(html);
        const has = (part: string, value: string) => part.includes(value) || part.includes(escapeHtml(value));
        for (const key of Object.keys(frFlat).filter((k) => k.startsWith('email.') && k !== 'email.subject')) {
          expect(has(b.fr, frFlat[key]), `fr branch has fr:${key}`).toBe(true);
          expect(has(b.nl, flat[key]), `nl branch has nl:${key}`).toBe(true);
          expect(has(b.en, enFlat[key]), `en branch has en:${key}`).toBe(true);
          expect(
            has(b.fallback, frFlat[key]) && has(b.fallback, flat[key]) && has(b.fallback, enFlat[key]),
            `fallback has all three:${key}`,
          ).toBe(true);
        }
        // A single-language block holds only its own heading.
        expect(has(b.fr, flat['email.heading'])).toBe(false);
        expect(has(b.fr, enFlat['email.heading'])).toBe(false);
        expect(has(b.nl, frFlat['email.heading'])).toBe(false);
        expect(has(b.nl, enFlat['email.heading'])).toBe(false);
        expect(has(b.en, flat['email.heading'])).toBe(false);
        expect(has(b.en, frFlat['email.heading'])).toBe(false);
        for (const part of [b.fr, b.nl, b.en]) {
          expect(part.match(/\{\{ \.ConfirmationURL \}\}/g)?.length).toBe(1);
          expect(part.match(/\{\{ \.Token \}\}/g)?.length).toBe(1);
        }
      });
    }

    it('the subject in config.toml is "{nl} / {fr} / {en}", in that order, for both templates', () => {
      const toml = readFileSync('supabase/config.toml', 'utf8');
      for (const name of ['confirmation', 'magic_link']) {
        const section = new RegExp(`\\[auth\\.email\\.template\\.${name}\\]\\r?\\nsubject = "([^"]*)"`).exec(toml);
        expect(section, name).not.toBeNull();
        expect(section?.[1], name).toBe(subject);
      }
    });
  });

  // Review T-003 finding 5: exact comparison. The generator is run in a scratch directory with a copy of
  // nl.json, so the committed templates are compared byte for byte with what nl.json produces today.
  it('committed templates equal exactly what scripts/make-email-templates.mjs generates from nl.json', () => {
    const dir = mkdtempSync(join(tmpdir(), 'smaakmaker-tpl-'));
    try {
      mkdirSync(join(dir, 'src/i18n'), { recursive: true });
      mkdirSync(join(dir, 'supabase'), { recursive: true });
      copyFileSync('src/i18n/nl.json', join(dir, 'src/i18n/nl.json'));
      copyFileSync('src/i18n/fr.json', join(dir, 'src/i18n/fr.json'));
      copyFileSync('src/i18n/en.json', join(dir, 'src/i18n/en.json'));
      copyFileSync('supabase/config.toml', join(dir, 'supabase/config.toml'));
      execFileSync(process.execPath, [resolve('scripts/make-email-templates.mjs')], { cwd: dir, stdio: 'pipe' });
      for (const file of TEMPLATES) {
        const generated = readFileSync(join(dir, file), 'utf8');
        const committed = readFileSync(file, 'utf8');
        expect(committed.replace(/\r\n/g, '\n'), file).toBe(generated.replace(/\r\n/g, '\n'));
      }
      // The subject lines in config.toml are written by the generator too; the rest of the file stays as it was.
      const subjects = (toml: string) => toml.split(/\r?\n/).filter((l) => /^subject = /.test(l));
      const committedToml = readFileSync('supabase/config.toml', 'utf8');
      const generatedToml = readFileSync(join(dir, 'supabase/config.toml'), 'utf8');
      expect(subjects(committedToml)).toEqual(subjects(generatedToml));
      expect(generatedToml.replace(/\r\n/g, '\n')).toBe(committedToml.replace(/\r\n/g, '\n'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // The generator must only touch the two subject lines of config.toml.
  it('the generator changes nothing in config.toml except the two subject lines', () => {
    const dir = mkdtempSync(join(tmpdir(), 'smaakmaker-tpl-'));
    try {
      mkdirSync(join(dir, 'src/i18n'), { recursive: true });
      mkdirSync(join(dir, 'supabase'), { recursive: true });
      copyFileSync('src/i18n/nl.json', join(dir, 'src/i18n/nl.json'));
      copyFileSync('src/i18n/fr.json', join(dir, 'src/i18n/fr.json'));
      copyFileSync('src/i18n/en.json', join(dir, 'src/i18n/en.json'));
      const original = readFileSync('supabase/config.toml', 'utf8').replace(/\r\n/g, '\n');
      // Start from an old Dutch-only subject to prove the lines are rewritten.
      const old = original.replace(/^subject = ".*"$/gm, 'subject = "old"');
      writeFileSync(join(dir, 'supabase/config.toml'), old);
      execFileSync(process.execPath, [resolve('scripts/make-email-templates.mjs')], { cwd: dir, stdio: 'pipe' });
      const after = readFileSync(join(dir, 'supabase/config.toml'), 'utf8').replace(/\r\n/g, '\n');
      expect(after).toBe(original);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
