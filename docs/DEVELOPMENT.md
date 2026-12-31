# Fejlesztés: felépítés, modulok, tesztek

[← README](../README.md)

## Felépítés

```
shared/   közös kód: hex matek, kocka, típusok, a modul-regiszter (modules.ts)
modules/  a HexaRPG modulok: szabályrendszerek, világok, lexikonok, előbeállítások (lásd lent)
server/   Express + ws; room-core.ts = a szoba magja (típusok, katalógus, segédek), rooms.ts = üzenetkezelés és jogosultságok (mellette roomView.ts = a kliensenkénti nézet, scenes.ts = mentett jelenetek, scenetable.ts = a jelenet építésének külön asztala, movement.ts = járás és követés), index.ts = indulás, fiók- és kaland-útvonalak, WebSocket (a többi útvonal a routes/ mappában: admin, csomagok, katalógus, atlasz; a közös dolgokat a ctx adja át), rules/ = a szabály-motorok (a 5e motor témánként: dnd5e.ts = támadás és a motor, spells5e, damage5e, zones5e, decisions5e, summons5e, economy5e, dying5e, rest5e, classfeatures5e, features5e, wildshape5e), db.ts = az SQLite adatbázis (séma, átvétel), store.ts / accounts.ts / characters.ts = a kalandok, fiókok és karakterek az adatbázisban
client/   Vite + React; HexMap.tsx (SVG térkép), DmRoom.tsx és PlayerRoom.tsx (a két képernyő), Panels.tsx (panelek)
```

### Modulok (a HexaRPG keret)

> Új rendszer, világ vagy lexikon hozzáadásának teljes útmutatója: [MODULES.md](MODULES.md). Világ és lexikon `.zip` csomagból is telepíthető a világszerkesztő Csomagok fülén (csak adat, kód nélkül): [PACKS.md](PACKS.md). Mintapélda egy második szabályrendszerre: `modules/rules-dicepool` (saját d6-kockakészlet motor + UI), a `dicepool-demo` presettel és a `world-sandbox` üres világgal.

A keret (fiókok, szobák, hexa-térkép, kocka, atlasz) nem ismer játékrendszert vagy világot: azok **modulok**, mind egy `modules/<mappa>/module.json` manifest. Négy fajta van:

- **rules** – szabályrendszer: lépték (láb/hex), kezdeményezés-kocka, állapotok és az `engine`, ami a szabály-kódot futtatja (`5e`). Most: `rules-dnd5e`. Később: Shadowrun, Trench Crusade stb.
- **world** – világ (beállítás): saját **atlasza** (térképek, pinek, képek), zónái. A `rules` listája megmondja, melyik szabályrendszerekkel játszható (üres = bármelyikkel). Most: `world-azeroth`. Minden világnak külön atlasz-tára van: a térképek az adatbázis `atlas_maps` táblájában vannak (`world_id` szerint), a képek az Azeroth esetében a régi helyen (`DATA_DIR/atlas/`, így semmit nem kellett áthelyezni), minden más világnál a `DATA_DIR/worlds/<id>/atlas/` mappában. A szoba a preset világában játszik (`room.worldId`, a régi szobáké a presetéből adódik), és csak annak az atlaszát látja. Új kalandnál a szabálykönyv (preset) mellett **világ** is választható, ha a szabályrendszer több világot tud játszani (`ModuleRegistry.worldsFor`; a választó csak akkor jelenik meg, ha van mit választani), és a szerver ellenőrzi, hogy a világ játszható-e az adott szabályrendszerrel. A világszerkesztő fejlécében több világ esetén világválasztó van; az atlasz-API-k `?world=<id>`-t vesznek (alapból azeroth), így a seed és az importer parancsok változatlanok.
- **lexicon** – lexikon: egy könyv (`source` kód) és amit ad (`provides`: races, classes, monsters, items, spells, backgrounds, feats). Most: `lexicon-wow`, `lexicon-wc5e`, `lexicon-xphb`, `lexicon-phb`, `lexicon-xdmg`, `lexicon-dmg`, `lexicon-xge`, `lexicon-tce`.
- **preset** – egy kész asztal: egy szabályrendszer + egy világ + a felkínált lexikonok (egy lexikon `only`-val egy-két fajtára szűkíthető). **A szoba ezt választja**, a régi `rulesetId` azonosítók (`dnd5e-wow`, `dnd5e`) preset-azonosítók, így a meglévő szobák és karakterek változtatás nélkül betöltődnek.

