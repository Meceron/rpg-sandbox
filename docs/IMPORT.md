# Szabályadatok importálása

[← README](../README.md)

Az importerek a `DATA_DIR/catalog/*.json` fájlokba írnak (a letöltések a `data/import-cache` mappába); ha még nincs import, egy beépített mini katalógus a tartalék. A letöltött szövegek harmadik fél művei: **csak saját gépre valók**, a Git nem követi őket.

| Mit hoz | Parancs (Dockerben: `docker compose exec server …`) |
| --- | --- |
| WoW fajok, osztályok, szörnyek, varázslatok (5e.tools) | `npm run import:5etools -w server` |
| A PHB-k fajai és osztályai (2014 és 2024) | `npm run import:5etools -w server -- --source PHB,XPHB --items NONE --spells NONE` |
| Varázslatok, tárgyak, hátterek, feat-ek (két wiki) | `npm run import:wikidot -w server` |
| Warcraft 5E bestiary | `npm run import:wc5e -w server` |
| Minden lexikon, ami importálható | `npm run import:module -w server` |

Újraletöltés mindegyiknél: `-- --refresh`.

## 5e.tools

Nyilvános GitHub-tükörből: 17 WoW faj, 13 WoW osztály (tulajdonságokkal) és 86 WoW szörny; más forrás: `-- --source WoW,XPHB`. Fajokat és osztályokat csak ez ad (a wiki nem): a 2014-es PHB-ból 9 faj és 12 osztály, a 2024-esből 10 faj és 12 osztály. Az alosztályokat is hozza (a WoW osztályok 30 specializációja nagyrészt a 2024-es PHB alosztályainak átvétele); egy meglévő importhoz: `-- --classes-only`. Az osztályok **varázslat-tábláit** is hozza (`spellPrep`): hány trükk és hány felkészített vagy ismert varázslat jár szintenként, és hogyan készít fel az osztály (a teljes listából hosszú pihenőnként, a tanultakból, vagy varázskönyvből, mint a Wizard); a 2014-es „szint + módosító” képletet is. A WoW osztályok a 2024-es osztályok átszínezései, ezért azok tábláit kapják. A `--classes-only` ezt is frissíti. Alfajok nincsenek. A **Warlock invokációit** (`optionalfeatures.json`) a `--invocations WoW,XPHB` hozza featként, a katalógus saját forrásával (a WoW Warlock a 2024-es átszínezése, így a 2024-es invokációkat is megkapja, mellé a 7 WoW-sajátot, pl. Pact of the Legion); egy meglévő importhoz: `-- --source WoW --invocations WoW,XPHB --invocations-only`, utána `npm run pack:build -w server` a zipért. A **nyelveket** (`languages.json`) a `--languages WoW` hozza (33 WoW-nyelv, a PHB-knál `--languages PHB,XPHB`: 18 + 19), mindegyik a saját könyve forrásával, így egy csak 2024-es világ is megkapja a teljes listát; egy meglévő importhoz: `-- --source WoW --languages WoW --languages-only`.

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

## Csomagok készítése

Az importált adatból zipek készíthetők egy üres szerverre: [INSTALL.md](INSTALL.md).
