# Adatcsomagok (.zip): világok és lexikonok telepítése

A világot és a lexikont **egy .zip fájlból** lehet telepíteni, a 🌍 Világszerkesztő **Csomagok** fülén (külön al-fül a **📚 Szabálykönyvek**, a **🌍 Világok** és a **🎨 Témák**) (vagy a `POST /api/packs` útvonalon). Csak a `worldEditor` vagy `admin` szerepű fiók teheti (az admin egyben világszerkesztő is; a szerepet az admin adja a 👥 Felhasználók fülön, az első admint az `ADMIN_USERNAME` / `ADMIN_PASSWORD` hozza létre, lásd [INSTALL.md](INSTALL.md)).

**Új szabálykönyvet** (lexikont) kézzel vagy AI-val is lehet írni sima JSON-fájlokból: a `npm run pack:check -- <mappa>` zipet csinál belőlük, és jelzi, mit dobna el a telepítő; az AI-nak szánt útmutató: [AI-SZABALYKONYV.md](AI-SZABALYKONYV.md).

Egy csomag **csak adat**: JSON és képek. Kód soha: szabályrendszert (motor, UI) nem lehet csomagból telepíteni, az a repó `modules/` mappájába való ([MODULES.md](MODULES.md)). A szerver semmit nem futtat a csomagból; minden mezőt ugyanazon a tisztításon vezet át, amin a szerkesztők űrlapjai, minden képet a bájtjai alapján ellenőriz, és újra, saját névvel tárol.

## Fájlok a zipben

| fájl | mikor | tartalom |
|---|---|---|
| `pack.json` | mindig | a leíró (lásd lent) |
| `atlas.json` | világ | a térképek fája |
| `catalog.json` | lexikon | fajok, osztályok, szörnyek, tárgyak, varázslatok |
| `images/<név>.png` / `.jpg` / `.gif` / `.webp` | világ vagy lexikon | az atlasz képei (világ), a szörnyek és tárgyak képei (lexikon) |

Más fájl a csomagban nem lehet: a szerver az egész csomagot elutasítja (`..`, abszolút út, visszaper, almappa, `.svg`, `.ts`/`.js`, ...). A `__MACOSX/`, `.DS_Store`, `Thumbs.db` és a mappa-bejegyzések figyelmen kívül maradnak.

### `pack.json`

```json
{
  "format": 1,
  "kind": "world",
  "id": "shadowlands",
  "name": "Árnyékföldek",
  "description": "Egy sötét vidék.",
  "version": "1.0",
  "author": "Teszt Elek",
  "license": "CC BY 4.0",
  "rules": ["dnd5e"]
}
```

- `format`: most `1`.
- `kind`: `world` vagy `lexicon` (a `rules` és a `preset` nem lehet).
- `id`: kisbetű, szám, kötőjel; nem egyezhet meg létező modul azonosítójával, és az `azeroth` foglalt.
- `aliases` (csak világnál, nem kötelező): azok az azonosítók, amelyeken a világot **egy másik szerveren** ismerik. Az Azeroth-ból épített csomag (`npm run pack:build`) `["azeroth"]`-t ír ide, így az ott készült kaland-fájl (amelynek világa `azeroth`) ebben a világban jön létre, nem az üres homokozóban.
- `rules`: mely szabályrendszerekkel játszható / melyikhez készült (üres = bármelyik).
- lexikonnál `source` is kell: a bejegyzések forráskódja (pl. `"SHD"`), egyedi kell legyen (kis-nagybetűt nem számítva), `builtin` nem lehet. Az `import` mező (importer-eszköz neve) és a `provides` mező figyelmen kívül marad: a lexikon azt „adja”, ami a `catalog.json`-ban van.

### `atlas.json` (világ)

```json
{
  "maps": [
    { "key": "videk", "name": "A vidék", "parentKey": null, "kind": "free", "image": "videk.png",
      "description": "…", "crop": { "x": 0, "y": 0, "w": 0.5, "h": 0.5 },
      "pins": [ { "x": 0.3, "y": 0.4, "kind": "place", "title": "Város", "note": "…", "link": "varos" } ] },
    { "key": "varos", "name": "A város", "parentKey": "videk", "kind": "free", "image": "varos.png", "pins": [] },
    { "key": "pince", "name": "Pince", "parentKey": "varos", "kind": "battle",
      "battle": { "cols": 8, "rows": 6, "feetPerHex": 5, "terrain": ["########", "#......#", "…"], "entrance": { "x": 0.2, "y": 0.8 }, "arc": 180 } }
  ]
}
```

