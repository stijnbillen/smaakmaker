# T-036 — review

Beoordeeld: werkkopie tegen `4a15fae` (src, i18n, stijl, nieuwe en aangepaste tests). `CLAUDE.md`, `REQUIREMENTS.md` en `supabase/migrations/` zijn niet gewijzigd. Geen open of beantwoorde vraag voor T-036 in `VRAGEN.md`.

## Criteria
1. Tablist, volgorde, "Reviews (n)", aria-markup, pijltjes/Home/End: gedekt in `recipe-tabs.spec.ts` crit. 1 en `recipeTab.test.ts`. De telling volgt plaatsen en verwijderen zonder herladen (`onCountChange` in `load()`).
2. Standaardtab en verborgen panelen: gedekt (`toBeVisible`/`toBeHidden`).
3. Paneelinhoud (omrekenen, °F, "Bereiding nog niet ingevuld." + "Aanvullen", reviewspaneel): gedekt.
4. URL, reload, terug, onbekende waarden: gedekt in e2e en unit.
5. Porties en reviewformulier (nieuw en bewerkmodus) overleven een wissel: gedekt; panelen blijven gemonteerd met `hidden`.
6. Elementen buiten de tabs, zichtbaar bij elke tab en niet in een `tabpanel`: gedekt.
7. 44 px, één rij, geen horizontale scroll, geen afgesneden label, nl en fr, met 12 reviews: gedekt; `nowrap` zonder `overflow: hidden` laat een te lang label de `scrollWidth`-test falen.
8. Sleutels `recipe.tabs` en `recipe.tabReviews` in nl en fr: gedekt. `en.json` bestaat nog niet; R-034 vraagt dat pas vanaf R-035 (T-038).

`rating_count` is een bestaand berekend veld (`20261102200000_reviews.sql`), dus er is geen schemawijziging en geen migratie nodig.

## Bevindingen

### 1. tests/e2e/recipe-tabs.spec.ts:298 — laag — tester
**Probleem:** na `goBack()` controleert de test alleen dat de gekozen tab een "(" bevat. Dat klopt nu alleen omdat alleen de Reviews-tab haakjes heeft. Als een ander label ooit haakjes krijgt, slaagt de test terwijl de verkeerde tab gekozen is.
**Voorstel:** controleer zoals op regel 287 de concrete tab: `await expect(tab(page, 'reviews')).toHaveAttribute('aria-selected', 'true')`.

### 2. src/pages/RecipeDetailPage.tsx:276-285 — laag — ontwikkelaar
**Probleem:** een recept zonder ingrediënten (oude proefrij) toont nu een tab "Ingrediënten" met een leeg paneel, en dat is standaard de gekozen tab. Vroeger verdween de hele sectie. Volgens R-039 kan een recept zonder ingrediënten niet meer ontstaan, dus het risico is klein. Het plan kiest dit bewust.
**Voorstel:** geen actie nodig. Komt zo'n rij toch voor, dan kan een `MissingInfo`-tekst in het paneel later volstaan.