A szerver indulásnál betölti a mappákat (`server/src/modules.ts`), a hibás manifestet kihagyja és kiírja az okát, a hivatkozási hibákat (olyan szabályrendszerre hivatkozó preset, amilyen nincs) is. A kliens a `GET /api/modules` válaszából regisztrálja ugyanezeket, mielőtt bármit kirajzol. A motor a presetet a vékony `getRuleset(id)` nézeten át olvassa. Új lexikon vagy előbeállítás hozzáadása csak egy új mappa és egy `module.json`; a Docker fejlesztői és a produkciós képbe is bekerül a `modules/` mappa. **Szabály-motor (rules engine).** A szoba-mag (`server/src/rooms.ts`: tokenek, hexa-térkép, köd, atlasz, napló, kocka) nem tud szabályokat: a játékrendszer kódja egy `RulesEngine` (`server/src/rules/engine.ts`), amit a mag a szabályokat érintő pontokon hív: a rendszer saját üzenetei (`messages`: attack, cast, deathSave, turnAction, longRest), a nyitott csatorna (`{type:'rule', action, payload}` → `actions`, új üzenettípus nélkül), mozgás (`moveBlock`, `moveBudget`, `afterMove`), harc és kör életciklus (`combatStarted/Ended`, `turnStarted/Ended`), kézi HP-állítás (`hpChanged`), a karakterlap harci számai (`characterStats`), a token nézet rendszer-mezői (`viewToken`) és a támadási lista (`attackOptions`). A modul `engine` mezője választja ki: a D&D 5e motor a `server/src/rules/dnd5e.ts` (a korábbi ~700 sor a `rooms.ts`-ből, viselkedés-azonosan), és magától regisztrál. Más rendszer motorját a saját modulja hozza: `modules/<mappa>/engine.ts`, default exportként egy `RulesEngine`, amit a szerver indulásnál betölt (a hibás vagy rossz azonosítójú fájlt kihagyja és kiírja). A `NO_RULES` az üres motor (csak a térkép), egy új rendszer ebből indul és csak azt írja felül, amit kell. Korlát: a token 5e-specifikus mezői (halálmentők, akció-pontok, varázshelyek) még a `Token` típusban vannak; a következő rendszer a `rule` csatornát és a `viewToken`-t használja, vagy a mezőket a közös típusba teszi.

**Szabály-UI (kliens).** A szoba képernyője minden rendszernél ugyanaz (térkép, csapat, napló, kocka); ami a szabályokhoz kötött, azt a rendszer motorjához regisztrált UI adja (`client/src/rules/index.ts`: `registerRulesUi({ engine, sidebar, tokenExtras })`). A `sidebar` panelek a token panel alatt jelennek meg (megkapják a nézetet, az üzenetküldőt, a kiválasztott tokent és a célpont-választó állapotot), a `tokenExtras` blokkok a token panelen belül (halálmentők, sebzés-sáv). A D&D 5e UI a `client/src/rules/dnd5e/` mappában van (támadás, cselekvések, varázslat, halálmentők), és a `rules/all.ts` tölti be; egy új rendszer egy új mappa és egy sor az `all.ts`-ben. Ha egy rendszernek nincs UI-ja, a szoba csak a közös paneleket mutatja. A **karakterlap és a karakterlétrehozó** is slot: a `RulesUi` `CharacterSheet` és `CharacterWizard` mezője (az 5e-é a `rules/dnd5e/`-ben van), és a karakter a *saját rendszerének* lapját kapja. Ha egy rendszernek nincs, a `rules/basic.tsx` egyszerű lapja lép be (név, jegyzet, portré, és a rendszer adata JSON-ban), így egy új rendszer már a saját lapja előtt kipróbálható. A karakterlétrehozó előtt a könyvtár a világot (és ha a világnak nincsenek saját könyvei, a szabálykönyvet) kérdezi, a varázsló már csak a nevet és az 5e lépéseket. A rendszer saját adata a `character.ext` és a `token.ext` zsákban él (`cleanExt`: sima JSON objektum, legfeljebb 8000 karakter), a karakter tisztítása a motor dolga (`engine.sanitizeCharacter`), a kezdeményezés pedig felülírható (`engine.rollInitiative`).

**Lexikonok feltöltése.** A lexikon manifestje megmondja, hogyan töltődik: `"import": { "tool": "5etools", "args": [...] }` (a szerver importer-eszközei: `5etools`, `wc5e`, `wikidot`), vagy `"import": { "via": "wow" }` (egy másik lexikon importere hozza az ő elemeit is: az XPHB felszerelése és varázslatai a WoW importtal jönnek). Futtatás: `docker compose exec server npm run import:module -w server` (minden lexikon, ami importálható), `-- wow wc5e` (a megnevezettek), `-- --refresh` (újraletöltés); ugyanazt a parancsot kérő lexikonok egyszer futnak. A `GET /api/lexicons` megmutatja, melyik könyvben hány faj, osztály, szörny, tárgy és varázslat van most, és melyik importálható. A régi `import:5etools` és `import:wc5e` parancsok változatlanul működnek.

A szerver a hiteles állapot; a kliens csak műveletet küld (`ClientMsg`), a szerver ellenőriz, majd mindenkinek a saját, szűrt nézetét küldi vissza (`buildView`). Így a rejtett tokenek és NPC statok nem szivárognak ki a játékosokhoz.

**Presetek kiadásonként:** a `packPrefix` mezős preset (`dnd5e-2014`, `dnd5e-2024`, `dnd5e-wow-open`) csak az előtagjához tartozó csomagokat kínálja. Egy világ saját `lexicons` listája (vagy a szerkesztőben megadott) a preset listáját felváltja.

