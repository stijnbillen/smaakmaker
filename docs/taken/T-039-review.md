# T-039 — review (R-040, Engels als derde taal: namen in de databank)

Bekeken: `REQUIREMENTS.md` R-040, `VRAGEN.md` (T-039 beantwoord: optie 1, geen beheer van tags en kookgerief), `docs/taken/T-039.md`, `docs/taken/T-039-tests.md` en de diff tegen `27ba51f` (migratie `20261115120000_catalog_names_en.sql`, client, i18n, tests).

## Algemeen
- `CLAUDE.md` is niet gewijzigd. Er wordt geen kernbeslissing geschonden. Tags en kookgerief krijgen geen admin-functie en gebruikers geen update-recht (antwoord van de eigenaar gevolgd). Rechten blijven in de databank. De nieuwe sleutel staat in alle drie de json-bestanden. Er komt geen geheime sleutel in de client.
- De migratie is nieuw, en oudere migraties blijven ongewijzigd. Functies met een ander resultaattype worden gedropt en opnieuw gemaakt, met hun grants. Beide overloads van `add_unit` aanvaarden `en`. De eerste versie van `merge_seeded_names` is herhaalbaar.
- De Engelse startlijst is nagekeken tegen `20261106110000_catalog_seed.sql`. Elk seed-ingrediënt en elke seed-eenheid heeft een regel. Er is geen sleutelbotsing met een naam of synoniem van een ander item, dus geen enkele regel wordt stil overgeslagen.
- De terugval (en→nl→fr, nl→fr→en, fr→nl→en) volgt crit. 3 letterlijk.
- Er is geen scope bij gekomen die niet in de taak hoorde.

## Bevindingen

### 1. Crit. 2 wordt per item niet getest, alleen geteld
- **Bestand:** `tests/db/catalog-names-en.test.ts:167-172`, in samenhang met `supabase/migrations/20261115120000_catalog_names_en.sql:376-378` en `:395-396`
- **Ernst:** laag
- **Rol:** tester
- **Probleem:** De migratie slaat een Engelse naam stil over als de sleutel al bij een ander item hoort. De test controleert alleen ≥ 150 en ≥ 25. Een startlijst-item zonder `name_en` valt dus niet op, terwijl crit. 2 "alle items" vraagt en het testplan (T-039.md crit. 2) "elk item van de startlijst" vraagt.
- **Voorstel:** Neem de Nederlandse namen van de seed op in de test, of selecteer de rijen met `name_nl is not null and name_fr is not null`, want gebruikersitems hebben één naam. Eis dan dat geen enkele rij `name_en is null` heeft.

### 2. Het deel over de eenheid in de test "geen verlies" valt altijd weg
- **Bestand:** `tests/db/catalog-names-en.test.ts:136`, `:142`
- **Ernst:** laag
- **Rol:** tester
- **Probleem:** `where name_nl = 'gram'` vindt nooit iets: de seed-eenheid heet `g`, en `gram` is een synoniem. Daardoor bevat het recept nooit een regel met `unit_id`. Het testplan vraagt "gekoppelde ingrediënt- en eenheidregels".
- **Voorstel:** Zoek de eenheid op via `unit_keys` met de sleutel `g`, of gebruik `seededId('unit', 'el')`. Laat de test falen als de eenheid ontbreekt, in plaats van de regel stil weg te laten.

### 3. De sorteertest vergelijkt de C-collatie met `localeCompare('en')` over de hele lijst
- **Bestand:** `tests/db/catalog-names-en.test.ts:499`
- **Ernst:** laag
- **Rol:** tester
- **Probleem:** De databank sorteert op `item_key(...) collate "C"`. De test herberekent de volgorde met de ICU-collatie van JavaScript, over alle ingrediënten, ook items die andere testbestanden tegelijk aanmaken. Bij leestekens, cijfers en ongewone tekens kunnen die twee volgordes verschillen. Dan faalt de test zonder dat er een fout in de code zit.
- **Voorstel:** Controleer alleen de relatieve volgorde van de eigen testitems (regel 497-498 doen dat al) en laat de vergelijking met de volledige lijst weg. Een alternatief: sorteer in de test met een vergelijking op codepunten van de gevouwen sleutel.

### 4. Het weigeren van een update met "hacked" wordt alleen voor tags nagekeken
- **Bestand:** `tests/db/catalog-names-en.test.ts:214`
- **Ernst:** laag
- **Rol:** tester
- **Probleem:** Na een poging om kookgerief bij te werken wordt alleen de tabel `tags` gecontroleerd op `name_en = 'hacked'`.
- **Voorstel:** Controleer ook `public.equipment`.

### 5. Verouderd commentaar ("in beide talen", "optionele Franse naam")
- **Bestand:** `src/lib/namedItems.ts:1`, `src/lib/namedItems.ts:11`, `src/components/TagPicker.tsx:54`
- **Ernst:** laag
- **Rol:** ontwikkelaar
- **Probleem:** Het commentaar beschrijft nog twee talen ("optional French name", "one name in both languages"). Er zijn nu drie namen, en een gebruikersitem heeft één naam voor alle talen.
- **Voorstel:** Pas het commentaar aan naar drie talen ("one name for all languages").
