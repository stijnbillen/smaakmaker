# T-036 — tests

## Nieuw
- `tests/unit/recipeTab.test.ts` (Vitest): `parseRecipeTab`, `RECIPE_TABS`, `nextTab` (pijlen, omloop, Home/End), nieuwe sleutels `recipe.tabs` en `recipe.tabReviews` in nl en fr, met `{n}`.
- `tests/e2e/recipe-tabs.spec.ts` (Playwright, 360 × 640, nl en fr waar taalafhankelijk).

## Bestaande tests aangepast (tab kiezen, verwachtingen gelijk)
- `reviews.spec.ts`: alle detailroutes openen met `?tab=reviews`.
- `language.spec.ts` (review verwijderen): `?tab=reviews`.
- `temperature.spec.ts`: `?tab=bereiding` waar stappen gelezen worden.
- `incomplete-recipes.spec.ts`: `?tab=bereiding` voor "Bereiding nog niet ingevuld." en "Aanvullen"; bij de variant-test een klik op de tab.
- `recipe-catalog.spec.ts`: "Nog geen reviews" staat in het verborgen paneel, dus `toHaveCount(1)` in plaats van `toBeVisible()`.

## Criteria gedekt
1. Tablist, 3 tabs, Reviews (0)/(2), telling bij plaatsen en verwijderen zonder herladen, aria-selected/-controls/-labelledby, volgorde na titel/porties/tijden, pijltjes/Home/End met roving tabindex, Tab naar paneel.
2. Standaardtab en zichtbaarheid van de panelen.
3. Inhoud: omrekenen, °F, "Bereiding nog niet ingevuld." + "Aanvullen" (alleen auteur, nl en fr), reviewspaneel met samenvatting, lijst, formulier en zonder eigen kop.
4. URL: `?tab=` na tik, reload, direct openen, terug via variant- en bronlink; `xyz`, leeg en `Bereiding`; unit-test voor `parseRecipeTab`.
5. Porties en reviewformulier (nieuw en bewerkmodus) blijven; optionele controle op verzoeken.
6. Elementen buiten de tabs zichtbaar bij elke tab en niet in een `tabpanel`.
7. Hoogte ≥ 44, één rij, geen horizontale scroll, geen afgesneden label, nl en fr, ook met 12 reviews. De algemene layout-/tikdoeltest loopt via `routes.ts` (detailroute staat er al in).
8. Sleutels in nl en fr, gevuld.

## Niet gedekt / opmerkingen
- Ik kon `playwright --list` en `vitest run` niet draaien (opdracht vraagt goedkeuring in deze sessie); `tsc --noEmit` slaagt behalve de verwachte ontbrekende module `src/lib/recipeTab` (testnaad voor de ontwikkelaar: exports `RECIPE_TABS`, `RecipeTab`, `parseRecipeTab`, `nextTab(current, key)`).
- Testhooks die de ontwikkelaar moet leveren: panelen met `id="recipe-panel-<slug>"` en tabs met `id`/`aria-controls`; tablist met `aria-label` = `recipe.tabs`; `ReviewSection` zonder eigen `h2` in het paneel.
- Engels: nog niet (en.json komt later).