- Egy harci térkép kaphat `"gen"` mezőt is: a térképgenerátor receptje (biom, stílus, seed, méret, csúszkák; lásd MAPGEN.md). Hibás recept figyelmen kívül marad; a térkép képe és terepe ettől függetlenül a megszokott módon tárolódik.
- `key`: a térkép neve a csomagon belül (1-40 betű, szám, `-`, `_`), egyedi. A `parentKey` és a pinek `link` mezője erre mutat; a sorrend nem számít (a gyerek állhat a szülő előtt). A telepítéskor a kulcsok új azonosítókat kapnak.
- `kind`: `free` (nagy kép, hexa nélkül) vagy `battle` (hexa rács, `battle` blokkal; a `locks` opcionális mező a reteszelt ajtók zárait adja: `"locks": { "<q>,<r>": { "dc": 15, "key": "Vaskulcs" } }`, ahol a `<q>,<r>` a mező tengelyes koordinátája, és csak `L` jelű mezőn marad meg; a kivitel kiírja; terep-sorok a `# . ~ , + ' L` jelekkel: fal, padló, víz, nehéz terep, zárt, nyitott, reteszelt ajtó, bejárat).
- A `battle` blokk **előkészített tartalma** (mind opcionális, a kivitel kiírja): `walls` (vékony falak), `chests`, `furniture`, `tokens` (lények, legfeljebb 200), `ambient` (`dim`, `dark`), `fog`, `visionFt`, `opacity`, `frame`. A saját képű bútorok képeit a térkép `furnitureImages` listája adja: `[{ "file": "oltar.png", "name": "Oltár" }]`, a fájl az `images/` mappában van, a bútor `image` mezője ugyanezt a nevet írja.
- A **pinek** `key` mezője (opcionális, ugyanaz a forma) azonosítja a pint a térképén belül, hogy egy újabb verzió megtalálja; ha nincs, a pin a listabeli helye (`pin-1`, `pin-2`, ...). Két pinnek egy térképen nem lehet azonos a kulcsa.
- `image`: az `images/` mappabeli fájlnév. Ugyanazt a képet több térkép is használhatja (egyszer tárolódik).
- Korlátok: 300 térkép, 100 pin térképenként; a többi érték ugyanúgy szűkül, mint a szerkesztőben (a terep a rács méretére vágódik, a nem ismert terep-jel padló lesz, a pin 0..1 közé kerül).

### `catalog.json` (lexikon)

```json
{
  "races":    [ { "name": "Árnyékelf", "speed": 35, "size": "M", "abilityBonus": { "dex": 2, "cha": 1 },
                  "traits": [ { "name": "Sötétlátás", "text": "60 láb." } ] } ],
  "classes":  [ { "name": "Árnyékvadász", "hitDie": 10, "saves": ["dex", "wis"], "skillCount": 2, "skillOptions": ["stealth", "perception"],
                  "spellcasting": "wis", "caster": "half",
                  "features": [ { "name": "Vadászjegy", "level": 1, "text": "…" } ] } ],
  "monsters": [ { "name": "Árnyék-goblin", "image": "goblin.png", "size": "S", "type": "humanoid", "cr": "1/4", "ac": 15, "hp": 7, "speed": 30,
                  "abilities": { "str": 8, "dex": 14, "con": 10, "int": 10, "wis": 8, "cha": 8 },
                  "actions": [ { "name": "Scimitar", "text": "Melee Weapon Attack: +4 to hit, reach 5 ft. Hit: 5 (1d6 + 2) slashing damage." } ] } ],
  "items":    [ { "name": "Árnyékkard", "category": "weapon", "damage": "1d8 slashing", "rarity": "rare", "text": "…" } ],
  "spells":   [ { "name": "Árnyéklöket", "level": 1, "school": "V", "damage": [ { "dice": "2d6", "flat": 0, "type": "necrotic" } ],
                  "save": { "ability": "dex", "half": true }, "area": { "shape": "sphere", "size": 10 }, "text": "…" } ]
}
```

A mezők ugyanazok, mint a bestiary és a tárgy-szerkesztőben (`MonsterDef`, `ItemDef`, `SpellDef`) és a karakterlap katalógusában (`RaceDef`, `ClassDef`). Minden bejegyzésnek kell `name`. A bejegyzés `id`-ja és `source`-a **nem** átvett: az azonosító `pk-<csomag>-<név>`, a forráskód a `pack.json`-é, így egy csomag semmit nem tud felülírni a meglévő könyvekből. Legfeljebb 2000 bejegyzés fajtánként.

