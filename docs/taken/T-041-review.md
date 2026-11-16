# T-041 — review (R-038)

Bekeken: de diff in de werkboom tegen `c40b2da`, inclusief de nieuwe bestanden (`supabase/functions/`, migratie `20261116110000_import_fetch_limit.sql`, `tests/helpers/fake-facebook.ts`, `tests/unit/facebookLink.test.ts`, `tests/db/import-link.test.ts`, `tests/e2e/recipe-import-link.spec.ts`). `CLAUDE.md` is niet gewijzigd. Er is geen kernbeslissing geschonden: er is één Edge Function, ze gebruikt geen service-role-sleutel, de teller staat in een `security definer`-functie met rij-niveau-regels zonder policies, de teksten staan in de drie talen en er is één nieuwe migratie.

Specifiek nagekeken, zonder bevinding:
- **Host-allowlist.** Er is een exacte vergelijking met de vijf hosts. Het ruwe gezag-deel wordt gecontroleerd op `@` en `:`, en het adres moet `https:` zijn. IP-adressen, `localhost`, een afsluitende punt en `facebook.com.evil.example` worden geweigerd. De unit-tabel dekt alle voorbeelden uit het criterium.
- **SSRF via doorverwijzingen.** De functie gebruikt `redirect: 'manual'`. Elke `Location` wordt tegen het huidige adres opgelost en gaat opnieuw door `checkFacebookUrl`, met hoogstens 3 sprongen. De unit-test toont dat het tweede adres niet opgevraagd wordt.
- **Aanmelding.** De functie controleert zelf via `/auth/v1/user`, naast `verify_jwt`. De db-test dekt de anon-sleutel als token, een vervalst token, een verlopen token en een kapotte handtekening. In al die gevallen krijgt de nep-server 0 verzoeken en komt er 0 rijen bij.
- **Limiet van 20 en gelijktijdige aanroepen.** De functie neemt `pg_advisory_xact_lock` per gebruiker. Onder read committed krijgt elke instructie in plpgsql een nieuwe snapshot, dus de telling ziet de rijen die eerder gecommit zijn. De test met 25 gelijktijdige aanroepen eist hoogstens 20 doorgelaten en minstens 5 geweigerd, en is dus niet altijd groen.
- **Geheime sleutels.** De client importeert alleen de pure module. De functie leest alleen `SUPABASE_URL`, `SUPABASE_ANON_KEY` en `IMPORT_LINK_TEST_ORIGIN`.
- **Test-origin in productie.** `rewrite` werkt alleen als `SUPABASE_URL === 'http://kong:8000'`. In de cloud is dat `https://<ref>.supabase.co`, dus daar wordt de variabele genegeerd.

## Bevindingen

### 1. `supabase/functions/.env` staat niet in git, dus de tests vragen bij een schone checkout echt Facebook op
- **Bestand:** `.gitignore:7` (regel `.env`), `supabase/functions/.env:1-3`, `docs/beslissingen.md` (blok T-041, punt "Testomleiding … (in git, zonder geheimen)")
- **Ernst:** hoog
- **Voor:** ontwikkelaar
- **Probleem:** `git check-ignore -v supabase/functions/.env` geeft `.gitignore:7:.env`. Het bestand dat `IMPORT_LINK_TEST_ORIGIN` zet, wordt dus nooit gecommit. Het plan (stap 4) en `docs/beslissingen.md` zeggen wel dat het in git staat. Bij een schone checkout of op een andere machine is de testomleiding niet actief. De db- en e2e-tests sturen dan `https://www.facebook.com/minestrone`, `/login`, `/slow` enzovoort via de functie naar het echte Facebook. Dat schendt criterium 8 ("De tests halen nooit echt Facebook op") en de kernbeslissing dat tests alleen lokaal draaien. De tests falen dan ook, maar pas nadat het echte Facebook al bevraagd is. De groene build hangt dus af van een bestand dat alleen op deze laptop staat.
- **Voorstel:** Voeg `!supabase/functions/.env` toe aan `.gitignore` (na de regel `.env`) en commit het bestand. Het bevat geen geheimen. Een alternatief is de waarde via `[edge_runtime.secrets]` in `supabase/config.toml` zetten, zoals stap 4 al voorziet. Overweeg ook een veiligheidsnet: `ensureFakeFacebook()` of een `beforeAll` doet één aanroep naar `/minestrone` en faalt meteen als de teller van de nep-server niet stijgt. Dan wordt een ontbrekende omleiding opgemerkt na één verzoek, in plaats van na tientallen verzoeken naar Facebook.

### 2. Tekst die tijdens het ophalen ingetikt wordt, gaat verloren
- **Bestand:** `src/pages/ImportRecipePage.tsx:69-94`, `src/pages/ImportRecipePage.tsx:163-170` (textarea)
- **Ernst:** laag
- **Voor:** ontwikkelaar
- **Probleem:** Tijdens het ophalen (tot ±10 s) is alleen de knop uitgeschakeld. Begint de gebruiker in die tijd zelf te plakken of te typen, dan overschrijft `setText(got.text)` die invoer, en wordt de opgehaalde tekst geïmporteerd in plaats van de geplakte. Dat botst met "wat de gebruiker intikte blijft staan" en met de regel dat geplakte tekst voorgaat op een link.
- **Voorstel:** Zet de textarea op `readOnly` zolang `fetching` waar is. Of lees na het ophalen `latest.current.text`: is die niet leeg, gebruik dan die tekst en laat de opgehaalde tekst vallen.

### 3. `LOCAL_STACK` is ook waar bij een zelf gehoste Supabase
- **Bestand:** `supabase/functions/import-link/index.ts:19`
- **Ernst:** laag
- **Voor:** ontwikkelaar
- **Probleem:** `http://kong:8000` is ook de `SUPABASE_URL` in de docker-compose-opstelling van een zelf gehoste Supabase. Daar beschermt alleen het ontbreken van `IMPORT_LINK_TEST_ORIGIN` tegen omleiden. Voor de cloud-uitrol uit de taak is dat in orde. De bescherming steunt dan wel op één voorwaarde in plaats van twee.
- **Voorstel:** Volstaat zoals het is voor dit project. Schrijf de aanname eventueel bij in het commentaar, of controleer daarnaast dat `TEST_ORIGIN` naar `host.docker.internal` of naar een loopback-adres wijst.

BEVINDINGEN: 1/0
