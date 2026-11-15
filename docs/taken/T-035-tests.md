# T-035 — tests (R-039 Onvolledige recepten)

`npx tsc --noEmit` is schoon. `vitest` en `playwright --list` kon ik niet draaien: de sandbox vroeg om goedkeuring en die was er niet in deze sessie. De ontwikkelaar/bouwloop draait ze.

## Nieuwe testbestanden
- `tests/unit/incomplete-recipes.test.ts` (crit. 1, 2, 6 sortering, 8, 9)
- `tests/db/incomplete-recipes.test.ts` (crit. 1, 2, 3, 6)
- `tests/e2e/incomplete-recipes.spec.ts` (crit. 1, 2, 4, 5, 7, 8)
- Helper `completeAction` in `tests/helpers/recipe-form.ts`.

## Aangepaste bestaande tests (oude regel "verplicht" vervangen door R-039)
- `tests/unit/recipe.test.ts`: 0 stappen is geen fout; lege tijd is "leeg", geen fout.
- `tests/db/recipes.test.ts`: `steps: []` wordt aanvaard.
- `tests/db/recipe-times.test.ts`: ontbrekende tijd en `null` bij update worden aanvaard.
- `tests/db/catalog-links.test.ts`: de "kapotte oude rij" breekt nu `recipes_total_ge_prep` (de `*_required`-checks bestaan na de migratie niet meer).
- `tests/e2e/recipe-form.spec.ts`, `recipe-times.spec.ts`, `overview-filters.spec.ts`: geen "stap/tijd verplicht"; rij zonder tijden wordt rechtstreeks met `null` ingevoegd (geen `drop constraint recipes_*_required` meer).

## Dekking per criterium
1. Stappen: unit, db, e2e (opslaan zonder stap en tijden; opgeslagen waarden `[]`/`null`).
2. Tijden: unit (`parseMinutes`, `validateRecipe`, `toRow`, `draftFromRecord`), db (null, volgorde, bereik, null teruglezen), e2e (tijd leegmaken, heropenen is leeg).
3. Behoud: db controleert statisch dat de migratie geen update/delete/truncate bevat, én past de migratie in een teruggedraaide transactie toe op rijen uit de oude toestand en vergelijkt steps en tijden voor/na. Vereist bestand `supabase/migrations/*_incomplete_recipes.sql` (naam uit het plan) met `drop constraint recipes_prep_required, recipes_total_required`.
4. Teksten: e2e in nl en fr, enkel één ontbrekende tijd, 0 versus leeg, geen zijwaartse scroll, geen teksten bij een compleet recept (met echte foto).
5. Aanvullen: e2e auteur (4 knoppen/links, ≥ 44 px, opent `/bewerken`, nl en fr); andere gebruiker en beheerder 0.
6. Filter: db via `applyTimeFilter` op `recipes` en op de favorieten-join (inner join `favorites`); sortering: unit voor prep/total, asc/desc.
7. Overzichtkaart: e2e (alleen prep, alleen totaal, geen tijden, geen "·", "–" of "0 min"). Tegels (R-036) bestaan nog niet: niet gedekt.
8. Variant: unit (`variantDraft` → `pruneDraft` → `toRow`), e2e (variant maken en meteen opslaan, drie teksten).
9. Sleutels: unit controleert dat de sleutels `recipe.stepsMissing`, `time.prepMissing`, `time.totalMissing`, `photos.none`, `recipe.complete` bestaan, niet leeg zijn, de NL-teksten uit de requirement hebben, en dat `form.stepsRequired` en `form.minutesRequired` weg zijn. De namen komen uit het plan; kiest de ontwikkelaar andere namen, dan past hij de tests aan. `en.json` bestaat nog niet en wordt niet getest.

## Niet gedekt
- Statische controle op `aria-required`/`required` op de tijdvelden (alleen gedrag getest).
- Dezelfde regel voor tegels (T-037).
- Criterium 6 als Playwright-test op het overzicht (de db-test dekt de filterlogica).
