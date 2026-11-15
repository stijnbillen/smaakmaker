# T-039 — tests (R-040, Engels als derde taal)

VRAGEN.md: antwoord voor T-039 is optie 1 (geen beheer van tags en kookgerief). De tests volgen dat: Engelse namen van tags en kookgerief komen alleen uit de startlijst, en er is geen admin-functie voor.

## Nieuwe bestanden
- `tests/db/catalog-names-en.test.ts` (Vitest tegen lokale Supabase): crit. 1, 2, 4, 5, 6, 8, 9 aan de databankkant.
- `tests/unit/names-en.test.ts`: crit. 3, 6 (`findItem`/`addNamed`), 9 (`sortByShownName`) en 10 (sleutel `catalogAdmin.nameEn`).
- `tests/e2e/catalog-names-en.spec.ts` (Playwright, 360 px, in het Engels; nl/fr als negatieve controle): crit. 3, 4, 5, 7, 8, 9.

## Aangepaste bestaande tests (R-040 draait R-026 crit. 3 en 7 om)
- `tests/unit/no-english.test.ts`: de blokken "geen `name_en`" en "geen Engelse catalogustermen" zijn vervangen door controles dat `name_en` (migratie) en `nameEn` (client) bestaan. De leescontrole blijft.
- `tests/helpers/english-terms.ts` en `tests/helpers/retired-lang.ts`: verwijderd.
- `tests/db/catalog.test.ts`: de tests "geen Engelse sleutel" zijn weg; de kolomtest eist nu `name_en`; de weigering van een onbekende taal gebruikt `'de'`.
- `tests/db/catalog-suggest.test.ts`: onbekende taal = `'de'`/`'es'`, `'en'` is niet meer verboden.
- `tests/db/catalog-admin.test.ts` en `tests/db/unit-measure.test.ts`: `admin_update_catalog` krijgt `p_name_en: null` (het oude signatuur verdwijnt).
- Unit-tests met `{ name, nameFr }`, `{ id, nameNl, nameFr }` e.d. krijgen `nameEn: null` (bilingual-data, tags, equipment, catalog, ingredientPicker, recipe-catalog, shoppingList, suggest, catalogAdmin, unitMeasure).

## Dekking per criterium
1. Optionele naam, minstens één, geen verlies: gedekt (db). Alleen-`name_en`, drie lege namen (23514), lengtegrenzen 80/20/30/30 (ook tekens i.p.v. bytes) en een herhaalde `merge_seeded_names()` die jsonb, tags, kookgerief en rijtellingen gelijk laat. Opmerking: de migratie zelf draait vóór de tests; een echte "vóór/na"-migratietest kan niet zonder de migratie opnieuw af te spelen. De herhaalbare functie is wat testbaar is (zoals de bestaande migratietest).
2. Startlijsten: gedekt (db): ≥150 ingrediënten en ≥25 eenheden met `name_en`, alle 17 tags en 10 kookgerief-items, de voorbeelden (potato, tbsp+tablespoon, tsp+teaspoon, clove, soup, oven, stick blender), geen update/insert-recht op tags/kookgerief, geen admin-functie voor tags/kookgerief. Niet gedekt: de exacte Engelse naam van elke andere startlijst-rij (de brief noemt ze niet).
3. Weergave: gedekt (unit voor `displayName`, `shownName`, terugvalvolgorde; e2e Engels voor detail, formulier, suggesties, filter en boodschappenlijst; nl/fr letterlijk gelijk). "Voor `nl` is de volgorde nl → fr → en" is in unit gedekt.
4. Items van gebruikers: gedekt (db: `add_ingredient`/`add_unit` met `'en'` vullen alleen `name_en`, beide `add_unit`-signaturen, `'de'` → 22023, nieuwe tag/kookgerief heeft `name_fr` en `name_en` null; e2e: "Yes" bij nieuw ingrediënt en terugval in het Nederlands).
5. Zoeken en suggesties: gedekt (db: "onion" ↔ "ui", substring van een Engelse naam, `search_term_info` en `suggest_*` met nl/fr/en, "potatoe" → potato afstand 1, Engelse naam in het resultaat, sortering bij gelijke score op de Engelse naam; e2e nl "onion", en "ui").
6. "Bestaat al": gedekt (db: `add_ingredient('Potato','nl')`, `add_unit('Tablespoon','fr')`, tags `Soup`, kookgerief `stick blender` via een recept, sleutelbotsing beide richtingen 23505; unit: `findItem`/`addNamed`). `resolve_tags` en `recipe_equipment_resolve` zijn niet aanroepbaar voor gebruikers, dus de test loopt via het opslaan van een recept (zoals de bestaande tests).
7. Filteren: gedekt (e2e Engels, tag soup en kookgerief stick blender, URL houdt de canonieke naam).
8. Beheer: gedekt (db: `admin_update_catalog` met `p_name_en`, 23505 met id, 42501, `admin_list_catalog` met `name_en` en zoeken, `admin_merge_catalog` met synoniemen; e2e: veld in nl/fr/en, bewaren, "Bestaat al bij…" in het Engels). Niet gedekt: de exacte weergave "nl / fr / en" in de lijst; de test controleert alleen dat de Engelse naam in de lijst staat. "Bestaat al bij" is alleen in het Engels getest.
9. Sorteren: gedekt (unit `sortByShownName` met `en`; db `admin_list_catalog` zonder term met `p_lang='en'`; e2e kookgerief-chips alfabetisch op Engelse naam).
10. Teksten: gedekt (unit controleert de drie waarden van `catalogAdmin.nameEn`; de bestaande i18n-test controleert gelijke sleutels).

## Niet gedekt
- Risico "botsing met gebruikersgegevens" in de migratie (bestaande gebruikersitem "potato"/"tbsp" wordt overgeslagen): kan alleen vóór de migratie getest worden, dus niet in deze testopzet.
- Taal `fr` voor "Bestaat al bij…" en e2e van `catalogAdmin.exists` in nl/fr.

## Status van de uitvoering
- `npx tsc --noEmit` draaide: alleen fouten op ontbrekende productienaad `nameEn` (hieronder). Eigen testfouten zijn er niet.
- Vitest en `playwright --list` konden in deze sessie niet draaien (commando's vragen goedkeuring in de niet-interactieve sessie). De ontwikkelaar draait ze na de bouw; `npx playwright test tests/e2e/catalog-names-en.spec.ts --list` is de eerste controle.

## Testnaad voor de ontwikkelaar
De typecheck faalt tot de productietypes `nameEn` kennen: `NamedItem` (`src/lib/namedItems.ts`), `CatalogItem` (`src/lib/catalog.ts`) en `Suggestion` (`src/lib/suggest.ts`). De bestaande tests geven `nameEn: null` mee, dus `nameEn` mag verplicht zijn. `displayName`/`shownName` moeten `'en'` afhandelen (nl→fr→en, fr→nl→en, en→nl→fr), `findItem` en `addNamed` ook de Engelse naam. Voor de db-tests: `name_en` op alle vier de tabellen, `p_name_en` in `admin_update_catalog`, `name_en` in de resultaten van `suggest_*`, `admin_list_catalog` en `equipment_choices`.
