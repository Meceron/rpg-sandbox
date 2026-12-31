# Modulok készítése (HexaRPG)

A keret (fiókok, szobák, hexa-térkép, köd, atlasz, napló, 3D kocka) nem ismer játékrendszert és világot: azok **modulok**, mind egy mappa a `modules/` alatt, benne egy `module.json` manifest. A szerver indulásnál betölti őket (`server/src/modules.ts`), a kliens a `GET /api/modules` válaszából ismeri meg ugyanezeket.

Egy modul csak a repóból jöhet: kódot a `DATA_DIR`-be tölteni szándékosan nem lehet (biztonság). A csak-adat csomagok (világ, lexikon) viszont telepíthetők `.zip` fájlból a világszerkesztőben: [PACKS.md](PACKS.md).

A mintapélda egy teljes, működő rendszer: `modules/rules-dicepool` (motor + UI), `modules/preset-dicepool`, `modules/world-sandbox`.

## A négy fajta

| kind | mi ez | példa |
|---|---|---|
| `rules` | játékrendszer: lépték, kezdeményezés-kocka, állapotok, a motor neve | `rules-dnd5e`, `rules-dicepool` |
| `world` | beállítás: saját atlasz (térképek, pinek, képek) | `world-azeroth`, `world-sandbox` |
| `lexicon` | egy könyv: bestiary, tárgyak, osztályok, fajok, varázslatok egy `source` kóddal | `lexicon-wow`, `lexicon-xphb` |
| `preset` | egy kész asztal: egy szabályrendszer + egy világ + a felkínált lexikonok. **A szoba ezt választja.** | `preset-dnd5e-wow` |

Az azonosító (`id`) kisbetű, szám és kötőjel, fajtánként egyedi. A hibás manifestet a szerver kihagyja és kiírja az okát; a hivatkozási hibákat (hiányzó szabályrendszer, másik rendszerhez írt lexikon) jelenti, de nem áll le (`modules.problems()`).

## Új világ (a legegyszerűbb)

`modules/world-<név>/module.json`:

```json
{ "kind": "world", "id": "shadowlands", "name": "Árnyékföldek", "description": "…", "rules": ["dnd5e"] }
```

Kód nélkül is megy: a világszerkesztő **Új világ** gombja ugyanezt a `DATA_DIR`-be teszi ([WORLD.md](WORLD.md)).

A `rules` listája szűkíti, mely szabályrendszerrel játszható (üres vagy hiányzó = bármelyikkel). A világ a **saját könyveit** is megnevezheti (`"lexicons": [{ "id": "wow" }, { "id": "xphb", "only": ["spells"] }]`, a világ-csomag `pack.json`-ja is); a világszerkesztő **Könyvek** füle ezt a listát felülírja (az adatbázisban tárolva). Ha egy világnak van listája, az asztalai pontosan azokat a könyveket látják (a preset listája és a telepített csomagok helyett), azonos nevű bejegyzésnél a listában későbbi könyv nyer. A világ atlasza külön tárolódik (`DATA_DIR/worlds/<id>/`, az `azeroth` a régi helyén). A világszerkesztő (🌍) fejlécében világválasztó jelenik meg, ha több világ van; az atlasz-API-k `?world=<id>`-t vesznek. Hogy valaki játsszon vele, kell hozzá egy preset (lásd lent), vagy új kalandnál a világválasztó.

## Új lexikon (könyv)

```json
{
  "kind": "lexicon", "id": "mybook", "name": "Saját könyv", "source": "MyBook",
  "provides": ["monsters", "items"], "rules": ["dnd5e"],
  "import": { "tool": "5etools", "args": ["--source", "MyBook"] }
}
```

A `source` kódot viselik az elemek (`catalog/*.json`-ban); a preset `sources`/`itemSources`/`spellSources` listáit ebből számoljuk. Az `import` megmondja, mivel töltődik: `{tool, args}` (a szerver importer-eszközei: `5etools`, `wc5e`) vagy `{via: "<másik lexikon>"}`. Futtatás: `docker compose exec server npm run import:module -w server` (opcionálisan a lexikon azonosítóival). A `GET /api/lexicons` mutatja, melyik könyvben hány elem van.

Új importer-eszköz: az `IMPORT_TOOLS` táblába kerül (`server/src/import/tools.ts`), ami egy szkriptre mutat.

## Új preset

