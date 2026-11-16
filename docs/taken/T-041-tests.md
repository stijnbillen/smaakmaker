# T-041 — tests (R-038)

## Bestanden
- `tests/helpers/fake-facebook.ts`: nep-Facebook (poort 54399; `/minestrone`, `/onion-sauce`, `/login`, `/error`, `/empty`, `/slow`, `/redirect-ok`, `/redirect-away`, `/big`; teller via `/__count` en `/__reset`). Draait als eigen proces (`node tests/helpers/fake-facebook.ts`, Node 24 leest TS direct) of in-process via `ensureFakeFacebook()`.
- `playwright.config.ts`: `webServer` is nu een lijst; tweede server = nep-Facebook (`reuseExistingServer: true`).
- `tests/unit/facebookLink.test.ts`: crit. 3, 4, 5, 6 (pure module).
- `tests/db/import-link.test.ts`: crit. 1, 2, 3, 4, 5, 6, 7, 8 tegen de lokale functie.
- `tests/e2e/recipe-import-link.spec.ts`: crit. 1, 3, 6, 7, 8, 9 (+ fr/en).
- `tests/unit/i18n.test.ts`: lijst nieuwe sleutels aangevuld (crit. 10).

## Afspraken met de ontwikkelaar (testnaden)
- `supabase/functions/_shared/facebookLink.ts` exporteert `FACEBOOK_HOSTS` (array/Set-achtig met `toContain`; de test gebruikt `[...FACEBOOK_HOSTS]`), `checkFacebookUrl(raw): URL | null`, `extractDescription(html): string | null`, `fetchPageText(url: URL, { fetch, timeoutMs?, maxBytes?, maxRedirects?, rewrite?: (u: URL) => URL })` → `{ text } | { error: 'fetchFailed' }`.
- `fetchPageText` geeft aan `fetch` het adres als `string`/`URL` (de test doet `String(input)`) en `{ redirect: 'manual', signal }`; het lezen van de body moet ook door `timeoutMs` afgebroken worden (de test-stroom gaat in fout bij `signal.abort`).
- `rewrite` wordt alleen op het op te vragen adres toegepast, niet op de `Location`-controle.
- Functie-antwoorden: 401 / 400 `{error:'notFacebook'}` / 429 `{error:'tooMany'}` / 200 `{text}` of `{error:'fetchFailed'}` / 503. Tabel `public.import_fetches(id, user_id, fetched_at)`, functie `import_fetch_claim()`.
- Client toont: `import.linkNotFacebook` en `import.tooManyAttempts` bij het veld Link (`aria-describedby`, `aria-invalid`), `import.fetchFailed` bij het tekstvak met focus.
- De bestaande e2e-test "only a link … example.com" blijft ongewijzigd en klopt nog.

## Gedekt
1. Alleen link → importeren (e2e, db); beide ingevuld → geen ophaling (e2e).
2. 401 zonder auth, met anon-sleutel, vervalst/verlopen, kapotte handtekening; geen verzoek naar nep-server, geen rij (db).
   Build zonder service-sleutel: bestaand `tests/build/no-secrets.test.ts`.
3. Hostcontrole: unit-tabel, db (`notFacebook`), e2e (melding bij Link).
4. Doorverwijzingen: unit (3 ok, 4 faalt, naar elders zonder tweede verzoek, relatief) en db.
5. Grenzen: unit (entiteiten, volgorde, og vs description, tags/script, 10.000 codepunten, tijd, 1 MB) en db (echte 12 s-test).
6. Mislukt ophalen: unit, db (500, login, leeg, groot, 404), e2e (melding, focus, link behouden, daarna plakken met Bron).
7. Teller: db (20 → `tooMany`, 19 → nog één, ouder dan 24 u telt niet, mislukte tellen, 25 gelijktijdig ≤ 20, per gebruiker, geen toegang via PostgREST voor gebruiker en anon), e2e (melding).
8. Gelijkheid link/plakken voor beide voorbeelden (e2e), tekst gelijk aan fixture (db).
9. Onbereikbaar: afgebroken aanroep, 503, en opnieuw proberen (e2e).
10. Sleutels: i18n-test aangevuld; fr/en-meldingen getest in e2e.

## Niet gedekt
- 503 `unavailable` echt door een onbereikbare databank: niet nabootsbaar; alleen via `page.route` in e2e.
- Crit. 1 e2e "teller in de databank verandert niet" bij beide velden: gedekt via `attempts()` = 0.
- Strikt tijdgrens van 10 s in de functie zelf: db-test heeft marge 8–11,8 s.

## Status van het draaien
- `npx tsc --noEmit`: enige fout is de ontbrekende module `supabase/functions/_shared/facebookLink` (testnaad, door de ontwikkelaar te maken).
- `vitest`, `playwright --list` en de nep-server kon ik in deze sessie niet draaien (commando's werden niet toegestaan); ze zijn niet uitgevoerd. De ontwikkelaar/loop draait ze met het bouwcommando.
- Omdat de functie en de migratie nog niet bestaan, falen de db- en e2e-tests nu, zoals bedoeld.