- **Faj** (`races`): `speed`, `size`, `abilityBonus` (képességenként -5 és 5 között, a nulla elhagyódik), `traits` (név és szöveg).
- **Osztály** (`classes`): `hitDie` (4-20), `saves` (képesség-azonosítók), `skillCount`, `skillOptions` (ismert képzettség-azonosítók: `stealth`, `perception` ...; üres = bármelyik), `spellcasting` (a varázslóképesség) és hozzá a **`caster`**: `full` / `half` / `pact`, hogyan kapja a helyeit a szint szerint; enélkül a csomag osztályának azonosítójából (`pk-<csomag>-<név>`) a rendszer teljes varázslónak gondolná, ezért a félvarázslót (Paladin-szerű) és a paktumost itt kell megmondani. A `features` (név, szint 1-20, szöveg) a karakterlapon szövegként jelenik meg a szint szerint, **gépi hatásuk nincs** (nem módosítanak életerőt, védelmet, támadást).
- **Kép** (szörnyön és tárgyon): az `image` mező az `images/` mappa egy fájlneve. A kép legfeljebb **2 MB** (a térképé 8 MB), és ugyanúgy a bájtjai alapján ellenőrzött és új néven tárolt, mint a többi. Faj- és osztály-képet a katalógus nem ismer.

A telepített lexikont minden olyan preset felkínálja, amelynek szabályrendszeréhez a `rules` lista illik; külön preset nem kell hozzá.

## Ikoncsomagok (`kind: icons`)

A varázslatok ikonját kicserélhető ikonkészletek adják. Az **ikoncsomag** egy zip, amely a 🌍 Világszerkesztő Csomagok fülének **🖼 Ikonok** al-fülén telepíthető (vagy `POST /api/icon-packs`); a többi csomagnál könnyebb, mert csak képeket tartalmaz, nem kerül a modul-nyilvántartásba, és külön tárolódik (`DATA_DIR/icon-packs/<id>/`).

```json
{ "format": 1, "kind": "icons", "id": "game-icons", "name": "Game-icons", "license": "CC BY 3.0",
  "author": "game-icons.net", "source": "https://game-icons.net", "description": "…" }
```

- Fájlok: `pack.json` és `images/<név>.png` (vagy `.jpg`, `.gif`, `.webp`); a név kisbetű, szám, `-` és `_` (legfeljebb 60 jel), almappa nincs. SVG nem lehet (a szerver nem tisztítja).
- **`license` kötelező**: a csomag megnevezi, milyen feltétellel használható (a szerver nem ellenőrzi az igazságtartalmát: a csomag készítőjének felelőssége). A licencet, a szerzőt és a forrást az ikon-választó kiírja.
- Korlátok: a zip 48 MB, legfeljebb 4000 ikon csomagonként, egy ikon legfeljebb 512 KB és 1024×1024 képpont, legfeljebb 30 ikoncsomag. Minden fájl a bájtjai alapján ellenőrzött kép.
- Ugyanazzal az `id`-vel telepítve a régit **felülírja** (nem fésüli össze); hibás zipnél a régi csomag változatlan marad. Az `id` nem lehet `wowhead`.
- Az ikonok nyilvánosan elérhetők: `/icon-packs/<id>/images/<fájl>` (a lista lekérése bejelentkezést kér, a kép nem, mint a téma-képeknél). Egy törölt csomag ikonjait használó varázslat az automatikus ikont kapja.
- A varázslat az ikont a `icon: { pack, name }` mezőben tárolja: a `pack` az ikoncsomag azonosítója, a `name` a fájlnév kiterjesztéssel. A `pack: "wowhead"` a World of Warcraft ikonjait jelenti név szerint (pl. `spell_fire_fireball02`): azok a Wowhead szerveréről töltődnek be (Blizzard-grafika, ezért semmi nincs belőle a tárban, a csomagban vagy a Docker-képben).
- Kép-sorrend egy varázslatnál: **feltöltött kép** › **választott ikon** › az akciósáv automatikus ikonja.

## Korlátok és ellenőrzés (telepítéskor)

| mit | korlát |
|---|---|
| a zip | 64 MB |
| fájlok száma | 2000 |
| egy fájl kicsomagolva | 16 MB (kép: 8 MB és legfeljebb 12000 px oldal, 50 megapixel) |
| minden együtt kicsomagolva | 200 MB |
| telepített csomagok | 50 |

