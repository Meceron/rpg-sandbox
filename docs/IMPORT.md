# Szabályadatok importálása

[← README](../README.md)

Az importerek a `DATA_DIR/catalog/*.json` fájlokba írnak (a letöltések a `data/import-cache` mappába); ha még nincs import, egy beépített mini katalógus a tartalék. A letöltött szövegek harmadik fél művei: **csak saját gépre valók**, a Git nem követi őket.

| Mit hoz | Parancs (Dockerben: `docker compose exec server …`) |
| --- | --- |
| WoW fajok, osztályok, szörnyek, varázslatok (5e.tools) | `npm run import:5etools -w server` |
| A PHB-k fajai és osztályai (2014 és 2024) | `npm run import:5etools -w server -- --source PHB,XPHB --items NONE --spells NONE` |
| Varázslatok, tárgyak, hátterek, feat-ek (két wiki) | `npm run import:wikidot -w server` |
| Warcraft 5E bestiary | `npm run import:wc5e -w server` |
| Bestiary-könyvek (5e.tools, dd2024.fr, dndroll wiki) | `npm run import:bestiary -w server` |
| Minden lexikon, ami importálható | `npm run import:module -w server` |

Újraletöltés mindegyiknél: `-- --refresh`.

## 5e.tools

Nyilvános GitHub-tükörből: 17 WoW faj, 13 WoW osztály (tulajdonságokkal) és 86 WoW szörny; más forrás: `-- --source WoW,XPHB`. Fajokat és osztályokat csak ez ad (a wiki nem): a 2014-es PHB-ból 9 faj és 12 osztály, a 2024-esből 10 faj és 12 osztály. Az alosztályokat is hozza (a WoW osztályok 30 specializációja nagyrészt a 2024-es PHB alosztályainak átvétele); egy meglévő importhoz: `-- --classes-only`. Az osztályok **varázslat-tábláit** is hozza (`spellPrep`): hány trükk és hány előkészített vagy ismert varázslat jár szintenként, és hogyan készít elő az osztály (a teljes listából hosszú pihenőnként, a tanultakból, vagy varázskönyvből, mint a Wizard); a 2014-es „szint + módosító” képletet is. A WoW osztályok a 2024-es osztályok átszínezései, ezért azok tábláit kapják. A `--classes-only` ezt is frissíti. Alfajok nincsenek. A **Warlock invokációit** (`optionalfeatures.json`) a `--invocations WoW,XPHB` hozza featként, a katalógus saját forrásával (a WoW Warlock a 2024-es átszínezése, így a 2024-es invokációkat is megkapja, mellé a 7 WoW-sajátot, pl. Pact of the Legion); egy meglévő importhoz: `-- --source WoW --invocations WoW,XPHB --invocations-only`, utána `npm run pack:build -w server` a zipért. A sorcerer **Metamágia-opcióit** (`optionalfeatures.json`, „MM”) a `--metamagic` hozza featként: egy WoW katalógusba a 2024-esek a WoW forrás alatt (`-- --source WoW --metamagic WoW:XPHB --metamagic-only`), a PHB-katalógusba mindegyik a saját könyve alatt (`-- --source PHB --metamagic PHB,TCE,XPHB --metamagic-only`), utána `npm run pack:build -w server` a zipért. A **nyelveket** (`languages.json`) a `--languages WoW` hozza (33 WoW-nyelv, a PHB-knál `--languages PHB,XPHB`: 18 + 19), mindegyik a saját könyve forrásával, így egy csak 2024-es világ is megkapja a teljes listát; egy meglévő importhoz: `-- --source WoW --languages WoW --languages-only`. A **varázslatok osztálylistáit** (melyik osztály veheti fel: a lap választója, a Magic Initiate és a szintlépés ebből szűr) a 5e.tools külön fájlja adja (`generated/gendata-spell-source-lookup.json`); minden könyv listája számít, amelyik a varázslatot felveszi (a WoW könyv XPHB-s varázslatokat is tesz a Priest, Mage … listájára). A teljes import magától hozza, egy meglévő importhoz: `-- --source WoW --spell-lists-only`, utána `npm run pack:build -w server` a zipért. Lista nélküli varázslat továbbra is minden osztálynak felvehető.

## Wiki (dnd5e.wikidot.com = 2014, dnd2024.wikidot.com = 2024)

| | 2014 | 2024 |
| --- | --- | --- |
| varázslat | 574 | 524 |
| tárgy | ~1080 | ~680 |
| háttér | 96 | 75 |
| feat | 198 | 222 |

Egy kiadás: `-- --edition 2014`. Az első futás kb. 4500 oldalt tölt le (40 MB gzippelve; két kérés egyszerre, fél másodperces szünettel, kb. fél óra). A varázslatoknál ugyanaz a számolás, mint az 5e.tools importnál. Amit egy másik katalógusfájl már tartalmaz (név és könyv szerint), az kimarad.

