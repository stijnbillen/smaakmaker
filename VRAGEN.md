# Open vragen van de bouwloop

De loop zet hier vragen neer als een taak niet verder kan zonder jouw keuze. Beantwoord ze door bij `Antwoord:` de gekozen optie in te vullen en `Status:` op `beantwoord` te zetten, of via de sessie.

Een vraag heeft deze vorm:

```
## T-xxx — korte titel
Status: open
Vraag: ...
Opties:
1. ...
2. ...
Aanbeveling: ...
Antwoord:
```

Zodra `Status:` op `beantwoord` staat en `Antwoord:` ingevuld is, pakt de loop de taak weer op.

---

## T-003 — Inloglink werkt niet in de geïnstalleerde app op iPhone
Status: beantwoord
Vraag: R-002 zegt "inloglink per e-mail, geen wachtwoord". Op een iPhone heeft een app die via "Zet op beginscherm" geïnstalleerd is, eigen opslag, los van Safari. Een link in de mail opent altijd in Safari. Wie de geïnstalleerde app gebruikt, wordt dan in Safari aangemeld en blijft in de app afgemeld. Op Android speelt dit niet, omdat Chrome en de geïnstalleerde app hun opslag delen. iOS Safari is een doelplatform (zie niet-functionele eisen). Hoe moet aanmelden werken?
Opties:
1. Alleen de inloglink, zoals de requirement nu zegt. Op een iPhone werkt aanmelden dan alleen in Safari, niet in de geïnstalleerde app. We zetten in de app een uitleg op het aanmeldscherm.
2. Dezelfde mail bevat de inloglink én een code van 6 cijfers. Het aanmeldscherm krijgt een veld "Code uit de e-mail". De link werkt zoals nu, en wie in de geïnstalleerde app zit, typt de code over. Supabase ondersteunt dit standaard, zonder wachtwoord en zonder extra dienst.
3. Alleen een code van 6 cijfers per mail, zonder link. Dat werkt overal hetzelfde, maar wijkt af van de kernbeslissing "aanmelden met inloglink" in `CLAUDE.md`.
Aanbeveling: optie 2. De kernbeslissing blijft staan (er is nog steeds een inloglink en geen wachtwoord), en de app werkt op elke gsm, ook geïnstalleerd op een iPhone. Het kost één extra veld en een aangepaste mailtekst (Nederlands).
Antwoord: 2. Inloglink én code van 6 cijfers in dezelfde mail; veld "Code uit de e-mail" op het aanmeldscherm (door de eigenaar gekozen, 2026-11-01).

## T-023 — Kookgerief heeft geen startlijst
Status: beantwoord
Vraag: R-024 crit. 2 zegt dat "het startlijst-kookgerief van R-008" een Nederlandse en een Engelse naam krijgt. Maar R-008 heeft geen startlijst, en de databank ook niet: elk kookgerief-item is door een gebruiker toegevoegd (de voorbeelden Thermomix, oven, airfryer staan alleen in de beschrijving). Volgens crit. 3 heeft door gebruikers toegevoegd kookgerief één naam, die in beide talen gelijk blijft. Zonder startlijst wordt dus geen enkel kookgerief vertaald. Wat wil je?
Opties:
1. Kookgerief krijgt een startlijst met twee namen, via een nieuwe migratie. Voorstel: oven / oven, kookplaat / hob, microgolfoven / microwave, airfryer / air fryer, Thermomix / Thermomix, staafmixer / hand blender, blender / blender, keukenrobot / food processor, slowcooker / slow cooker, barbecue / barbecue. Deze items staan altijd als keuze in het formulier en in het filter, ook als nog geen recept ze gebruikt (zoals de tags). Bestaand kookgerief met dezelfde naam (bv. "Oven") wordt het startlijst-item.
2. Geen startlijst voor kookgerief. Crit. 2 geldt alleen voor de tags; alle kookgerief heeft één naam, in beide talen. De requirement wordt daarop aangepast.
3. Geen startlijst, maar kookgerief krijgt wel een (lege) kolom voor de Engelse naam. De beheerder vult die later in bij het beheer van de databank; tot dan blijft de naam in beide talen gelijk.
Aanbeveling: optie 1. Ze sluit aan bij wat crit. 2 bedoelt en werkt zoals de tags: een Engelstalige gebruiker ziet meteen "hob" en "microwave", en "microwave" toevoegen geeft de bestaande microgolfoven (crit. 5). De lijst kun je hier aanpassen voor de bouw begint.
Antwoord: 1, maar met Frans als tweede taal in plaats van Engels (door de eigenaar gekozen, 2026-11-06). Startlijst met Nederlandse en Franse namen: oven / four, kookplaat / plaque de cuisson, microgolfoven / micro-ondes, airfryer / friteuse à air chaud, Thermomix / Thermomix, staafmixer / mixeur plongeant, blender / blender, keukenrobot / robot de cuisine, slowcooker / mijoteuse, barbecue / barbecue. De taak T-022 (R-026) zet de hele app van Engels naar Frans; de taak voor dit gerief is nu T-023 (R-024).

