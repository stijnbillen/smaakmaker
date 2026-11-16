# T-040 — review (R-037, recept inladen uit tekst)

Gelezen: `CLAUDE.md`, R-037, `VRAGEN.md` (T-040, beantwoord: optie 1, "cup" wordt kop), `docs/taken/T-040.md`, `docs/taken/T-040-tests.md` en de diff (inclusief de nieuwe bestanden en de migratie `20261116100000_recipe_import.sql`).

`CLAUDE.md` is niet gewijzigd. Er wordt geen kernbeslissing geschonden: er is een nieuwe migratie, de rechten staan in de databank (geen update-recht op `original_text`, een check voor varianten), de limiet van 2 MB telt de tekst mee in `recipe_text_bytes`, de teksten staan in de drie json-bestanden en er zijn geen geheime sleutels. De beslissing van de eigenaar over "cup" is gevolgd (db-test `cup`/`cups` → kop, e2e "1 kop"/"2 kop" en `unit_id` van kop).

## Bevindingen

### 1. `src/lib/recipes.ts:347-349` (samen met `src/lib/recipe.ts:436`): opnieuw proberen na een verloren antwoord mislukt altijd
- **Ernst:** middel
- **Rol:** ontwikkelaar (daarna tester)
- **Probleem:** Het importscherm gebruikt één `SaveSession` voor het hele scherm (`ImportRecipePage.tsx:31`), zodat "Probeer opnieuw" na een verloren antwoord dezelfde rij vindt. Bestaat de rij al, dan geeft de insert in `createRecipe` 23505 en loopt het verder als `updateRecipe(session.recipeId, draft, session)`. Die draft heeft `originalText` gezet, dus `toRow` schrijft `original_text` mee in de update. Op die kolom heeft niemand een update-recht (zo wil het de migratie), dus de update faalt met 42501. Wat de gebruiker ziet: het recept staat in de databank, maar de app toont "Importeren mislukt. Probeer opnieuw." en blijft op het importscherm. Elke volgende poging faalt op dezelfde manier. Precies dit pad hoort R-001/R-037 crit. 15 ("Geen verbinding. Probeer opnieuw.") af te dekken. Het commentaar bij `toRow` ("an update … never mentions it") klopt voor dit pad niet.
- **Voorstel:** Laat `original_text` weg in de update van het 23505-pad. Dat kan door in `createRecipe` `updateRecipe(session.recipeId, { ...draft, originalText: undefined }, session)` door te geven, of door `toRow` een vlag "insert" te geven en `original_text` alleen dan te schrijven. De tester voegt een test toe: een unittest met een nagebootste client, of een e2e-test die het eerste antwoord op de insert na het bewaren afbreekt (`route.fetch()` en dan `route.abort()`) en daarna "Probeer opnieuw" kiest. Verwacht: de detailpagina met de melding, precies één recept, en `original_text` ongewijzigd.

### 2. `src/pages/RecipeDetailPage.tsx:36`: de melding "Recept bewaard." blijft bij herladen
- **Ernst:** laag
- **Rol:** ontwikkelaar
- **Probleem:** De melding komt uit `location.state`. De browser bewaart die state in de geschiedenis, dus na herladen, of na terug- en weer vooruitgaan, verschijnt "Recept bewaard. Controleer de ingrediënten." opnieuw.
- **Voorstel:** Maak de state leeg nadat de melding getoond is (`navigate(location.pathname, { replace: true, state: null })` in een effect), of neem de melding over in een lokale state.

### 3. `REQUIREMENTS.md` R-037 crit. 8 (tekst "een onbekende eenheid ('pinch')"): het voorbeeld klopt niet meer
- **Ernst:** laag
- **Rol:** tester (ter informatie, hiervoor hoeft niets in de code te veranderen)
- **Probleem:** Na het antwoord van de eigenaar (één regel, zonder uitzondering) wordt "pinch" de eenheid snuf, en de tests controleren dat (`recipe-import.test.ts:242`, e2e r. 208-210). In R-037 staat "pinch" nog als voorbeeld van een onbekende eenheid. De tests volgen terecht het antwoord, maar de requirement en de tests spreken elkaar op dit punt tegen.
- **Voorstel:** Laat de eigenaar bij een volgende bijwerking van R-037 "pinch" vervangen door "handful", het voorbeeld dat de tests al gebruiken.
