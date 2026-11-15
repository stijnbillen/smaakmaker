# T-037 — Tests

Beslissing VRAGEN.md (optie 2) gevolgd: "Variant" en "k van n" blijven op de tegel; kookgerief en datum weg.

## Nieuw
- `tests/unit/tileFields.test.ts` — crit. 3 (parse, opslag, abonnees, onbruikbare opslag) en crit. 10 (`tiles.*`-sleutels in nl en fr, `{avg}`).
- `tests/e2e/recipe-tiles.spec.ts` — crit. 1 (overzicht én Favorieten), 2, 3 (nl+fr), 4 (nl+fr), 5, 6, 7 (nl+fr), 8, 9.
- `tests/helpers/tiles.ts` — `seedTileFields`, `tile`, `tiles`, `heart`, `box`, enz.

## Aangepast (bestaande specs op R-036)
`recipe-equipment.spec.ts`, `bilingual-data.spec.ts` (kookgerief niet meer op tegel), `reviews.spec.ts` ("★ 4,3" met Sterren aan), `recipe-search.spec.ts` (rating standaard niet op tegel), `incomplete-recipes.spec.ts` (alleen totale tijd, via keuze), `favorites.spec.ts` (hartje via `seedTileFields(['favorite'])`).

## Testnaad voor de ontwikkelaar
- `src/lib/tileFields.ts`: `parseTileFields`, `getTileFields`, `setTileFields`, `subscribe`, `useTileFields`; sleutel `smaakmaker.tileFields`.
- Nieuwe testid's op de tegel: `recipe-total`, `recipe-author`; `recipe-rating` blijft. Tegel: `li.recipe-card` in `ul.recipe-list`; foto-kader `.recipe-photo`; titel `.recipe-title`; hartje blijft `button.favorite-button`, niet binnen de link.
- Profiel: `fieldset` met `legend` (`tiles.legend`) en vier `checkbox`es met label (`tiles.rating|total|author|favorite`); de labelrij ≥ 44 px (test neemt `closest('label')`).
- Tegel mag geen `.author-line` of `.recipe-times` bevatten.

## Niet gedekt / kanttekeningen
- Playwright mocht in deze sessie niet draaien (`--list` en run vroegen goedkeuring); de specs zijn alleen met `npx tsc --noEmit` gecontroleerd. Enige compilatiefout: ontbrekend `src/lib/tileFields` (testnaad). Eerste run door de bouwloop kan selectorfouten tonen.
- Crit. 9: de foto's zijn nepbytes (bestaand helper `uploadTestPhoto`); `loading="lazy"`, vast kader en aantal bestandsaanvragen zijn getest, niet de beeldinhoud.
- Crit. 10: `en.json` bestaat nog niet; geen test.
- Crit. 8 "bestaande specs blijven groen": niet apart getest; alleen selectors aangepast waar kaartinhoud verdween.
- `variants.spec.ts` gebruikt `getByRole('listitem')` en blijft ongewijzigd (tegel is nog een `li`).