## T-037 — Wat blijft er op de tegel naast foto, titel en de vier keuzes?
Status: beantwoord
Vraag: R-036 zegt dat een tegel altijd foto en titel heeft, plus wat de gebruiker kiest (sterren, totale tijd, auteur, hartje), en dat "andere gegevens op de tegel (tags, porties, preptijd)" buiten scope zijn. R-036 werkt uitdrukkelijk R-003, R-014 en R-028 bij, maar niet drie andere requirements die vandaag iets in het overzicht tonen: R-006 ("Het overzicht markeert varianten met het label 'Variant'"), R-019 ("het aantal overeenkomsten ('4 van 5') staat in het overzicht bij elk resultaat", alleen bij zoeken op ingrediënten) en R-008 ("Kookgerief staat zichtbaar ... in het overzicht"). Ook de datum naast de auteur valt weg (R-036 noemt alleen de weergavenaam). Moeten die op de tegel blijven?
Opties:
1. Strikt R-036: de tegel toont alleen foto, titel en de gekozen extra's. Het label "Variant", "4 van 5" en het kookgerief verdwijnen uit het overzicht; R-006, R-019 en R-008 worden daarop aangepast. Wie zoekt, ziet de volgorde (meeste treffers eerst) maar niet meer het aantal.
2. Het label "Variant" en "4 van 5" (dat laatste alleen bij een zoekopdracht) blijven altijd op de tegel, klein onder de titel; kookgerief en de datum verdwijnen van de tegel (blijven op de detailpagina). R-006 en R-019 blijven gelden, R-008 wordt aangepast.
3. Variant-label, "4 van 5" en kookgerief blijven alle drie op de tegel. Dat maakt de tegels hoger en ongelijk van hoogte, en kookgerief kan op een halve schermbreedte meerdere regels innemen.
Aanbeveling: optie 2. "Variant" en "4 van 5" zijn kort en geven informatie die je nergens anders in het overzicht ziet (waarom staat dit recept bovenaan, is dit het origineel); kookgerief is een lijst die op een tegel van ±170 px breed slecht past en lijkt op de "tags" die R-036 buiten scope zet. De datum valt weg, zoals R-036 zegt.
Antwoord: Optie 2 (de eigenaar koos de aanbeveling, 2026-11-15): het label "Variant" en "4 van 5" (alleen bij zoeken op ingrediënten) blijven klein onder de titel; kookgerief en datum verdwijnen van de tegel.

