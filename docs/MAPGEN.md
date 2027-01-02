# Térképgenerátor (biomok)

A világszerkesztő **Térképek** fülén egy harci térkép **Térkép** fülének **Generátor** gombja egy kész, játszható pályát készít: **kép + hexa-terep + belépési pont** egyben. A beállítások: biom, **stílus**, oszlop/sor, láb / mező, seed, három csúszka (fa/szikla, aljnövényzet/sás, víz), a **fák mérete** (50–160%) és a **Díszek** kapcsoló sűrűség-csúszkával (25–200%). A seed egy szöveg vagy szám: ugyanaz a seed ugyanazt a térképet adja; a 🎲 gomb újat sorsol. Az **Alkalmaz** a térkép képét és terepét lecseréli (rákérdez; a régi képhez tartozó vékony falak és zárak is eltűnnek, a lények, a ládák és a DM saját bútorai maradnak), utána a megszokott terepszerkesztővel kézzel javítható.

**A kalandon belül** a **Pálya és háttér** doboz része a **Háttér generálása** (`BattleMapGenerator`; közös `MapGenPanel`, `size` mellett: a méret a rácsé, amit a „Pálya mérete” mezők állítanak, a panelnek nincs külön oszlop/sor mezője). A folyamat: a DM a **Terep festésével** típusokat fest a rácsra, majd a **🖼 Háttér a festett terepből** gombbal háttérképet rajzol belőle (`BattleButtons.fromTerrain`: a kép `POST /api/rooms/:code/maps`-szel a kaland saját térképe lesz, majd `setBattleBackground`; a terep és a rács nem változik). A **🎲 Új terep + háttér** új terepet is generál (`setBattleBackground` méret/láb, `setTerrainRows`, `setEntrance`), ezt rákérdezéssel, mert a festett terepet lecseréli. A kép a kaland egyetlen „Generált háttér" térképének a cseréje (név szerint keresi, `?mapId=`; újratöltés után is ugyanaz). Az azonnali (élő) mód megszűnt: egy csúszka mozdítása nem írhatja felül a festett terepet. Az atlaszhoz nem nyúl.

A beállítások a térképhez **mentődnek** (`AtlasMap.gen`: `MapGenSettings`, `shared/src/mapgen/settings.ts`; a szerver tisztítja, az adatcsomag viszi), így a panel a térkép újranyitásakor ugyanazzal a recepttel áll fel. Két további művelet: **➕ Új térkép belőle** (új harci térkép ugyanazon szülő alatt a panel beállításaival, az eredeti változatlan marad) és **🖌 Kép újrarajzolása a mostani terepből** (a térkép mostani, kézzel javított terepét rajzolja újra a kiválasztott biom / stílus / seed szerint, a terep nem változik; így bármelyik meglévő térképnek egységes kinézetet lehet adni).

## Miért egységes a kinézet

Minden biomot **ugyanaz a renderer** fest (`shared/src/mapgen/render.ts`): fény északnyugatról, ugyanaz az árnyalás, kontúr, árnyék és sprite-méret, a határok zajjal torzítva (szerves, nem hatszögletű). A biom csak palettát és sprite-fajtát ad. A terep és a kép ugyanabból a magból készül, ezért a kép mindig egyezik a járható réteggel.

## Barlang és bánya

Két biom nem szabadtér, hanem **tömör sziklából kifaragott** pálya (`gen.layout`):

- **Barlang** (`layout: 'cave'`): zajból és sejtautomatából: kanyargó járatok és termek, a különálló termeket kanyargó alagút köti a főhöz, a széle mindig tömör szikla. Cseppkő, kristály (világít), barlangi gomba, törmelék, föld alatti tavak.
- **Bánya / kazamata** (`layout: 'rooms'`): téglalap alakú szobák (néha levágott sarokkal) és L-alakú folyosók (néha kétmezős szélesség), pár extra körjárat; ahol egy folyosó szobába nyílik, **ajtó** (`+`) kerülhet. A tavak csak a szobákban lehetnek és sosem veszik el a szobákat összekötő gerincet, így a bánya egy darab marad. Fatámaszok, ládák, hordók, érctömbök. A határok torzítása kicsi (`style.warp`), ezért szögletes, ember alkotta hatású.
- **Tömör szikla** (`wall.kind: 'solid'`): a sziklafalat nem sprite-ok, hanem a talajréteg festi (repedések, rétegek), a falszéleken peremfény (a fény felé néző perem világos, a másik sötét), és a fal **vetett árnyékot** ad a mellette lévő padlóra. Mindkét stílusban működik. A „fák mérete" csúszka itt nem jelenik meg.
- A csúszkák: **Kőzet** (a szikla aránya, a barlangban a padló is ebből számolódik), **Törmelék**, **Tó / Víz**. A belépő a legalsó nyílt mezőn áll.