## Végpontok közötti teszt: egy teljes játékülés

`npm run test:e2e` (`server/e2e/`): **valódi szerverfolyamatot** indít üres adatmappával és szabad porton, lefuttatja rajta a **demó-seedet**, majd egy DM és két játékos (Jaina: Lyra és Mirel, Thrall: Grommak) játszik végig egy ülést a böngésző módján (HTTP + WebSocket, egyszer használatos jeggyel). Nem importál szerverkódot: ha itt működik, a játékosnak is. A lépései: az asztal (ki mit lát: az ellenfél életereje a DM titka, a kaland a DM-é), a jogosultságok, a belépési pont, egy **harc** körről körre (kezdeményezés, mozgás, támadás, varázslat, a játékos befejezi a saját körét), egy hős elesése és a **halálmentő**, majd a **gyógyítás**, **zárak** (kulcs, feltörés, betörés, retesz), zsákmány és útinapló, egy **jelenet** mentése és újraindítása, kilépés és **eltávolítás**, a kaland **kivitele és betöltése**, a szerver **újraindítása** a történet közepén (minden megvan-e), és **hibás, ellenséges üzenetek** (ezek nem dobhatnak kivételt, nem módosíthatják az asztalt), a képek kulcsa, a jegy egyszer használhatósága. A végén ellenőrzi, hogy a szerver **egyetlen hibát sem naplózott**. A rendszer-adatot (fajok, osztályok, szörnyek, varázslatok) egy kis saját katalógus adja (`server/e2e/fixtures.ts`), mert a valódi katalógust a 5etools-ból kell importálni, amit egy teszt nem tölthet le; a hivatalos Warcraft-térképképek sincsenek meg, ezért a Halottbánya-térkép helyett a seed barlang-arénája áll.

Az `e2e` a `SIGNUP_BURST=50`-nel indítja a szervert: a demó-seed **hat fiókot** regisztrál egymás után egy friss szerveren, és az alap korlát (10 fiók / óra / IP) mellett egy újrafuttatás elakadhat. Éles szerveren hagyd az alapot; egy friss fejlesztői szerveren szükség esetén állíts be `SIGNUP_BURST=20`-at. A böngészős tesztek `API_BURST=10000`-rel futnak, mert az egész sorozat egy címről, szünet nélkül kérdez; az alap (240) mellett egy gyors gépen a végén 429-et kapnának.

## Teljesítménymérés: a harci térkép

`npm run bench:map` a harci térképet (`HexMap`) méri egy mesterséges, nagy pályán: a `client/bench/hexmap.html` oldalt a kliens Vite-szervere szolgálja ki, a Playwright (Chromium) lassított CPU-val (alapból 4×) ráközelít, húzza a térképet (pan), görgővel zoomol és mozgatja felette az egeret, és közben a képkockák idejét méri.

```powershell
npm run bench:map -- --cols 150 --rows 150 --zoom 40 --cpu 4 --runs 3
```

- `--zoom`: hány görgő-lépéssel közelít az elején (40 = a legnagyobb nagyítás, 0 = az egész térkép látszik); `--fog 0`, `--bg 0`, `--sel 0` a ködöt, a háttérképet és a kijelölt token mozgási tartományát kapcsolja ki; `--json fájl` az eredményt menti.
- A kimenet forgatókönyvenként (pan, zoom, hover) a teljes időt, az átlagos és a 95%-os képkocka-időt és az 50 ms-nál hosszabb képkockák számát adja. A számok gépfüggők: ugyanazon a gépen, előtte–utána összevetésre valók.
- A böngészős tesztekhez hasonlóan a saját Chrome-odat használja; `PW_CHANNEL=msedge` más böngésző, `PW_EXECUTABLE` egy böngésző futtatható fájljának útvonala.

### A CI-ben

Minden pull requestnél lefut a **Map benchmark** munkafolyamat (`.github/workflows/bench.yml`): ugyanazon a gépen előbb a cél-ágon (általában `main`), aztán a PR kódján méri a térképet (`--runs 3`, Chromium), majd a `scripts/bench-compare.mjs` összeveti a kettőt. Az összevetés táblázata a futás összefoglalójában (Summary) látszik, a nyers JSON eredmények a `map-benchmark` artifactban vannak.

A check akkor bukik el, ha valamelyik esetben (pan, zoom, hover) a PR lassabb: az átlagos képkocka-idő több, mint cél × 1,2 + 1 ms, a 95%-os több, mint cél × 1,3 + 5 ms, vagy több mint 3 új, 50 ms feletti képkocka van. A határok a `--mean`, `--p95` és `--over50` kapcsolókkal állíthatók. Helyben is futtatható:

```powershell
npm run bench:map -- --json elotte.json   # a main-en
npm run bench:map -- --json utana.json    # a saját ágadon
node scripts/bench-compare.mjs elotte.json utana.json
```
