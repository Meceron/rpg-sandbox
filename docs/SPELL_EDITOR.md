# Varázslat-szerkesztő és a hatás-modell (terv)

A világszerkesztőben a **✨ Varázslatok** fül a Bestiary mintájára szerkeszti a varázslatokat: lista és keresés, szerkesztés, új varázslat, kép, törlés, „Eredeti visszaállítása”. A terv három lépés; az **A** kész, a **B** és a **C** a terv alapján jön.

## A mai helyzet: háromféle forrásból jön a mechanika

1. **Mezők** (`SpellDef`): `attack`, `save`, `damage`, `heal`, `higherDice`, `cantripDice`, `conditions`, `area`, `persistent`. Ezeket az importer tölti ki, a motor közvetlenül olvassa.
2. **A leírás angol szövege**: a `shared/src/spell.ts` szövegmintákkal olvas ki szabályt (`spellMark`: Hunter's Mark / Hex, `spellRider`: Divine Favor, Magic Weapon, Shillelagh…, `spellDarts`: Magic Missile, `spellTargetCount`, `spellHeroism`).
3. **Név szerint a kódból**: idézések és szellemek (`summon.ts`), néhány sújtás.

Következmény: a leírás átírása ma észrevétlenül a szabályt is megváltoztathatja, és egy új, szerkesztő által írt varázslatnak nincs hogyan szabályt adni a kód módosítása nélkül.

## A: kész

- A varázslat a `items` és a `monsters` mellett a harmadik szerkeszthető katalógus-fajta (`WorldCatalog`, a `/api/world/spells…` útvonalak, ugyanaz a rétegzés: a szerkesztők módosításai az adatbázisban vannak, az importált fájlokon kívül, újraimportálás nem törli, „Eredeti visszaállítása” visszahozza).
- Szerkeszthető: név, szint, iskola, kasztolási idő, hatótáv, összetevők, időtartam, koncentráció, rituálé, osztálylista, leírás, magasabb szintű szöveg, és a mai mechanika-mezők (támadás, mentő, sebzés, gyógyítás, állapotok, terület, tartós zóna).
- Kép feltöltése és törlése (mint a szörnynél); a kép megjelenik a varázslat leírásában és az **akciósávon** is (a feltöltött kép megelőzi a Wowhead-ikont).
- A mezőket a meglévő `sanitizeSpellDef` tisztítja (a csomagok is ezt használják), a szerkesztő ugyanazt a bejegyzést adja, mint amit egy lexikon-csomag hozna.

## B: a hatás-modell (következő)

**Elv.** A varázslat két rétegből áll:

- **Leíró réteg**, a szabályrendszertől független: név, szint, iskola, idő, hatótáv, összetevők, időtartam, leírás, osztálylista, kép. Ezt minden szabálykönyv és modul azonosan érti.
- **Mechanika**: egy `effects` blokk, **szabályrendszerenként** (`effects.dnd5e`, később mások). Ha egy szabályrendszer nem ismeri a blokkot, a varázslat csak leírás: a DM kézzel dönt, a játék semmit sem automatizál.

**Hatás-típusok** (a dnd5e szókincse; mindegyik a mai mezőkre és szövegmintákra épül, tehát nem új szabály, hanem a meglévők kiemelése):

| típus | paraméterek |
|---|---|
| `attack` | közelharci / távolsági varázstámadás |
| `save` | képesség, `half` (sikernél a fele) |
| `damage` | sorok: kocka, típus, fix; skálázás: szintenként plusz kocka, trükknél karakterszint szerinti kockák |
| `heal` | kocka, + képesség-módosító, skálázás |
| `condition` | állapot-azonosítók, hány körig |
| `area` | alak, méret, honnan; `zone`: a pályán marad, hány körig |
| `mark` | jelölés: plusz kocka a jelölt lény találataira (Hunter's Mark, Hex) |
| `rider` | buff: plusz kocka/bónusz a találatokra, ki viseli, mire vonatkozik (Divine Favor, Magic Weapon, Shillelagh) |
| `darts` | automatikus találatú lövedékek száma, skálázása (Magic Missile) |
| `summon` | idézett lény és a választható lények szűrése |
| `targets` | célpontok száma, szintenként több |
| `note` | szöveges hatás, amit a játék kiír, de nem automatizál |

**Elsőbbség.** `effects` (ha van) › a mai mezők › a szövegminta. Az importáláskor és az első szerkesztéskor egy `deriveEffects` kiolvassa a mai mezőket és a szövegmintákat egy `effects.dnd5e` blokkba (jelölve: `derived: true`), így a meglévő varázslatok változatlanul működnek, a szerkesztő pedig már azt mutatja és szerkeszti, amit a játék ténylegesen használ. A blokk megléte után **a leírás átírása nem változtatja a szabályt**.

**A szerkesztő** egy „Hatások” űrlapot ad: hatás-sorok hozzáadása és törlése, a paraméterek mezői, alatta egy **élő előnézet**: „mit fog a játék csinálni” (pl. „közelharci varázstámadás, 2d6 fire + 1d6 szintenként; sikertelen mentőnél Prone 10 körig”), ugyanazokkal a függvényekkel számolva, amelyeket a kasztolás használ. A „leírásból felismert” hatásokat ajánlásként mutatja egy gombbal („Átveszem hatásnak”).

## Modulok és szabálykönyvek

- A **szabályrendszer-modul** (`kind: rules`) a `module.json`-ban megnevezi a hatás-szókincsét (`spellEffects: ["attack", "save", …]`), a kliens szabály-felülete pedig megadja az űrlapját és az előnézetét (a `RulesUi` mellé egy `SpellEffectsForm`). A szerkesztő ebből építi fel az űrlapot, tehát egy új szabályrendszer a saját hatásait a saját moduljában hozza, a keret nem módosul.
- A **törvénykönyvek közti eltérés** két szinten kezelhető: ugyanazon rendszeren belül (a 2014-es és a 2024-es könyv) a varázslat **külön bejegyzés** külön azonosítóval és forrással (ma is így van: más a Paladin lista és más a leírás), tehát mindegyiknek saját `effects`-e lehet. Rendszerek közt az `effects` kulcsa a szabályrendszer azonosítója.
- A `note` hatás a kapocs mindkét irányban: amit a modul még nem tud automatizálni, az leírva marad, és később típussá léphet elő.

## C: ikonok és képcsomagok

A varázslat képe három forrásból jöhet, ebben az elsőbbségben: **feltöltött kép** › **ikon-hivatkozás** (`icon`: `{ pack, name }`) › az akciósáv alapértelmezett ikonja.

- A szerkesztő **ikon-választót** kap: a Wowhead ikonjai név szerint (mint az akciósávon, hotlinkkel, nincs a tárban), és az **ikoncsomagok**.
- **Ikoncsomag** = a meglévő tartalom-csomag formátum (zip, `pack.json` + `images/`), `kind: icons`-szal; a világszerkesztő Csomagok fülén telepíthető, mint a lexikon- és a téma-csomag. A csomag a saját licencét és eredetét a `pack.json`-ban nevezi meg; a Blizzard-grafika csak a felhasználó saját gépén/szerverén marad (a tárba és a Docker-képbe nem kerül).
- Más ikonforrások (pl. game-icons.net, CC BY 3.0) ugyanígy csomagként tölthetők be; a licenc-megjelölés a csomag része.

## Ellenőrzések

Az A: szerver- és böngészőteszt kész. B-hez: a `deriveEffects` összes mai varázslaton ugyanazt adja, mint a mai kód (egy golden-teszt a teljes katalóguson); a szerkesztő előnézete és a kasztolás ugyanazt számolja. C-hez: a csomag-telepítés próbái az ikoncsomagokra is.