## Havas táj és tengerpart

- **Havas táj** (`snow`): havas fenyők (`pine`) a szélek felé, **mély hó** (`drift`) a nehéz terep, jeges patak és tavak úszó jégtáblákkal (`floe`). A jeges víz a terepben ugyanolyan víz, mint a többi: rálépni nem lehet. Díszek: száraz fű, kidőlt fa, tuskó, jégkristály, csont.
- **Tengerpart** (`coast`, `gen.sea`): a víz a pálya **egyik oldalán** végigfutó tenger. Az oldalt a seed választja: észak, kelet vagy nyugat, dél soha, mert ott érkezik a csapat. A víz csúszkája a tenger szélessége. A part mentén szabad homok, mögötte szakadozott **füves dűnék** (`marram`, nehéz terep), beljebb a homok zöld rétbe vált (`style.inland`, csak a képen). Díszek: kagyló, tengeri csillag, uszadékfa, partra húzott csónak a homokon, virág a füvön; a parton hullámvonalak (`water.surf`).
- **Folyó vagy tavak a tengerparton:** a víz kb. kétharmada marad tenger, a többi a kért forma; a folyó a tengerbe ömlik.
- **Lerakott tengerpart-folt:** a tenger a pálya legközelebbi széle felé néz, és ha a folt a pálya széléig ér, ott a széléig kifut. A pálya közepén saját öblöt kap.

## Folyó vagy tavak (`water.ts`)

A **Víz elrendezése** választó (`waterForm`) mondja meg, hogyan feküdjenek a vizes mezők; a mennyiségüket továbbra is a víz csúszkája adja, és minden biomban működik.

- **A biom szerint** (nincs `waterForm`): a biom saját keveréke (erdő, mező: patak és tavacskák; mocsár: sok kis víz). A régi receptek ezért változatlanul ugyanazt a térképet adják.
- **🏞 Folyó** (`river`): kanyargó meder a pálya rövidebb irányában, két gázlóval. Több víztől szélesebb, majd kettő vagy három folyó lesz belőle.
- **💧 Tavak** (`lake`): néhány (1–6) kerek, különböző méretű tó, egymástól távol.

A barlangban a víz saját medret váj, körben járható parttal, így nem vágja ketté a barlangot. A bányában a folyót a szobákat összekötő járatok gázlóként keresztezik, a tavak a szobákban maradnak (ott sok víznél a szobák betelnek, ezért kevesebb lehet a kértnél). A folyó vagy tó által leválasztott nagyobb területet ösvény vagy gázló köti vissza a főhöz. A lerakott tájfoltok (`areas`) a saját biomjuk szerinti vizet kapják.

## Területek és épületek (`areas.ts`, `buildings.ts`, `props.ts`)

Egy térképre a biomon felül **területek** rakhatók (`MapGenSettings.areas`, legfeljebb 120): egy másik táj foltja (bármelyik biom), egy tisztás, egy **út**, folyó, fal vagy szántóföld, egy berendezett épület (**ház, fogadó, bolt, kovácsműhely, piac, templom, vár**) vagy egy egész **település**. A recept csak téglalapokat tárol (`{ kind, col, row, w, h, flip?, door?, shape?, variant?, plan?, roads?, winding?, river?, wall?, fields?, bend? }`), minden más ebből következik:

