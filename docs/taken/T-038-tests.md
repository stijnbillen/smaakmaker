# T-038 — tests (R-035, Engels als derde taal)

## Niet gedraaid
In deze sessie vroeg elk `node`/`npx`-commando om goedkeuring, dus `npx tsc --noEmit`, `vitest` en `playwright --list` zijn **niet** uitgevoerd. De tests zijn met de hand nagekeken tegen de bestaande code. De ontwikkelaar moet na het bouwen `npx tsc --noEmit` draaien. Een tsc-fout in een testbestand is dan mijn fout.

Zonder `src/i18n/en.json` en zonder `'en'` in `Language` compileren de tests niet. Dat zijn de testnaden die de ontwikkelaar moet maken.

## Gedekt per criterium
1. **en.json en de sleutels** (`tests/unit/i18n.test.ts`)
   - de drie paren nl↔fr, nl↔en en fr↔en via `compareTexts` in beide richtingen;
   - geen lege waarden;
   - steekproef: `nav.profile`, `language.en`, `time.hours`, `time.minutes`;
   - "geen Engelse waarde gelijk aan de Nederlandse", met een korte toegestane lijst;
   - compile-controle `Record<TextKey,string> = en` en een controle dat `t.ts` `en satisfies Record<TextKey, string>` bevat;
   - `English` staat in `ALLOWED_LITERALS`.
2. **Taalkeuze**
   - unit (`language.test.ts`): `setLanguage('en')` bewaart `en`, zet `html lang` en titel en verwittigt subscribers; `locale()` is `en-GB`.
   - e2e (`language.spec.ts`), op aanmelden en profiel en in elke interfacetaal:
     - drie knoppen met een eigen `lang`-attribuut en minstens 44 × 44 px;
     - wisselen zonder reload of navigatie-event, met behoud van het ingevulde adres;
     - `html lang` en titel volgen;
     - na een reload blijft het Engels.
3. **Eerste bezoek**
   - unit: `detectLanguage` (en-GB, EN, en-US, fr-BE, de, `['nl-BE','en-GB']`, `[]`) en `loadLanguage` (opgeslagen `en`, en `'EN'`, `' en'`, `'de'`, `''` vallen terug op de browsertaal);
   - e2e: browser `en-GB` zonder keuze, `seedLanguage('en')` met browser `nl-BE`, en een onbekende opgeslagen waarde in `en-GB`, `fr-BE` en `de-DE`.
4. **Alle teksten vertaald**
   - compile via `satisfies` (zie 1);
   - e2e (`english.spec.ts`): elke route uit `routes.ts`, het overzicht met filters open, de detailpagina op elk tabblad, de bevestigingsvraag voor verwijderen (alertdialog) en de foutmelding van het formulier zonder titel;
   - de scan zoekt zichtbare tekst, `aria-label`, `placeholder`, `title` en `alt` die gelijk zijn aan een Nederlandse waarde met een afwijkende Engelse waarde, en heeft een negatieve controle op een Nederlandse pagina.
   - De bestaande scan "geen letterlijke tekst in componenten" blijft staan.
5. **Getalnotatie**
   - unit (`tests/unit/english-format.test.ts`, nieuw):
     - hoeveelheid `0.25` in het Engels en `0,25` in nl en fr;
     - `parseQuantity` met komma en punt in nl, fr en en;
     - `formatDuration`;
     - `formatDate` en `formatDateTime` in en-GB ("1 November 2026", "9 November 2026 at 14:05");
     - `formatRecipeSize` ("1.3 of 2 MB");
     - sterren "★ 4.3";
     - `ingredientLine`.
   - `i18n.test.ts` controleert small/medium/large.
   - e2e: 0.25 en "1 h 30 min" op de detailpagina, en "0,25" en "1 u 30 min" in het Nederlands.
6. **Mails**
   - unit (`email-templates.test.ts` aangepast):
     - takken fr, nl, en en een terugval met alle drie;
     - volgorde nl, fr, en strikt stijgend;
     - `lang="en"`;
     - 6 links en 6 codes;
     - onderwerp `{nl} / {fr} / {en}`;
     - het script met `en.json` geeft de gecommitte bestanden terug.
   - db (`email-invitations.test.ts`, `auth-invites.test.ts`):
     - `invite_user(…, 'en')` bewaart `lang = 'en'`;
     - bij een onbevestigde gebruiker wordt `user_metadata.lang` `en`;
     - `resend_invitation` met `en`;
     - een Engelstalige mail bevat alleen het Engelse blok;
     - de drietalige mail heeft het juiste onderwerp.
   - Het plakken in het dashboard is niet te testen (de eigenaar doet het).
7. **nl en fr ongewijzigd:** vergelijking met de fixtures `nl-before-T-038.json` en `fr-before-T-038.json` (alleen `language.en` is nieuw).
   - Afwijking van de brief: twee fixtures in plaats van één `nl-fr-before-T-038.json`. Ik kon geen script draaien om ze samen te voegen; de inhoud is een exacte kopie van `nl.json` en `fr.json` bij de start.
   - Het Engels draait één keer als rondgang in `english.spec.ts`.
8. **360 px in drie talen:** `layout.spec.ts` draait de rondgang voor nl, fr en en (geen horizontaal scrollen, geen afgesneden knoptekst, tikdoelen), plus een test dat de drie taalknoppen binnen 360 px staan.
9. **Gebruikersteksten:** `english.spec.ts` controleert titel, stap, bron, opmerking, reviewtekst en weergavenaam "Jan" in het Engels. Een ingrediëntnaam ("Boter") blijft Nederlands.

## Aangepaste bestaande tests (R-026 vervangen door R-035)
- `no-english.test.ts`: de controles op `en.json`, `'en'` en `en-GB` zijn weg. De controles op `name_en` en op Engelse catalogustermen blijven tot R-040.
- `language.test.ts`, `i18n.test.ts`, `language.spec.ts`: de afgevoerde waarde `en` is vervangen door `de`.
- Helpers: `en` toegevoegd aan `overview.ts` (Lang), `recipe-form.ts` (`text`, `en`), `session.ts` (`seedLanguage`) en `supabase-admin.ts` (`inviteRpc`, `requestInviteMail`, `createInvitation`).
- `tests/helpers/retired-lang.ts` blijft bestaan voor de db-tests van de catalogus (`p_lang = 'en'` wordt daar geweigerd, want de databank kent nog geen `en`; R-040).

## Niet gedekt
- De migratie van de `invitations.lang`-check wordt alleen via het gedrag getest (db-tests).
- De vertaalkwaliteit van `en.json` is niet te toetsen, alleen dat het geen kopie van het Nederlands is.
- Een Dutch-name-in-Engels-lek uit de catalogus (bv. een tagnaam die toevallig gelijk is aan een interfacetekst) kan de rondgang in `english.spec.ts` vals doen falen. De ontwikkelaar of de eigenaar beoordeelt zo'n melding.
