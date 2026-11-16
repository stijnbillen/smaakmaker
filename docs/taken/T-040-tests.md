# T-040 — tests (R-037, recept inladen uit tekst)

Geen `docs/taken/T-040-review.md`; `VRAGEN.md` (T-040, beantwoord, optie 1): "cup" wordt de databankeenheid kop. Geen uitzonderingslijst; "pinch" wordt snuf. De tests volgen dat.

## Bestanden
- `tests/unit/importText.test.ts` — `parseRecipeText` en `cutCodePoints` (crit. 3, 4, 5, 6, 7, 8, 9-naamlengte, grenzen).
- `tests/unit/import-size.test.ts` — `recipeTextBytes` telt `originalText`; `toRow` stuurt `original_text` alleen bij insert; `variantDraft` kopieert de tekst niet (crit. 13, 14).
- `tests/fixtures/import-size-cases.ts` — gedeelde bytegetallen voor client en databank.
- `tests/db/recipe-import.test.ts` — kolom, checks, rechten, 2 MB, `import_match` (crit. 1, 5, 8, 9, 11, 12, 13, 14).
- `tests/helpers/recipe-import.ts` — zoekers voor het importscherm (sleutels uit de json-bestanden).
- `tests/e2e/recipe-import.spec.ts` — scherm, meldingen, voorbeelden 1 en 2, originele tekst, variant, bewerken, geen verbinding, Frans (crit. 1, 2, 4, 5, 8, 10, 11, 12, 14, 15, 16).

## Gedekt
- Crit. 1: knop (≥ 44 px), drie elementen, 10.001 tekens geweigerd met melding bij het tekstvak (geen `maxlength`), 10.000 en 10.000 emoji (codepunten) geslaagd; db 10.001 → 23514, 10.000 lukt, lege tekst geweigerd.
- Crit. 2: spaties zonder link; alleen link maakt geen recept.
- Crit. 3-9: parser per criterium (tabeltests voor begin, einde, porties, hoeveelheden); db-koppeling voor eenheden (Tbsp, tablespoons, tsp, clove(s), cup(s), g, pièce, pinch, geen match voor handful/large) en ingrediënten (onion, Onions, ui, "onion, julienned" niets, aantal rijen ongewijzigd).
- Crit. 5, 8 e2e: "8 el", "1 kop", "2 kop" (nl), "8 tbsp", "1 cup" (en), opgeslagen rij (servings 1, steps [], tijden null, `unit_id` van el en kop), "3 handful", "1 large carrot", "1 pinch salt", "2 garlic cloves".
- Crit. 10, 11, 12, 13, 14, 15, 16: zie bestanden hierboven.

## Review-herstel (bevinding 1, middel)
- e2e `crit. 15`: "the answer to the save is lost": eerste POST naar `recipes` wordt uitgevoerd (`route.fetch()`) en dan afgebroken; daarna "Importeren" opnieuw. Verwacht: detailpagina met "Recept bewaard.", geen `import.failed`, precies één recept met die titel, `original_text` gelijk aan de geplakte tekst, id gelijk aan de URL. Faalt tot de ontwikkelaar het 23505-pad herstelt (`original_text` niet meeschrijven in de update).
- Niet gedraaid en `--list` niet uitgevoerd: het uitvoeren van `playwright` werd niet toegestaan in deze sessie.
- Bevinding 2 (laag, ontwikkelaar) en 3 (laag, requirement): geen testwerk.

## Niet gedekt / kanttekeningen
- **Niet gedraaid.** In deze sessie werd het uitvoeren van `vitest` en `playwright` niet toegestaan. Alleen `npx tsc --noEmit` draaide: de enige fout is de ontbrekende module `src/lib/importText` (de testnaad die de ontwikkelaar maakt). De e2e-lijst (`--list`) en de runs van de nieuwe tests moeten dus nog gebeuren.
- **`importRecipe` is niet los getest** (gebruikt de globale Supabase-client van de app). Die is gedekt via e2e en via `import_match` in de db-test. Wil de ontwikkelaar een unittest, dan is een parameter voor de client een testnaad.
- **Handtekening aangenomen:** `cutCodePoints(text, max)`; `parseRecipeText(text)` geeft `{ title, servings, lines: {quantity, unitText, name}[], steps }`; `servings` is `null` zonder porties in de tekst. `import_match` geeft rijen met `term` (de meegegeven term), `name_nl`, `name_en`.
- **`unitText` versus `name`:** de brief laat open of de lezer het woord na de hoeveelheid altijd als eenheidskandidaat teruggeeft ("1 onion", "2 celery sticks") of alleen bij bekende woorden. De unittests vergelijken daarom bij niet-databankeenheden `unitText + name` samen, en bij g, Tbsp, tablespoons, cup (hoofdletters genegeerd) apart.
- **Crit. 13 "recipe_too_large/text":** de databank geeft `details = 'text'` alleen als de tekst alleen al boven 2 MB komt, en dat kan niet met ≤ 10.000 tekens. De test controleert code 23514 en de melding `recipe_too_large` bij 1 byte over (via een foto net onder de limiet), niet `details`.
- **Berichten met plaatsaanduidingen:** e2e zoekt de melding bij het tekstvak via `aria-describedby` en vergelijkt het deel vóór de eerste `{`. Het tekstvak moet dus naar zijn melding wijzen (zoals de andere formulieren).
- **Detailpaneel:** de e2e-test zoekt de originele tekst via `getByText` met de eerste regel en eist één element met de volledige tekst als `textContent` en `white-space: pre*`.
- **Locators op klassen:** `ul.ingredient-list > li` en `output.servings-value` bestaan al in de huidige pagina's.
- Niet getest: grootte-herkenning (bewust buiten scope), ≥ 60 ingrediënten via e2e (alleen unit), tikdoel van andere knoppen, `anon`-recht op `import_match` behalve dat een anonieme aanroep faalt.