- `areaLayout`: mezőnként a kinézet, az épület-mezők, a bútorok és a hozott terep. A részletek (szobák, a folt széle) a terület **fajtájából és helyéből** jönnek, nem a térkép seedjéből, ezért egy más seeddel újrarajzolt kép is illik a rácson lévő terepre.
- `stampAreas`: a területeket egy (generált vagy kézzel festett) terepre teszi. Minden épület körül egy mező szabad marad, és ami elzáródna, azt ösvény, gázló, végső esetben ajtó köti a fő területhez. A DM szándékosan elzárt, távoli zsebéhez nem nyúl.
- `generateMap`: `generateTerrain` + területek + belépési pont (ha lehet, az épületeken kívül). Terület nélkül az eredmény bájtra azonos a `generateTerrain`-ével.
- `renderMap` (`areas` opció): minden képpontnak saját kinézete van; a tájak egymásba mosódnak, az épületek **egyenes rácson** rajzolódnak (a páratlan sorok fél mezős eltolása nélkül), ezért a falaik egyenesek. A képi fal és a hexa-fal legfeljebb negyed mezőnyit tér el.
- **Vékony falak** (`wallPainter`): a képen a fal csak egy sáv a falmezők közepén (a fa kb. 20, a kő kb. 30 százaléka egy mezőnek), a padló és a kinti talaj a tövéig ér. A terepben a fal változatlanul egész mező, oda lépni nem lehet. A DM által vastagabbra festett fal tömör marad. Kép fölött a falmezők sötétítése halvány, hogy a vékony fal látsszon; terepfestés közben erősebb. Egy régi térkép képe újrarajzoláskor kapja meg a vékony falakat.
- **Berendezés (`areaFurniture`, `furnishAreas`):** az épületek bútorai (ágy, asztal, pult, polc, tűzhely, pad, stand, hordó …) nem a képre kerülnek, hanem **mozgatható tárgyként** a pályára: a DM a Berendezés fülön húzhatja, forgathatja, törölheti őket. Nehéz tereppé teszik a mezőjüket (a gyertya nem), alattuk sima padló van, így az elhúzott bútor helye szabad. Az egyenes rács miatt a rajzuk negyed mezővel a mező közepe mellett áll (`Furniture.dx`), amíg a DM el nem mozdítja őket. A szőnyeg a padló része, a képen marad. Az előnézet mindent megmutat.
  - **Új terep:** a korábban generált bútorok eltűnnek (`Furniture.of` jelöli, melyik épülettel jöttek), a DM saját tárgyai maradnak.
  - **Területek a festett terepre:** a lerakott épületek friss berendezést kapnak, a többi bútor marad.
  - **Újrarajzolás:** minden úgy marad, ahogy a DM elrendezte, a törölt bútor nem jön vissza. Egy régebbi térképen, ahol a bútor még a kép része volt (a mezője nehéz terep), ekkor lesz belőle tárgy.
  - Egy pályán legfeljebb 600 tárgy lehet; ha több lenne, a generátor kiírja, hány nem fért el.
- **Fények:** az épületek tűzhelye (40 láb) és gyertyája (10) félhomályban és sötétben tényleg világít, és a tárggyal együtt mozog; a DM el is olthatja.

### Alaprajz és bejárat (`BuildingForm`)

A lerakott épületek listájában két választó: a **bejárat** oldala (dél, észak, kelet, nyugat; a piacnak nincs) és az **alaprajz**.

- **Alakok** (`shapesOf`): ház, fogadó, bolt és kovácsműhely: **L alak** (`l`), ennek tükörképe (`j`), **U alak, udvarral** (`u`); templom: **kereszt** (`cross`). A vár és a piac téglalap marad.
- **Szárnyak** (`winged`): a hátsó tömb az épület szokásos alaprajza, elé kerül egy vagy két szárny, saját ajtóval a házból és az udvarról. Ház: kamra, háló; fogadó: különterem, istálló; bolt: lakás, raktár; műhely: lakás, szenes. Az U alak udvara kövezett (nagyobb méretnél kúttal), a műhelyé döngölt föld. Az L alak kihagyott sarkában (`cells` = `''`) a táj marad.
- **Méret** (`leastSize`): egy szárnyas épületnek több hely kell; ha a lerakott kisebb, a választáskor megnő (`fitArea`), különben a helye nem változik.
- **Kelet, nyugat** (`door`): ugyanaz az alaprajz elfordítva (`sideways`), a bútorokkal együtt. Észak továbbra is a `flip`, a régi receptek miatt.
- **Szintek:** a szárnyas épületnek a hátsó tömbje, a keresztnek a hosszháza kap pincét, emeletet (`mainBlock`).

### Emelet és pince (`floors.ts`)