## Warcraft 5E bestiary

A [wc5etools](https://github.com/orjanbp/wc5etools) MIT licencű repójából: +171 szörny (állatok, élőhalottak, gnollok, koboldok, murlocok, trollok, elementálok, sárkányok…) a WC5E forrással, a WoW szabálykönyv mellé. Futtatás: `docker compose exec server npm run import:wc5e -w server` (újraletöltés: `-- --refresh`). A ~180 markdown statblockot (kb. 260 KB) a `data/import-cache/wc5e` mappába tölti, és a `data/catalog/wc5e.json`-t írja; a már meglévő WoW szörnyek névegyezés esetén nem duplázódnak. A szerver magától újratölti, a szerkesztő a világszerkesztőben módosíthatja őket

## Bestiary-könyvek

Három helyről, ebben a sorrendben; amit egy korábbi már hozott ugyanabból a könyvből (név + könyv), azt a későbbi nem adja hozzá másodszor:

| Honnan | Mit | Katalógusfájl |
| --- | --- | --- |
| [5e.tools](https://5e.tools/bestiary.html) (a GitHub-tükör) | a szörnykönyvek és a bestiary-fejezetes szabálykönyvek: MM, XMM (2025), VGM, MTF, MPMM, FTD, BGG, BMT, MOT, MPP, DMG, XDMG, TCE, XGE, EGW, GGR, ERLW, VRGR, SCC (kb. 2000 szörny); más könyvek: `-- --books MM,XMM`, minden könyv és kaland: `-- --books ALL` | `bestiary-5etools.json` |
| [dd2024.fr](https://dd2024.fr/monsters) | a 2024-es SRD 5.2.1 330 szörnye, saját könyvként (`SRD52`); CC BY 4.0, a csomag leírása tartalmazza a kötelező forrásmegjelölést | `bestiary-dd2024.json` |
| [dndroll wiki](https://dndroll.wikidot.com/creatures) | 2014-es lények; mindegyik a lapján megnevezett könyvbe kerül (a könyv kódja az 5e.tools-é), így főleg az 5e.tools-ból hiányzó kalandok és kiegészítők lényeit hozza | `bestiary-dndroll.json` |

**Képek:** a `-- --images` az 5e.tools tokenképeit is letölti (a bestiary-oldalak kerek portréja, a [5etools-img](https://github.com/5etools-mirror-3/5etools-img) GitHub-tükörből), és a szörny képe lesz. Látszik a statblokkon és a listában, és a könyvek zipjeibe is bekerül. Az eredeti képek 100–350 KB-osak, ezért az import 256 px-es WebP-re kicsinyíti őket (kb. 20 KB-ra), ehhez kell a `sharp` csomag. Az első futás kb. 2000 képet tölt le (négyesével, kb. 500 MB forgalom); a gyorsítótárban (`data/import-cache/bestiary-tokens`) csak a kicsinyített képek maradnak meg. Egy későbbi futás `--images` nélkül is megtartja a már letöltött képeket. A dd2024 szörnyei a 2025-ös Monster Manual (XMM) tokenjeit kapják, a dndroll lényei a könyvük tokenjét, ha az 5e.tools-on van ilyen. Egy szerkesztő által feltöltött kép mindig elsőbbséget kap. A WoW-import (`import:5etools`) és a Warcraft 5E import (`import:wc5e`) is elfogadja a `-- --images` kapcsolót. A Warcraft 5E-nek nincsenek saját képei: egy lénye a WoW-könyv azonos nevű tokenjét kapja, ha nincs ilyen, akkor a Monster Manualét (pl. Abominable Yeti, Air Elemental, Wolf). Így a 171 lényből kb. 47 kap képet. A képek a kiadó grafikái, ezért ezek is csak saját asztalhoz valók.

Egy hely: `-- --from dd2024` (vagy `5etools`, `dndroll`, vesszővel többet). Az első futás kb. 3000 oldalt tölt le a két weboldalról (a dd2024-ről egyesével, másodpercenként egyet, a wikiről kettesével fél másodperces szünettel; kb. fél óra), a többi a gyorsítótárból jön. A szövegek az 5e.tools és a statblockok szövegezését tartják (2014: „Melee Weapon Attack: +5 to hit”, 2024: „Melee Attack Roll: +14”), a támadások mindkettőből kattinthatók. Utána a zipek: `npm run pack:build-books -w server -- --bestiary` ([INSTALL.md](INSTALL.md)).

## Csomagok készítése

Az importált adatból zipek készíthetők egy üres szerverre: [INSTALL.md](INSTALL.md).
