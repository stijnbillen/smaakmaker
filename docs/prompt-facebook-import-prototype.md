# Prompt voor een aparte sessie: prototype Facebook-import

Kopieer alles onder de streep in een nieuwe Claude Code-sessie. Werk in een **lege map buiten Smaakmaker** (bv. `C:\Users\bs13\Dev\Apps\fb-recipe-import`), zodat de Smaakmaker-code ongemoeid blijft. Zet de links en foutmeldingen die bij jou misgaan in `voorbeelden.md` in die map, of plak ze in de eerste vraag.

---

Je bouwt een **standalone prototype** (Node + TypeScript, geen framework nodig) dat een recept uit een Facebook-bericht haalt. Het is een proeftuin: de eigenaar test hem zelf op echte links, wij verbeteren hem, en pas als hij goed werkt wordt de code in de app "Smaakmaker" ingebouwd. Schrijf daarom de logica als losse, pure modules met duidelijke in- en uitvoer, en hou de verpakking (CLI of kleine lokale webpagina) dun.

## Achtergrond
Smaakmaker is een Nederlandstalige recepten-PWA (React + TypeScript, Supabase). Er is een eerste versie van "recept inladen via een Facebook-link": een Supabase Edge Function haalt de pagina op en leest de beschrijving, en daarna ontleedt een regelgebaseerde parser de tekst. In de praktijk werkt dat nog niet goed. De eigenaar geeft je de links waar het misgaat. **Begin met reproduceren**: haal die links op, bewaar de ruwe respons (headers, status, body) in `fixtures/` en leg vast wat er precies terugkomt (inlogmuur, afgekapte tekst, lege beschrijving, doorverwijzing, enz.). Zonder dat weten we niet wat we oplossen.

Voorbeelden van wat de ontleder moet aankunnen staan in de Smaakmaker-repo (alleen lezen, niet wijzigen): `C:\Users\bs13\Dev\Apps\smaakmaker\tests\fixtures\import-minestrone.txt` en `import-onion-sauce.txt` (echte bijschriften: Engelstalig, sterretjes en bullets, soms zonder porties of bereiding, hashtags en een "volg de link"-zin die geen ingrediënt is). Bestaande code om van te leren, niet blind te kopiëren: `src\lib\importText.ts` (de parser), `supabase\functions\_shared\facebookLink.ts` en `supabase\functions\import-link\index.ts` (ophalen met hostlijst, doorverwijzingen en limieten), en R-037 en R-038 in `REQUIREMENTS.md`.

## Deel 1: de tekst uit het bericht halen (eerst dit)
Doel: gegeven een Facebook-adres (`facebook.com`, `www.`, `m.`, `fb.watch`, `fb.com`, ook deel-links als `/share/p/…`, `/share/r/…`, `/reel/…`, `/watch/?v=…`, `/posts/…`), geef de volledige bijschrifttekst terug, of een duidelijke reden waarom dat niet lukt.

Onderzoek en vergelijk, per strategie met een echt resultaat op de testlinks:
- Gewone `GET` met verschillende `User-Agent`-waarden (browser, mobiel, de link-preview-robot `facebookexternalhit/1.1`) en met `Accept-Language`.
- Welke bronnen in de HTML bevatten de tekst: `og:description`, `<meta name="description">`, `og:title`, JSON-LD, ingebedde JSON in `<script>`-blokken. Let op afkappen (vaak ±200 tekens met "… Meer weergeven"), HTML-entiteiten, `\n`-verlies en emoji.
- Doorverwijzingen en inlogmuren (`/login`, `checkpoint`), en of de `m.`- of `mbasic.`-variant volledigere tekst geeft.
- De officiële oEmbed-eindpunten voor berichten en video's: wat vereisen ze (app-token?), wat geven ze terug? Gebruik **geen** geheime sleutels of persoonlijke accounts in dit prototype; noteer alleen of het kan, en wat het zou vragen.

Regels voor het ophalen: alleen het ene adres dat de gebruiker opgeeft; geen inloggen, geen cookies van de eigenaar, geen massaal ophalen, geen omzeilen van beveiligingen. Doorverwijzingen handmatig volgen (hoogstens 3) en elke bestemming opnieuw tegen een hostlijst controleren; time-out 10 s; hoogstens 1 MB lezen; tekst hoogstens 10.000 tekens. Faalt iets, dan een duidelijke foutsoort (`notFacebook`, `loginWall`, `empty`, `truncated`, `timeout`, `fetchFailed`), nooit een stille lege uitvoer.