A lerakott épületek listájában a **⬇ Pince**, **⬆ Emelet** (a fogadónál **2. emelet** is) kapcsoló új szintet ad az épülethez; a templomnak kriptája, a várnak tömlöce és a lakótorony fölött emelete lehet, a piacnak nincs szintje.

- **Külön sávban, a tájon kívül:** a szintek ugyanazon a pályán vannak, de a táj mellett, egy sötét sávban a pálya alján vagy jobb szélén (amerre kevesebbet kell nőnie). A táj minden mezője megmarad, a pálya lesz nagyobb: a panel kiírja, mekkora. A harc, a köd, a fény és a bútor ezért minden szinten magától működik. Egy település házai a **🧩 Szétszedés** után kaphatnak szinteket, ezek is ebbe a sávba kerülnek. A pálya a sávval együtt legfeljebb 150 × 150 mező.
- **A recept:** a sáv is egy terület (`kind: 'annex'`, a felületen nem választható), a szintek helye a `GenArea.floors` (`{ level, col, row }`); mindkettőt a `layOut` számolja ki. A `cols` / `rows` mindenhol az **egész** pálya, a táj méretét a `landOf` adja. A biom generátora, az utak vége, a tenger oldala és a belépési pont csak a tájat nézi. Az alaprajz az épület méretéből és helyéből jön (`planStoreys`). Szintek nélkül a térkép pontosan az, ami eddig volt.
- **Újrarajzolás a kalandban:** a böngésző megjegyzi, mivel készült a pálya (`rpg:genareas:…:drawn`), ezért a sávot nem veszi tájnak: a „Területek a festett terepre” a régi sáv helyére teszi az újat, és ha már nincs szint, a pálya visszakapja az eredeti méretét. Ha a sáv helyén már nem szikla van (más pálya van betöltve), ezt nem veszi figyelembe (`stillThere`).
- **Lépcső:** két tárgy (`stairsup`, `stairsdown`) közös `Furniture.link` jelöléssel. Fal mellé, lehetőleg sarokba kerül, a két végén ugyanoda.
- **Lezárva:** `AreaLayout.sealed` jelöli a sávot és benne a szinteket: `stampAreas` nem tör bele utat, a lépcsőt viszont útnak veszi. A sáv minden terület után kerül a pályára.

Új épület: egy bejegyzés a `BUILDINGS`-ben és egy alaprajz-függvény a `buildings.ts`-ben; új bútor a `props.ts`-ben (előnézet), a `MOVABLE` táblában és a tárgyak között (`furniture.ts`, `FurnitureIcon.tsx`). A felület az `AreaPlacer.tsx`.

## Utak és települések (`town.ts`)

- **Falu** (legalább 30 × 20 mező, kattintásra 38 × 26) és **Városnegyed** (legalább 34 × 31, kattintásra 56 × 44): egy lépésben utcák, piactér és körülötte fogadó, templom, bolt és házak, a tértől a lehető legtávolabb kovácsműhely (a legkisebb méretnél kimaradhat, ha nem jut mellette hely a házaknak). A faluban földutak, a negyedben kövezett utcák, sűrűbb házsor és több bolt van; nagyobb méretnél több párhuzamos utca és keresztutca.
- `planTown(kind, w, h, seed)` csak **részek listáját** adja (tisztás, utcák, piac, épületek), az `areaParts` ebből közönséges területeket csinál, így minden más (terep, kép, fények, falak) külön kód nélkül működik. Az utcák kelet–nyugatiak (alapból kanyarognak, lásd lent), a legtöbb ajtó északra vagy délre néz; a sarokházak egy része a keresztutcára nyílik. A házak, a fogadó, a műhely és a templom egy része szárnyas vagy kereszt alakú, ahol elfér.
- **Régi települések:** a `plan: 2` jelöli az új elrendezést. A korábban mentett receptben ez nincs benne, ezért ugyanazt a falut adja, mint eddig (teszt őrzi a `maptown.test.ts`-ben); a **🎲 Másik elrendezés** már az újból ad.
- A település egyetlen bejegyzés a receptben. A listában: **🎲 Másik elrendezés** (`variant`), **🛣 Kivezető utak** (`roads`: a főutca a pálya keleti és nyugati, a keresztutca a déli széléig megy), **🧩 Szétszedés** (a részeire cseréli, ugyanazzal a képpel; utána minden ház külön levehető és megfordítható).
- **Ami még kérhető hozzá** (kapcsolók a listában, `TownExtras`; a lerakott új település utcái alapból kanyarognak, a többi kikapcsolva indul). Ahol nem fér el, a kapcsoló szürke, és a súgója megmondja a szükséges méretet:
  - **〰 Kanyargós utcák** (`winding`): az utcák és a keresztutcák hajlanak, a házak sora követi őket.
  - **🏞 Folyó** (`river`): északról délre átfolyik a településen, és kifut a pálya két széléig; az utcák hídon mennek át fölötte.
  - **🪵 Cölöpfal / 🏯 Városfal** (`wall`): fal a házak körül, kapu (ajtó) ott, ahol út vezet ki, rés, ahol a folyó átmegy; tornyok a sarkokon, a kapuknál és közben.
  - **🌾 Szántóföldek** (`fields`): szántás, vetemény és búza a házak (vagy a fal) körül, köztük szabad mezsgye. A búza nehéz terep, a többi szabadon járható. Havas tájon csak szántás van.
  - A fal és a földek a település köré kerülnek, a házak a helyükön maradnak, amíg a tájon van hely (`switchExtra`); ha nincs, a település lesz kisebb. Az elrendezést a házak részének (`townMargin` nélkül) a helye dönti el.
  - Ezek nélkül a recept ugyanazt a térképet adja, mint eddig (teszt őrzi).
