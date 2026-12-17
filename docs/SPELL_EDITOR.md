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

## B: a hatás-modell (kész)

**Elv.** A varázslat két rétegből áll:

- **Leíró réteg**, a szabályrendszertől független: név, szint, iskola, idő, hatótáv, összetevők, időtartam, leírás, osztálylista, kép.
- **Mechanika**: a mai mezők (támadás, mentő, sebzés, gyógyítás, állapotok, terület, tartós zóna) és az `effects` blokk, amely azt tartalmazza, amit a motor eddig a leírás **szövegéből** olvasott ki. Az `effects` kulcsa a **szabályrendszer motorjának azonosítója** (`5e`); a többi rendszer blokkját a mentés változatlanul megőrzi, a saját modulja olvassa. Ha egy szabályrendszer nem ismeri a blokkot, a varázslat csak leírás: a DM kézzel dönt.

**Az `effects['5e']` blokk** (`SpellEffects5e`, `shared/src/spell.ts`): minden része egy korábbi szövegminta helyén áll.

| rész | mit ír le | korábban |
|---|---|---|
| `mark` | jelölés: plusz kocka a jelölt lény találataira (Hunter's Mark, Hex) | `spellMark` |
| `rider` + `riderSteps` | buff: plusz kocka / bónusz a találatokra, ki viseli, mire vonatkozik; a magasabb hely lépcsői (Divine Favor, Magic Weapon, Shillelagh, Enlarge/Reduce, Spirit Shroud…) | `spellRider` |
| `dieSteps` | a trükk fegyverkockája karakterszint szerint (Shillelagh) | `dieAtLevel` |
| `darts` | automatikus találatú lövedékek: alap és szintenként több (Magic Missile) | `spellDarts` |
| `targets` | hány lényre mondható, szintenként több (Bless, Heroism) | `spellTargetCount` |
| `bless`, `heroism` | a két külön szabályú buff | `isBlessSpell`, `spellHeroism` |
| `smite` | sújtás: előre elmondandó-e, távolsági találat is, hátralökés | `isSmiteSpell`, `smiteWaits`, `smiteAllowsRanged`, `smitePush` |
| `note` | csak szöveg: a játék kiírja, de nem automatizálja | – |

**Elsőbbség.** Ha a varázslatnak van `5e` blokkja, a motor **azt** olvassa, és a leírás szövegét már nem. Nincs blokk: minden úgy megy, mint eddig (szövegminta). Ezért a meglévő varázslatok semmit sem veszítenek, és a blokk csak szerkesztéskor jön létre.

**Rögzítés.** A szerkesztő „Rögzítem a hatásokat” gombja (`adoptEffects`) leírja a blokkba pontosan azt, amit a motor a szövegből olvasna, és a hamis mentőt is elhagyja, amit az import egy buff mellé talált ki. Az átvétel nem változtat a játékon: egy teszt az **összes importált varázslaton** (és mintákon) ellenőrzi, hogy a szövegből olvasott és a rögzített blokkból olvasott érték minden helyszinten azonos (`shared/test/spelleffects.test.ts`). A „Vissza a leírás olvasására” (`releaseEffects`) leveszi a blokkot.

**A szerkesztő.** A varázslat-űrlap alján a szabályrendszer saját „Hatások” része áll (a rules modul `spellEffects` szókincséből és a UI-regisztrált `SpellEffects` űrlapból épül, lásd lent): egy **élő előnézet** („A játék ezt fogja csinálni”), amelyet ugyanazok a függvények számolnak (`describeEffects`), amelyek a kasztolást futtatják, tehát maga a szabály, nem másolata; rögzítés előtt azt mutatja, amit a motor a szövegből olvas; rögzítés után a hatás-sorokat (jelölés, buff lépcsőkkel, dartok, célpontok, Bless, Heroism, sújtás, megjegyzés) lehet szerkeszteni.

**Ami még a szövegből vagy névből olvas** (nem része a blokknak, külön lépésben jöhet): az idézések és szellemek (`summon.ts`, név szerint), a hatás rövid leírása a tokenen (`effectNote`), a tartós zóna sebzésnövekedése („all the damage increases”) és az időtartam körökre váltása (`durationRounds`, a `duration` mezőből).

## Modulok és szabálykönyvek

- A **szabályrendszer-modul** (`kind: rules`) a `module.json`-ban megnevezi a hatás-szókincsét (`spellEffects: ["mark", "rider", …]`), a kliens szabály-felülete (`RulesUi.SpellEffects`) pedig megadja az űrlapját és az előnézetét. A varázslat-szerkesztő minden olyan szabályrendszerhez, amelynek van szókincse és űrlapja, megjeleníti a saját „Hatások” részét, tehát egy új rendszer a saját hatásait a saját moduljában hozza, a keret nem módosul.
- A **törvénykönyvek közti eltérés** két szinten kezelhető: ugyanazon rendszeren belül (a 2014-es és a 2024-es könyv) a varázslat **külön bejegyzés** külön azonosítóval és forrással (ma is így van: más a Paladin lista és más a leírás), tehát mindegyiknek saját `effects`-e lehet; egy lexikon-csomag is hozhatja (a csomag-tisztítás is ezt a sanitizert használja). Rendszerek közt az `effects` kulcsa a motor azonosítója.
- A `note` hatás a kapocs mindkét irányban: amit a modul még nem tud automatizálni, az leírva marad, és később típussá léphet elő.

## C: ikonok és képcsomagok (kész)

A varázslat képe három forrásból jön, ebben az elsőbbségben: **feltöltött kép** (`image`) › **választott ikon** (`icon: { pack, name }`) › az akciósáv automatikus ikonja (név / hatás / iskola szerint).

- A varázslat-űrlap tetején az **ikon-választó** áll (`client/src/IconPicker.tsx`): forrásként a **Wowhead ikonok** (név szerint beírva, a böngésző tölti be a Wowhead szerveréről, a program nem tárolja) vagy egy **telepített ikoncsomag** (kereshető rács, a csomag licencével és szerzőjével). Az ikon az akciósávon és a varázslat leírásában is megjelenik.
- **Ikoncsomag**: zip, `pack.json` (`kind: icons`, kötelező `license`) és `images/`; a 📦 Csomagok fül 🖼 Ikonok al-fülén telepíthető. Részletek és korlátok: [PACKS.md](PACKS.md#ikoncsomagok-kind-icons). Nem a modul-keretbe kerül (csak képek), hanem külön tárba (`server/src/iconpacks.ts`), a téma-képekhez hasonlóan.
- Blizzard-grafika sehol nem kerül a tárba, a csomagba vagy a Docker-képbe: a Wowhead ikonok hotlinkek, a csomagok a felhasználó saját gépén/szerverén élnek. Más forrás (pl. game-icons.net, CC BY 3.0) ugyanígy csomagként tölthető be; a licenc-megjelölés a csomag része.
- Egy törölt csomag ikonjára hivatkozó varázslat nem romlik el: az ikon nem tölt be, és az akciósáv az automatikus ikont mutatja.

## Ellenőrzések

Az A: szerver- és böngészőteszt kész. B-hez: a `deriveEffects` összes mai varázslaton ugyanazt adja, mint a mai kód (egy golden-teszt a teljes katalóguson); a szerkesztő előnézete és a kasztolás ugyanazt számolja. C-hez: a csomag-telepítés próbái az ikoncsomagokra is.