## T-039 — Mag een beheerder de namen van tags en kookgerief aanpassen?
Status: beantwoord
Vraag: R-040 zegt in crit. 2 dat "een beheerder elke naam kan verbeteren (R-022)", ook die van de startlijst-tags en het startlijst-kookgerief, en in crit. 4 dat "een beheerder andere talen aanvult, ook de Engelse", ook bij tags en kookgerief die een gebruiker toevoegde. Maar het beheer van R-022 (pagina "Ingrediënten en eenheden") kent alleen ingrediënten en eenheden. R-022 zet "beheer van tags en kookgerief" uitdrukkelijk buiten scope, en onder "Geparkeerd" staan "tags door een beheerder laten verwijderen of samenvoegen" en "vertalingen van door gebruikers toegevoegde tags en kookgerief (beheerder of automatisch)". Vandaag kan niemand de naam van een tag of kookgerief wijzigen, ook geen beheerder. Moet deze taak dat beheer toevoegen?
Opties:
1. Nee. Ingrediënten en eenheden krijgen de Engelse naam in het beheer (crit. 8). Tags en kookgerief krijgen hun Engelse naam alleen via de startlijst in de migratie; wat een gebruiker toevoegt, blijft één naam voor alle talen (zoals R-024). Crit. 2 en 4 gelden dan voor tags en kookgerief niet; de geparkeerde punten blijven geparkeerd. R-040 wordt daarop aangepast.
2. Gedeeltelijk. De beheerpagina krijgt een derde en vierde tabblad "Tags" en "Kookgerief", waar een beheerder de Nederlandse, Franse en Engelse naam aanpast (met "Bestaat al bij …" zoals bij ingrediënten). Samenvoegen en verwijderen van tags en kookgerief blijven geparkeerd. Een gewijzigde Nederlandse naam herschrijft die naam in alle recepten, want recepten bewaren de Nederlandse naam als tekst.
3. Volledig. Zoals optie 2, plus samenvoegen en verwijderen van tags en kookgerief (de geparkeerde punten worden ontgrendeld). Dat is een eigen requirement waard en maakt deze taak veel groter.
Aanbeveling: optie 1. De startlijsten dekken alle tags en kookgerief die vandaag een vertaling hebben, en de taak is al groot (vier tabellen, meer dan 175 Engelse namen, zoeken, suggesties, beheer en weergave). Wil je wel dat gebruikerstags vertaald kunnen worden, dan is optie 2 beter als een aparte taak na deze, zodat T-039 binnen zijn grootte blijft.
Antwoord: Optie 1 (de eigenaar koos de aanbeveling, 2026-11-15): geen beheer van tags en kookgerief. Alleen ingrediënten en eenheden krijgen de Engelse naam in het beheer; tags en kookgerief krijgen hun Engelse naam alleen uit de startlijst, en wat een gebruiker toevoegt blijft één naam voor alle talen. R-040 crit. 2 en 4 gelden voor tags en kookgerief dus niet.

## T-040 — Wordt "cup" bij het importeren de eenheid "kop"?
Status: beantwoord
Vraag: R-037 zegt dat een eenheid uit de databank ook in haar Engelse naam herkend wordt, maar noemt "cup" als voorbeeld van een onbekende eenheid die vrije tekst blijft. In voorbeeld 2 (`import-onion-sauce.txt`) worden "1 cup white wine" en "2 cup chicken stock" dus 1 "cup" en 2 "cup" als vrije tekst. Sinds T-039 (R-040) heeft de bestaande eenheid "kop" (Frans "tasse") in de databank de Engelse naam "cup". Volgens de algemene regel van R-037 wordt "cup" dan de databankeenheid kop, en dat spreekt het voorbeeld tegen. Het verschil is zichtbaar: met de koppeling ziet een Nederlandstalige lezer "1 kop white wine" en een Franstalige "1 tasse white wine", en de eenheid telt mee in de boodschappenlijst en het omzetten (R-032, R-033) als kop. Zonder koppeling staat er in elke taal "1 cup white wine", als losse tekst. Een Amerikaanse cup (± 240 ml) is ook niet precies hetzelfde als een kop. Wat moet de import doen?
Opties:
1. "cup" wordt de databankeenheid kop, zoals elke andere Engelse eenheidsnaam. Voorbeeld 2 in R-037 wordt aangepast naar 1 kop en 2 kop. Eén regel voor alle eenheden, zonder uitzondering.
2. "cup" (en "cups") blijft bij het importeren vrije tekst, zoals R-037 nu zegt. De import slaat daarvoor de Engelse naam "cup" van kop over (een vaste uitzonderingslijst in de import). In het formulier en bij zoeken blijft "cup" wel kop vinden.
3. De eenheid kop verliest de Engelse naam "cup" (een nieuwe migratie zet `name_en` op leeg of op iets anders). Dan blijft "cup" overal een onbekende eenheid, ook in het formulier, en volgt de import de algemene regel. Een Engelstalige lezer ziet bij kop dan de Nederlandse naam "kop".
Aanbeveling: optie 1. Eén eenvoudige regel ("een naam uit de databank wordt de databankeenheid") is voorspelbaar en volgt wat T-039 al vastlegde ("kop" heeft de Engelse naam "cup"). Het verschil tussen een Amerikaanse cup en een kop is klein voor keukengebruik, en de gebruiker controleert de ingrediënten toch na het importeren ("Recept bewaard. Controleer de ingrediënten."). Alleen voorbeeld 2 in R-037 verandert.
Antwoord: Optie 1. "cup" wordt de databankeenheid kop; voorbeeld 2 in R-037 aangepast.