- **Kanyargó út, folyó** (`ways.ts`): a terület ekkor is téglalap (a befoglaló doboz), a `GenArea.bend` négymezőnként tárolja, milyen messze van az út a doboz szélétől. A terep egész mezőkben követi, a kép sima ívet rajzol.
- **Egyenként is lerakható:** folyó, szántóföld, cölöpfal, városfal. A falon a lerakott utak kaput nyitnak; út nélkül délen kap egyet.
- **Tisztás** (`clearing`): a terepet szabaddá teszi pár fával, a táj kinézete marad. Ami víz a település alá esik, eltűnik.
- **Földút** (`road`, hullámos szélű) és **Kövezett utca** (`street`, egyenes szélű): kézzel is húzható, egy mező szélestől. Épületen nem megy át, legfeljebb odáig vezet. Ahol a két oldalán víz van, a kép **hidat** rajzol (`bridges`).
- Ha út hagyja el a pálya alját, ott a csapat belépési pontja.

## Stílus: rajzfilmes, realisztikus és hiperrealisztikus

A **Stílus** választó három kinézetet ad ugyanazokra a biomokra és ugyanarra a terepre (`style: 'cartoon' | 'realistic' | 'photo'` a `renderMap`-ben, az alap a rajzfilmes). Mindegyiket ugyanaz a fény (északnyugat) és ugyanaz a sprite-méret jellemzi, így egy stílusban a térképek egységesek.

A kalandban a háttérkép a **tájat és a stílust is megjegyzi** (`background.land`, `background.style`, a jelenet pályája is viszi), a generátor panelje ezekkel nyílik: a mocsaras jelenet újrarajzolva is ugyanolyan mocsár marad. Azt is viszi, hogy van-e rajta település (`background.town`, `hasTown`): az ellenfél-ajánlónak az ilyen pálya település, a generátornak továbbra is a tája számít. Ha az új terep fala egy lényre vagy ládára kerülne, az a legközelebbi szabad mezőre lép (`outOfWalls`).