Uitvoer van de module: `fetchPostText(url, opts?) → { ok: true, text, source, truncated } | { ok: false, reason }`, waarbij `source` aangeeft uit welke bron de tekst kwam. Schrijf tests met opgeslagen fixtures (geen echt netwerk in de tests) en een apart handmatig script dat de echte links aflegt. Rapporteer eerlijk wat niet te halen is. Is volledige tekst niet haalbaar zonder login, zeg dat dan duidelijk en stel een gebruiksvriendelijke terugval voor (bv. de gebruiker de tekst laten plakken, of een bookmarklet/deel-actie), in plaats van iets fragiels te bouwen.

## Deel 2: het recept uitlezen (pas als deel 1 een tekst oplevert)
Doel: uit de tekst een gestructureerd recept maken en **ook de bereiding** lezen, want de eerste versie las vooral ingrediënten.

`parseRecipe(text) → { title, portions, ingredients: [{ quantity, unit, name, raw }], steps: string[], times?: { prepMinutes?, totalMinutes? }, notes? }`

- Titel: eerste niet-lege regel (hoogstens 100 tekens), zonder emoji aan het eind of "How to make"-ruis waar zinvol.
- Porties uit "Serves 4", "4 personen", "voor 4", "makes 12"; ontbreekt het, dan 1.
- Ingrediënten: kopjes ("Ingredients", "Ingrediënten", "Benodigdheden"), bullets of sterretjes, regels die met een hoeveelheid beginnen. Hoeveelheden als `1`, `1,5`, `1.5`, `1/2`, `½`, bereik `2-3` (laagste getal). Eenheden: g, kg, ml, l, el/tablespoon/Tbsp, tl/teaspoon/tsp, cup, pinch, clove, stuk. Onbekende eenheid blijft vrije tekst. "Salt to taste" krijgt geen hoeveelheid. Hashtags en "volg de link"-zinnen zijn geen ingrediënt.
- Bereiding: kopjes ("Method", "Instructions", "Directions", "Bereiding", "Werkwijze", "Steps"), genummerde regels (`1.`, `1)`, `Step 1`), of alinea's na de ingrediënten. Eén string per stap, zonder nummer. Tijden in de tekst ("bake 25 minutes", "1 hour") als aanwijzing voor `times`, niet als zekerheid.
- Meertalig: Nederlands, Frans en Engels in kopjes en eenheden.
- Onvolledig is toegestaan: geen bereiding of geen tijden is geen fout; teruggeven wat er is. Niets herkend, dan een duidelijke "niets gevonden", geen leeg recept.

Schrijf tabeltests met echte voorbeelden (de twee fixtures hierboven, plus minstens vijf van de eigenaar-links: kort, lang, Nederlands, zonder kopjes, met emoji-bullets). Voor elke fout die de eigenaar vindt komt eerst een falende test.

## Verpakking
Een CLI (`npx tsx src/cli.ts <url>`) die de ruwe bron, de gevonden tekst en het ontleedde recept als JSON toont, plus optioneel één lokale pagina waar je een link of tekst plakt en het resultaat naast de ruwe tekst ziet. Houd het klein. Wat de eigenaar nodig heeft om te testen is: link erin, zien wat er is opgehaald en hoe het is uitgelezen, en waar het misgaat.

## Werkwijze
- Taal van code en commentaar: Engels. Gesprek met de eigenaar: Nederlands.
- Initialiseer git in de projectmap, maak kleine commits, en houd een `NOTES.md` bij met: welke strategieën zijn geprobeerd, wat werkte, wat niet, en open vragen.
- Vitest voor de tests. Geen geheime sleutels in de code.
- Stel de eigenaar een vraag als een keuze gevolgen heeft voor wat de gebruiker ziet; los technische details zelf op.

## Oplevering voor inbouwen in Smaakmaker
Als de eigenaar zegt dat het goed werkt: lever `src/fetchPostText.ts` en `src/parseRecipe.ts` als losse modules zonder Node-only afhankelijkheden waar dat kan (de ophaalmodule moet ook in een Deno-Edge Function draaien, de parser in de browser), met hun tests, en een korte `INTEGRATIE.md` met: de uitvoertypes, de foutsoorten, de hostlijst, en wat er in Smaakmaker moet veranderen (`src\lib\importText.ts`, `supabase\functions\_shared\facebookLink.ts`). Smaakmaker zelf wijzig je niet; dat doet de sessie die de eigenaar daarvoor start.
