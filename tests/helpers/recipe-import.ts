// Test-only: drives the import screen of T-040 / R-037 through its accessible names (keys from nl/fr/en.json).
import { expect, type Locator, type Page } from '@playwright/test';
import { text } from './recipe-form';

export type Lang = 'nl' | 'fr' | 'en';

/** The "Importeren" entry on /nieuw (a link or a button). */
export const importOpen = (page: Page, lang: Lang = 'nl'): Locator =>
  page
    .getByRole('link', { name: text('import.open', lang), exact: true })
    .or(page.getByRole('button', { name: text('import.open', lang), exact: true }));

export const importLinkField = (page: Page, lang: Lang = 'nl'): Locator =>
  page.getByRole('textbox', { name: text('import.link', lang), exact: true });
export const importTextField = (page: Page, lang: Lang = 'nl'): Locator =>
  page.getByRole('textbox', { name: text('import.text', lang), exact: true });
export const importSubmit = (page: Page, lang: Lang = 'nl'): Locator =>
  page.getByRole('button', { name: text('import.submit', lang), exact: true });

/** The button on the detail page that opens the original text. */
export const originalTextButton = (page: Page, lang: Lang = 'nl'): Locator =>
  page.getByRole('button', { name: text('recipe.originalText', lang), exact: true });

/**
 * The text of a message before its first placeholder, so a message with {n}-style placeholders can still be
 * found without knowing the filled-in values.
 */
export const stem = (key: string, lang: Lang = 'nl'): string => text(key, lang).split('{')[0].trim();

/** What the field's aria-describedby points to: the message "at the field". */
export async function fieldMessage(page: Page, field: Locator): Promise<string> {
  const describedBy = await field.getAttribute('aria-describedby');
  expect(describedBy, 'the field must name its message through aria-describedby').toBeTruthy();
  return page.evaluate(
    (ids) => ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' '),
    describedBy!,
  );
}

/** Opens the import screen from /nieuw the way a user does. */
export async function openImportScreen(page: Page, lang: Lang = 'nl'): Promise<void> {
  await page.goto('/nieuw');
  await importOpen(page, lang).click();
  await expect(importTextField(page, lang)).toBeVisible();
}

/** Pastes (fills) a text and optionally a link, then taps "Importeren". */
export async function pasteAndImport(page: Page, pasted: string, link?: string, lang: Lang = 'nl'): Promise<void> {
  if (link !== undefined) await importLinkField(page, lang).fill(link);
  await importTextField(page, lang).fill(pasted);
  await importSubmit(page, lang).click();
}

/** A short text the reader accepts: title, heading and two ingredient lines. */
export const smallRecipeText = (title: string): string => `${title}\nIngredients\n1 onion\n2 carrots`;