- **Rajzfilmes** (`render.ts`): kontúr a terepek határán, lapos, gömbszerűen árnyalt sprite-ok, tiszta színek.
- **Realisztikus** (`render-real.ts`): nincs kontúr, a terepek zajos, puha átmenettel olvadnak egymásba; többléptékű textúrájú talaj (foltok, csupasz föld, fűszálak); a víz a parton átlátszó, iszapos fenékkel, a közepén sötét, csillanásokkal; a fák több száz lombfoltból állnak, hosszú lágy árnyékkal; a sziklák lapokra bontottak; a színek kissé fakítottak. Lassabb: a 60×45-ös játszható kép néhány másodperc.
- **Hiperrealisztikus** (`render-photo.ts`, `style: 'photo'`): a talaj fotókból készült textúra, és mindennek magassága van. A talaj, a fák, a sziklák, a nád és a falak egy közös magasságtérképre kerülnek, azt egyetlen nap világítja meg északnyugatról: a lejtők világosak vagy sötétek, a magas dolgok valódi árnyékot vetnek. A virágok, rönkök, csontok és a bútorok a realisztikus stílus rajzai. Részletesebb kép (legfeljebb 36 px/hexa), egy 40×30-as pálya néhány másodperc, ezért a böngésző külön szálon rajzolja (`client/src/mapPainter.ts`, `paintWorker.ts`).
  - A fotók a `client/public/textures/map` mappában vannak (16 textúra, színkép és magasságkép, együtt kb. 1,7 MB), mind a [Poly Haven](https://polyhaven.com/license) CC0 textúrái; a forrásokat az ottani `README.md` sorolja fel. Újra a `scripts/fetch-map-textures.mts` készíti el őket.
  - Melyik táj melyik fotóból és milyen színnel készül: a `LANDS` táblázat. Új biomnak is ide érdemes sort írni; e nélkül a biom saját színeit kapja, földdel.
  - Fotók nélkül (`textures` hiányzik, például tesztben vagy szerveren) a `renderMap` a realisztikus stílusban rajzol.

## Izometrikus nézet (`client/src/iso`)

A generált pálya térben is nézhető (lásd [FEATURES.md](FEATURES.md)). Egyetlen three.js jelenet van, a négy nézet ugyanaz a jelenet másik sarokból; csak akkor rajzolódik, ha változott valami. A three.js (kb. 150 KB tömörítve) a nézet első megnyitásakor töltődik be.

- **Mi honnan tudható:** a rácson a fal és a fa ugyanaz a terep, ezért a háttérrel együtt az épületek helye is eltárolódik (`background.built`, a jelenet pályája is viszi): téglalapok a fajtájukkal, `open` = nincs teteje (udvar, piac, városfal, emelet). A `builtOf` (`mapgen/built.ts`) számolja a receptből, atlasz-térképnél a szerver a tárolt receptből. Régebbi pályán, ahol ez nincs meg, a `measureBuilt` a házak bútoraiból találja meg a szobákat és a falakat. A játékos csak azokat az épületeket kapja meg, amelyekből a hősök már láttak valamit; a ház ismeretlen részét fal zárja le.
- **`isoPlan.ts`:** a geometria rajzolás nélkül (falszakaszok, magas és alacsony fal, tetők, a szárny nyeregteteje befut a főépületébe). **`isoHouses.ts`:** a falak, tetők és minden bútorfajta modellje; új bútorfajtához ide kell modell. **`isoWild.ts`:** fák, fenyők, száraz fák, sziklák, tömör szikla, bokrok, a biom `wall.kind` és `difficult.kind` értéke szerint; a színüket a képről kapják. **`isoGround.ts`:** a talaj maga a háttérkép, a ráfestett fákat a közeli talaj takarja le.
- **Játék:** hogy egy kattintás mit jelent, mi érhető el és mit fed a sablon, azt a `client/src/useMapPlay.ts` mondja meg, az eseményekből a mutatnivalót a `useMapFx.ts`, a lények jelei a `tokenMarks.tsx`-ben vannak; mindhárom közös a felülnézettel, új szabály ide kerüljön. A jelenet csak annyit tesz hozzá, hogy melyik mezőn van az egér (`IsoScene.pick`: elöl álló lény, ajtó, talaj). **`isoFigure.ts`:** egy lény képe, gyűrűi és mozgásai. **`isoMarks.ts`:** a megjelölt mezők a talajon. Az életerő, az állapotok és a számok egy svg-ben vannak a jelenet fölött, minden képkocka a helyére teszi őket (`placeOver`).
- A sötétség és a lámpák fénye mezőnként itt még nem látszik (csak az egész pálya sötétebb).
- Nagy erdőben a fák lombja ritkább levélkártyákból áll, hogy a pálya gyenge gépen is mozogjon.

## Fák mérete és díszek

- **Fák mérete:** csak a képet érinti, a terepet nem. A kisebb fák több is jut egy mezőre (50–60%-nál három), így a kis fás erdő sűrű marad; a nagyobbak ráléphetnek a szomszéd mezőre is (a járhatóságot mindig a terep adja, nem a kép).
- **Díszek:** biomspecifikus apróságok és kellékek, csak díszek (a járhatóságot nem érintik). Erdő: virág, páfrány, gomba, kidőlt fa, tuskó, ritkán csont; mocsár: gomba, kidőlt fa, tuskó, páfrány, csontváz; mező: sok virág, ritkán tuskó, rönk, csont; sivatag: kaktusz, csontváz, szarvas koponya, száraz rönk; havas táj és tengerpart: lásd fent. A kapcsoló kikapcsolva egyetlen díszt sem rajzol (a kép ettől tisztább), a sűrűség-csúszka a biom alapgyakoriságát szorozza. A díszek helye a seedből jön: ugyanaz a seed ugyanoda teszi őket.

## Hogyan működik

1. `generateTerrain` (`terrain.ts`): folyó két gázlóval → tavak (vagy a kért folyó / tavak, `water.ts`) → falak → nehéz terep (a falak és a víz mellé gyűlik). A rétegek **arányra** (nem küszöbre) készülnek, így a „fal 30%" tényleg ~30%. Ami nem a legnagyobb járható darab, azt a biom „zsebe" tölti ki (erdő: fa, mocsár: víz): a térkép mindig egy összefüggő darab. A belépő az alsó sorok nyílt mezőjén áll.
2. `renderMap` (`render.ts`): RGBA képpontok, DOM nélkül. A böngésző canvasra teszi (előnézet 7 px/hexa, játszható kép legfeljebb 26 px/hexa, hiperrealisztikusan 36, JPEG ≤ 8 MB), és a szokásos kép-feltöltéssel kerül az atlaszba.

## Új biom

A biom **adat** (`shared/src/mapgen/biomes.ts`, `BiomeDef`), a `BIOMES` listába kerül, a renderer és a generátor nem változik:

- `labels`: a három csúszka neve a szerkesztőben.
- `gen`: elrendezés (`layout`: `open`, `cave`, `rooms`), blobméret, a fal / nehéz terep / víz alaparánya, van-e folyó, tenger-e a víz (`sea`), mire hajlik a térkép széle (`wall` / `water` / `none`), mivé váljanak az elérhetetlen zsebek.
- `style`: a talaj két árnyalata, a fal fajtája (`canopy`, `deadtree`, `rock`, `solid`, `pine`) és színei, a nehéz terep fajtája (`bush`, `reeds`, `rubble`, `dune`, `drift`, `marram`) és színei, víz (sekély, mély, hab, hullámverés), díszek a talajon és a vízen (`flower`, `pebble`, `tuft`, `lily`, `cactus`, `log`, `stump`, `mushroom`, `fern`, `bones`, `skull`, `crystal`, `stalagmite`, `crate`, `barrel`, `beam`, `ore`, `floe`, `shell`, `starfish`, `boat`), mindegyik saját gyakorisággal (`density`), így biomonként más a kínálat.

Jelenleg: **erdő**, **mocsár**, **mező** (virágos rét, sziklakibúvások, patak), **sivatag** (dűnék, vörös sziklák, kaktuszok, oázis), **havas táj**, **tengerpart**, **barlang** és **bánya**. Egy új biom a meglévő sprite-fajtákból (`canopy`, `pine`, `deadtree`, `rock`, `bush`, `reeds`, `rubble`, `dune`, `drift`, `marram`; fal: `solid` (tömör szikla); díszek: `flower`, `pebble`, `tuft`, `lily`, `cactus`, `log`, `stump`, `mushroom`, `fern`, `bones`, `skull`) csak adat; új sprite-fajta (pl. pálma) a `render.ts` `drawWall` / `drawDifficult` / `drawScatter` függvényeibe kerül.

## Korlátok

- A generált kép tiszta, egységes, kissé „festett csempe" stílusú, nem a könyv kézzel festett térképe. Textúrával / sprite-lappal (CC0) a renderer bővíthető.
- Az ajtók a terepben vannak (a játék rajzolja őket), a generált képen csak a nyílás látszik. Titkos ajtót, csapdát a generátor nem készít; épületbelső a lerakott épületekben van.
- A generátor a szerkesztőben fut (böngésző); a szerver csak a kész képet és terepet tárolja.
