# Smaakmaker — voortgang

Eén taak per goedgekeurde requirement uit `REQUIREMENTS.md`, in bouwvolgorde. Een taak is klaar als de acceptatiecriteria van de requirement automatisch gecontroleerd zijn, build en tests slagen, en het savepoint (git-commit) gemaakt is.

## Legenda
- `[ ]` open
- `[~]` bezig
- `[x]` klaar (build en tests geslaagd, gecommit)
- `[!]` geblokkeerd (reden staat bij de taak)

Nieuw project: er zijn geen requirements met status "Bestaand", dus er is geen fase voor bestaand gedrag (`BestaandTotTaak = 0`).

---

## Fase 1 — Basis

- [x] **T-001** — R-001: Web-app, gedeelde databank en mobiel gebruik
- [x] **T-002** — R-016: Navigatie en visuele stijl (afhankelijk van T-001)
- [x] **T-003** — R-002: Aanmelden met uitnodigingscode (afhankelijk van T-001, T-002)
- [x] **T-004** — R-017: Beheerder (afhankelijk van T-003)

## Fase 2 — Recepten

- [x] **T-005** — R-003: Recept toevoegen en bewerken (afhankelijk van T-003). Ook: knop Verwijderen met bevestiging, ook voor de beheerder (R-017 crit. 3); gebruik `canDelete` en `is_admin()`; 0 rijen = mislukt.
- [x] **T-006** — R-007: Preptijd en totale doorlooptijd (afhankelijk van T-005)
- [x] **T-007** — R-013: Porties en omrekenen (afhankelijk van T-005)
- [x] **T-008** — R-015: Bron en opmerking (afhankelijk van T-005)
- [x] **T-009** — R-008: Kookgerief (afhankelijk van T-005)
- [x] **T-010** — R-010: Tags voor soort gerecht (afhankelijk van T-005)
- [x] **T-011** — R-011: Tags voor seizoen, dieet en stijl (afhankelijk van T-010)

## Fase 3 — Foto's en varianten

- [x] **T-012** — R-005: Foto's (afhankelijk van T-005)
- [x] **T-013** — R-004: Beperking van de grootte (afhankelijk van T-012, T-008)
- [x] **T-014** — R-006: Varianten (afhankelijk van T-013, T-006, T-007, T-009, T-011)

## Fase 4 — Zoeken, reviews en favorieten

- [x] **T-015** — R-009: Zoeken op ingrediënten (afhankelijk van T-005)
- [x] **T-016** — R-012: Reviews (afhankelijk van T-005)
- [x] **T-017** — R-014: Favorieten (afhankelijk van T-005, T-015)

## Fase 5 — Ingrediënten, eenheden en tweetaligheid

- [x] **T-018** — R-023: Tweetalige interface (afhankelijk van T-002, T-003)
- [x] **T-019** — R-018: Ingrediënten- en eenhedendatabank (afhankelijk van T-004, T-005)
- [x] **T-020** — R-019: Woordnabijheid en suggesties (afhankelijk van T-019)
- [x] **T-021** — R-020: Ingrediënten en eenheden kiezen in het formulier (afhankelijk van T-005, T-014, T-018, T-019, T-020)
- [x] **T-022** — R-026: Frans in plaats van Engels (afhankelijk van T-018, T-019, T-020, T-021)
- [x] **T-023** — R-024: Tweetalige gegevens (afhankelijk van T-009, T-010, T-011, T-018, T-019, T-021, T-022)
- [x] **T-024** — R-021: Zoeken met synoniemen (afhankelijk van T-015, T-019, T-020, T-021, T-022)
- [x] **T-025** — R-022: Beheer van de databank (afhankelijk van T-004, T-019, T-021, T-022)
- [x] **T-026** — R-025: App-icoon, koksmuts (afhankelijk van T-002)

## Fase 6 — Uitnodigen per e-mail en overzicht