```json
{
  "kind": "preset", "id": "dnd5e-mybook", "name": "D&D 5e – Saját könyv",
  "rules": "dnd5e", "world": "shadowlands",
  "lexicons": [{ "id": "mybook" }, { "id": "xphb", "only": ["items", "spells"] }]
}
```

A preset `packPrefix` mezője (nem kötelező, pl. `"dnd5e-2014-"`) azt mondja, hogy a **telepített lexikon-csomagok** közül csak azokat kínálja fel, amelyek azonosítója ezzel kezdődik (enélkül azokat, amelyeket a szabályrendszeréhez írtak, **kivéve** amit egy másik preset az előtagjával magáénak vall: az általános „D&D 5e” így nem keveri a 2014-es és a 2024-es könyvet, egy szabálykönyvnek a saját varázslatai, tárgyai, fajai és osztályai vannak): így lehet a 2014-es és a 2024-es D&D 5e két külön „Szabálykönyv” az új kaland űrlapján (`preset-dnd5e-2014`, `preset-dnd5e-2024`; a csomagok a `pack:build-books` parancsból jönnek). A `sharePacks: true` mellett a preset előtagjának csomagjai a többi presetnek is megmaradnak (a WoW szabályok zip a „D&D 5e – World of Warcraft” (`dnd5e-wow-open`, csak a keretrendszer profilban) mellett az általános „D&D 5e” asztalokon is látszik, így a régi kalandok és karakterek nem veszítik el a fajaikat); egy `dnd5e-wow` kalandfájl az „-open” ikerbe jön, ha van hozzá telepített csomag. A `only` egy lexikont egy-két fajtára szűkít. Bármelyik modul megnevezheti a **profiljait**: `"profiles": ["full"]` (az összes modullal futó fejlesztői szerver) vagy `["framework"]` (a csupasz keretrendszer, a Docker image); a szerver a `HEXA_PROFILE` környezeti változóval választ (alapból `full`), és a más profilú modult **be sem tölti**. Profil nélküli modul minden profilban betöltődik. A repó WoW-modulja `full`, az általános `dnd5e-open` preset `framework`. A preset azonosítója kerül a szoba `rulesetId` mezőjébe, ezért a régi azonosítók (`dnd5e-wow`) érvényesek maradnak.

## Új szabályrendszer kód nélkül (a közös motor)

Ha a `module.json`-ban `"engine": "generic"` áll, a rendszert a `system` blokk írja le, és kód nem kell hozzá: a karakterlapot, a harci panelt és a sávokat a kliens ebből rajzolja ki, a szerver ebből számol. Ugyanez a leírás a világszerkesztő **Szabályrendszer** fülén kód nélkül is elkészíthető ([WORLD.md](WORLD.md)): az ott készült rendszerek az adatbázisban vannak (`meta`, `rule_system:<id>`, `server/src/systems.ts`), és mindegyikhez azonos azonosítójú preset tartozik. Minta: `modules/rules-magus` (M.A.G.U.S. próbaváltozat). A leírás formátuma és ellenőrzése: `shared/src/system.ts`, a motor: `server/src/rules/generic.ts`.

| rész | mi ez |
|---|---|
| `fields` | a lapra beírt adatok: `id`, `name`, `type` (`number` / `text`), `group`, `min`, `max`, `default` |
| `derived` | számolt értékek sorban: `id`, `name`, `formula` |
| `tracks` | ami fogy és gyógyul: `max` (képlet), `short`, `color`. Pontosan egy `main: true` (ez a token életereje a térképen, 0-nál eszméletlen); `overflow`: hová megy át, ami nem fér bele; `deadly: true`: 0-nál halott |
| `lists` | sorok a lapon (fegyverek): `columns` (`number` / `dice`), `start` (az új lap sorai) |
| `actions` | akció egy másik lény ellen: `dice` + `bonus` a célpont `against` értékével szemben, `damage`, `range`, `perTurn`, `values`, `outcomes` |
| `initiative`, `speed` | `dice` + `bonus`; mozgás körönként |
| `summary` | mely mezők írják le a karaktert egy sorban |

**Képletek:** számok, nevek, `+ - * /`, összehasonlítás, `and` / `or` / `not`, `min max floor ceil round abs if`. A kézben tartott fegyver oszlopa `item.<oszlop>`. Az akció `values` és `outcomes` része a célpont értékeit `target.<név>`-ként látja, továbbá ismeri a `roll`, `margin` (a dobás ennyivel haladja meg a célpont értékét), `damage` és `mod` (helyzeti módosító) nevet. Az első olyan kimenetel történik meg, amelynek a `when` feltétele igaz. A képletet a program maga értelmezi, kódként sosem fut; ismeretlen névre a modul nem töltődik be, és a napló megmondja, hol a hiba.

