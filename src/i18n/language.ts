import en from './en.json';
import fr from './fr.json';
import nl from './nl.json';

export type Language = 'nl' | 'fr' | 'en';

const STORAGE_KEY = 'smaakmaker.lang';

const titles: Record<Language, string> = { nl: nl['app.title'], fr: fr['app.title'], en: en['app.title'] };
const locales: Record<Language, string> = { nl: 'nl-BE', fr: 'fr-BE', en: 'en-GB' };

// Dutch until initLanguage() runs: unit tests in Node must not follow the language of Node itself.
let current: Language = 'nl';
const listeners = new Set<() => void>();

const isLanguage = (value: unknown): value is Language => value === 'nl' || value === 'fr' || value === 'en';

/** Only the first preferred language counts; "fr…" is French, "en…" English (any case), everything else Dutch. */
export function detectLanguage(languages: readonly string[]): Language {
  const first = languages[0]?.toLowerCase() ?? '';
  if (first.startsWith('fr')) return 'fr';
  return first.startsWith('en') ? 'en' : 'nl';
}

/** Saved choice first (an invalid or retired value counts as no choice), then the browser language. */
export function loadLanguage(): Language {
  try {
    const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY);
    if (isLanguage(saved)) return saved;
  } catch {
    // Storage unusable (private mode): fall through to the browser language.
  }
  if (typeof navigator === 'undefined') return 'nl';
  return detectLanguage(navigator.languages?.length ? navigator.languages : [navigator.language ?? '']);
}

export const getLanguage = (): Language => current;

/** Locale for numbers and dates. The time zone stays Europe/Brussels (see format.ts). */
export const locale = (): string => locales[current];

/** Switches at once (no reload), saves the choice when storage allows, and updates <html lang> and the title. */
export function setLanguage(lang: Language): void {
  current = lang;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Not saved, but the switch itself still works until the next reload.
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    document.title = titles[lang];
  }
  listeners.forEach((listener) => listener());
}

/** Called once before the first render. Does not save: only an explicit choice is stored. */
export function initLanguage(): void {
  const lang = loadLanguage();
  current = lang;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    document.title = titles[lang];
  }
  listeners.forEach((listener) => listener());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