- [x] **T-027** — R-027: Gebruikers uitnodigen met e-mailadres (afhankelijk van T-003, T-004, T-018). Vervangt de uitnodigingscodes in de databank en op het scherm Uitnodigingen; de mail gaat vanuit de browser van de beheerder, zonder geheime sleutel.
- [x] **T-028** — R-002: Aanmelden met e-mailadres, zonder uitnodigingscode (afhankelijk van T-027). Haalt veld, knop en code-logica uit het aanmeldscherm en uit `auth.ts`; een onbekend adres krijgt geen mail.
- [x] **T-029** — R-028: Overzicht met verborgen filters en uitgebreid sorteren (afhankelijk van T-015, T-017, T-018)

## Fase 7 — Tijdfilter, temperatuur, weekmenu en boodschappenlijst

- [x] **T-030** — R-029: Tijdfilter met schuifregelaar en invulveld (afhankelijk van T-029)
- [x] **T-031** — R-031: Temperatuur in °C of °F (afhankelijk van T-008, T-018)
- [x] **T-032** — R-033: Eenheden omzetten, soort en factor (afhankelijk van T-021, T-025)
- [x] **T-033** — R-030: Weekmenu (afhankelijk van T-005, T-007, T-018)
- [x] **T-034** — R-032: Boodschappenlijst (afhankelijk van T-032, T-033)

## Fase 8 — Onvolledige recepten, tabbladen, raster, Engels en importeren

- [x] **T-035** — R-039: Onvolledige recepten (afhankelijk van T-005, T-006, T-030)
- [!] **T-036** — R-034: Tabbladen op het recept (afhankelijk van T-016, T-031, T-035) — reden: build of tests falen na 3 pogingen
- [!] **T-037** — R-036: Overzicht als raster (afhankelijk van T-017, T-029, T-035) — reden: VRAAG: Blijven het label "Variant", "4 van 5" bij zoeken en het kookgerief op de tegel staan, of toont die alleen foto, titel en de vier gekozen extra's?
- [ ] **T-038** — R-035: Engels als derde taal, interface (afhankelijk van T-018, T-023, T-036, T-037)
- [ ] **T-039** — R-040: Engels als derde taal, namen in de databank (afhankelijk van T-024, T-025, T-038)
- [ ] **T-040** — R-037: Recept inladen uit tekst (afhankelijk van T-021, T-035, T-039). De fixtures `tests/fixtures/import-minestrone.txt` en `import-onion-sauce.txt` staan er al; de tester wijzigt ze niet.
- [ ] **T-041** — R-038: Recept inladen via een Facebook-link (afhankelijk van T-040). Eerste Edge Function van het project; test lokaal met `supabase functions serve` en een nagebootste pagina, nooit met echt Facebook.

---

## Buiten deze lijst
- Geparkeerd: tags beheren door een beheerder, account verwijderen, vertalingen van door gebruikers toegevoegde tags en kookgerief.
- Toekomst: donkere modus, offline lezen, recept delen zonder account, meer dan drie talen, weekmenu delen, dichtheid per ingrediënt, recepten uitlezen met AI, importeren van andere bronnen.

## Notities
- Architectuurkeuzes die tijdens een taak vallen, komen achteraf in `docs/beslissingen.md`.
- Kernbeslissingen in `CLAUDE.md` wijzigt alleen de eigenaar.
- T-008 (bron/opmerking) telt mee in de groottelimiet van T-013; T-013 komt daarom ná T-008.
- Noem in een taakregel nooit een ander T-nummer binnen de haakjes na "afhankelijk van" voor iets anders dan een afhankelijkheid.
- Tot T-038 bestaat `en.json` niet: taken T-035 t/m T-037 zetten hun teksten in `nl.json` en `fr.json`; T-038 maakt `en.json` en vertaalt alles wat er dan staat. Vanaf T-038 komen nieuwe teksten in alle drie de bestanden.
- T-039 verandert de databank (kolom `name_en`), dus de migratie en de startlijsten moeten samen kloppen; de Engelse namen van de startlijsten vult de ontwikkelaar in.