## Új szabályrendszer saját motorral

Három dolog kell a mappában, mind a `modules/rules-<név>/` alatt:

1. **`module.json`** (`kind: "rules"`): `engine` (a motor azonosítója), `hexFeet` (egy hexa mérete), `initiativeDie`, `conditions` (az állapotok jelvényei; a `text` a rövid szabályuk, a szabálykereső ezt mutatja), `glossary` (további szócikkek a szabálykeresőnek: `name`, `alias` = angol név, `text`).
2. **`engine.ts`**: default exportként egy `RulesEngine` (`server/src/rules/engine.ts`). A `NO_RULES`-ból indulj, és csak azt írd felül, ami kell:
   A szoba magját (`Room`, `Actor`, `UserError`, `addLog`, `findToken`, `publicName`, `catalogOf` ...) a `server/src/room-core.ts` adja; a motor ne importáljon a `rooms.ts`-ből (az a motort tölti be, így körkörös import lenne).
   - `messages` / `actions`: a rendszer saját akciói. Az `actions` a nyitott `{type:'rule', action, payload}` csatornán jön, új üzenettípus nélkül. **A jogosultságot te ellenőrzöd** (`actor.role`, a token tulajdonosa), és a kliens kockáit validáld (ha nem illenek, dobjon a szerver).
   - `moveBlock`, `moveBudget`, `afterMove`: ki mozoghat, mennyit, mi történik utána.
   - `combatStarted/Ended`, `turnStarted/Ended`: a harc és a kör életciklusa.
   - `rollInitiative`: saját kezdeményezés (ha nem a "d<kocka> + bónusz").
   - `sanitizeCharacter`, `characterStats`, `tokenExt`: a karakterlap tisztítása és a token számai (a rendszer saját adata a `character.ext` / `token.ext` zsákban él).
   - `hpChanged`, `viewToken`, `attackOptions`: kézi HP-állítás, a token nézet rendszer-mezői, támadási lista.

   A motor a szerver indulásakor töltődik be; az `id`-nak egyeznie kell a manifest `engine` mezőjével.
3. **`ui/index.tsx`** (opcionális): a kliens panelei. `registerRulesUi({ engine, sidebar, commands, tokenAlerts, tokenExtras, Encounter, EncounterIdeas, suggestFoes, CharacterSheet, CharacterWizard })`. A `commands` a `sidebar` paneljeinek neve és ikonja a DM és a játékos parancsgombjain (ugyanabban a sorrendben; ami hiányzik, sorszámozott gombot kap), a `tokenAlerts` azok a blokkok, amik válaszra várnak (pl. halálmentő), és a térkép fölött jelennek meg. A kliens a `modules/*/ui/index.tsx` fájlokat a helyük alapján tölti be, a klienst nem kell módosítani. Ha nincs `CharacterSheet`, az alap lap lép be (név, jegyzet, portré és a rendszer adata JSON-ban).

Tippek:

- A rendszer minden állapota a `token.ext` / `character.ext` zsákban legyen (JSON, a karakteré legfeljebb 8000 karakter). A `Token` 5e mezőit ne használd.
- A véletlent tedd cserélhetővé (mint a `setPoolRng` a mintában), hogy tesztelhető legyen.
- A tesztek a valódi modul-fájlt töltsék be, ahogy a szerver (lásd `server/test/dicepool.test.ts`: `loadModuleEngines()`).
- A típusellenőrzés (`npm run typecheck`) a `modules/*/engine.ts`-t a szerverrel, a `modules/*/ui`-t a klienssel együtt nézi.

## Checklist új rendszerhez

1. `modules/rules-<név>/module.json` + `engine.ts` (+ `ui/index.tsx`).
2. `modules/preset-<név>/module.json` (a szabályrendszer + egy világ + a lexikonok).
3. Teszt a motorra (`server/test/<név>.test.ts`, add hozzá a root `package.json` `test` listájához).
4. `docker compose restart server` (a motor-fájlt a szerver indulásnál tölti be).
5. Új kaland a preset-tel; a karakterek a rendszer lapjával jönnek létre.
