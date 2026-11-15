# T-035 — review (R-039 Onvolledige recepten)

Gelezen: `CLAUDE.md`, R-039 in `REQUIREMENTS.md`, `docs/taken/T-035.md`, `docs/taken/T-035-tests.md`, de volledige werkkopie-diff tegen `cca845c` (inclusief nieuwe bestanden). `VRAGEN.md` heeft geen blok voor T-035.

## Controle kernbeslissingen
- `CLAUDE.md` is **niet** gewijzigd.
- Limieten in de databank: de migratie `20261115100000_incomplete_recipes.sql` laat alleen `recipes_prep_required`/`recipes_total_required` vallen en zet `recipe_steps_valid` op 0–40. Bereik, `recipes_total_ge_prep` en de stapregel 1–1000 tekens blijven. Er is geen `update`, `delete` of `truncate`, dus geen gegevensverlies (crit. 3).
- Rechten: "Aanvullen" hangt aan `canEdit` (alleen de auteur). Bewerken blijft via de bestaande update-policy.
- Teksten: de vijf nieuwe sleutels staan in `nl.json` en `fr.json`. De dode sleutels `form.stepsRequired` en `form.minutesRequired` zijn uit beide weg. `en.json` bestaat nog niet, zoals de Notities in `PROGRESS.md` voorzien.
- Stijl via tokens (`--color-text-muted`, `--font-size-sm`, `--space-*`). Commentaar is Engels en legt het waarom uit.

## Dekking per criterium
1. 0 stappen: unit, db en e2e. 41 stappen, `""` en 1001 tekens worden geweigerd (db 23514). De laatste stapregel is te verwijderen, want `RowButtons` zet "verwijderen" nooit uit.
2. Tijden optioneel: `parseMinutes('')` geeft `null`, `toRow` schrijft `null` en "0" blijft 0. De volgorde wordt alleen gecontroleerd als beide tijden ingevuld zijn. Dat is gedekt met unit, db en e2e (veld leegmaken en heropenen).
3. Behoud: een statische test plus een migratie-in-transactie op oude rijen.
4. Teksten op de detailpagina: e2e in nl en fr, 0 tegenover leeg, geen zijwaartse scroll.
5. "Aanvullen": e2e voor de auteur (4 knoppen, elk ≥ 44 px, opent `/bewerken`), voor een andere gebruiker en voor een beheerder (0 knoppen).
6. Filter: `lte` sluit `null` uit (db-test). Sorteren: `compareNullable` zet `null` onderaan, in unit vastgelegd voor beide velden en beide richtingen.
7. Overzichtskaart: e2e. De tegels bestaan nog niet; dat is terecht buiten deze taak.
8. Variant: unit en e2e.
9. Sleutels: unit.

## Bevindingen

### 1. tests/db/incomplete-recipes.test.ts:169 — laag — tester
**Probleem:** De favorietentest gebruikt een `favorites!inner(recipe_id)`-join. De app filtert de favorieten met `applyFavoritesOnly`, dus `.eq('is_favorite', true)` (`src/lib/favorites.ts:24`). De test volgt daardoor een ander pad dan de echte lijst. De uitkomst klopt wel, omdat `lte` op `null` hoe dan ook wegvalt.
**Voorstel:** In de `fav`-tak `applyFavoritesOnly(a.client.from('recipes').select('id'))` gebruiken in plaats van de join.

### 2. tests/db/incomplete-recipes.test.ts:120-125 — laag — tester
**Probleem:** De "toestand vóór de migratie" zet alleen de twee `*_required`-checks terug. `recipe_steps_valid` blijft op de nieuwe 0–40-versie staan. De test bewijst dus dat de rijen blijven bestaan, maar bootst de oude toestand niet volledig na.
**Voorstel:** In dezelfde teruggedraaide transactie eerst de oude functie (1–40) herstellen, of in een comment vermelden dat dat bewust niet gebeurt.

### 3. src/styles/base.css:1182-1183 — laag — ontwikkelaar
**Probleem:** De maten van de vervangafbeelding op de detailpagina (`96px` × `72px`) zijn losse waarden en geen tokens. Volgens `CLAUDE.md` komen afstanden uit tokens.
**Voorstel:** Een token gebruiken als die bestaat (bijvoorbeeld de maat van de vervangafbeelding in het overzicht), of er een toevoegen in `tokens.css`.

## Opmerking (geen bevinding)
Volgens `T-035-tests.md` heeft de tester Vitest en Playwright niet gedraaid. Ik heb ze evenmin gedraaid, want mijn rol leest alleen. De bouwloop moet ze bij de eindcontrole draaien: de db- en e2e-tests hangen af van de lokale Supabase met de nieuwe migratie.