A szerver a zip **kicsomagolása előtt** dönt (a fejléc szerinti méret és a név alapján), és utána a tényleges méretet is ellenőrzi, mert a fejléc csak állítás. A telepítés mindent vagy semmit: hiba esetén minden visszavonódik, a félbemaradt telepítést (áramszünet) a szerver induláskor takarítja. Egyszerre egy telepítés fut, szerkesztőnként 6 telepítés / 10 perc.

## Frissítés

A telepített csomag mellett a **⬆ Frissítés** gombbal (vagy `PUT /api/packs/<world|lexicon>/<id>`) egy **újabb verzió** tölthető be ugyanazzal a fajtával és azonosítóval; más csomag fájlja 409-et kap. A telepítő fájlválasztóban **több zip** is kijelölhető egyszerre: egymás után mennek fel (`POST /api/packs?replace=1`), a már telepített csomag frissül, az új települ, a hibás fájl a saját sorában jelzi az okát, és a többit nem állítja meg. A szerver 10 percenként legfeljebb 12 telepítést vagy frissítést fogad.

- **Világ:** a térképeket és a pineket a **kulcsuk** párosítja a meglévőkhöz (a telepítéskor kapott `packKey`), így a megmaradó térképek és pinek **azonosítója nem változik**, vagyis a kalandok, amelyek hivatkoznak rájuk (helyszín, jelenet-pálya, atlasz-ablak, rejtett pinek), mennek tovább. Ami megváltozott (név, leírás, szülő, kép, pályarajz, pin-adatok), átíródik; az új kulcsú térkép és pin létrejön; ami a fájlból kimaradt, törlődik. Egy térkép, amelynek a fájlban nincs képe, **megtartja a régit**. A régi, már nem használt képfájlok törlődnek.
- **Védelem:** ha az új verzió elhagyna egy olyan térképet, amelyre bármelyik kaland hivatkozik, a frissítés **hibát ad, és semmi sem változik** (a lista megnevezi a térképeket). Hibás fájlnál (pl. szülő-hurok) minden visszaáll az előző állapotra, a közben írt képekkel együtt.
- **Lexikon:** a bejegyzések teljes cseréje; a megtartott nevű bejegyzés azonosítója (`pk-<csomag>-<név>`) **ugyanaz marad**, az értékei az újak. A `source` **nem változhat** (a meglévő bejegyzések gazdátlanok lennének). Ha egy bejegyzés kimarad, a pályán lévő tokenje megmarad, de egy jelenet, ami a bestiaryból hivatkozik rá, „hiányzik a bestiaryból” hibát ad.
- A repó moduljait és a nem telepített azonosítókat a frissítés nem érinti (404). A verziószámot (`version`) a lista mutatja; a szerver nem hasonlítja össze (egy régebbi fájllal is lehet „frissíteni”).

## Eltávolítás és kivitel

- **Eltávolítás** (🗑): a repó moduljai nem távolíthatók el. Olyan világ sem, amelyben kaland játszik (előbb azt kell törölni); a világ térképei és képei végleg törlődnek, nincs visszavonás. Lexikon eltávolításakor a bejegyzések eltűnnek a katalógusból; a pályára már letett tokenek megmaradnak.
- **Kivitel** (⬇): a telepített csomag, és bármelyik világ (az Azeroth is) csomagként letölthető, ugyanebben a formátumban; a kivitt csomag újra telepíthető, és az eredeti világ frissítésére is jó (a kivitel a telepítéskori kulcsokat írja ki). A világ könyvlistája (`lexicons`) is vele megy, a világszerkesztőben beállított formájában; maguk a könyvek nem. A repó lexikonjai nem vihetők ki (azok az importerből jönnek). A térképek képei harmadik fél művei lehetnek: megosztás előtt ellenőrizd a jogot.

## Hol él az adat

```
DATA_DIR/packs/<id>/module.json   a leíró (utoljára íródik: nélküle a telepítés félbemaradt)
DATA_DIR/packs/<id>/meta.json     ki telepítette, mikor, számok
DATA_DIR/packs/<id>/catalog.json  lexikon-csomag: a megtisztított bejegyzések
DATA_DIR/worlds/<id>/             világ-csomag: atlas.json és atlas/ (mint bármely világé)
```

A kód: `server/src/packs.ts` (olvasás, telepítés, frissítés, eltávolítás, kivitel), `shared/src/packs.ts` (formátum, korlátok), a katalógushoz fűzés a `server/src/catalog.ts`-ben, a felület a `client/src/PacksTab.tsx`. A csomag-olvasás és a rosszindulatú zipek tesztjei: `server/test/packs.test.ts` és `server/test/packupdate.test.ts`; egy futó szerver kézi füstpróbája: `node server/test/packs-http.mjs <port> <adatmappa>`.
