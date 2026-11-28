# Hexa RPG – DnD / WoW asztal

Hobbi RPG platform baráti asztalhoz. A beszélgetés Discordon megy, ez a felület a **hexa harci térkép** (DM + játékos nézet), később a világtérkép, a szabály-, kaland- és karakter-modulok.

## Állapot (v0.2 – harci térkép, karakter, bestiary, kaland, világtérkép)

- **Megjelenés:** három téma, a fejlécben a 🎨 választóval váltható (a böngésző megjegyzi): **Klasszikus** (sötét, az eredeti kinézet), **WoW fantasy** (bronz keretek, arany címek, kő és fa árnyalatok, serif betűk) és **Warcraft portál** (a demo.warcraftwordpress.com hangulata: fekete lap zöld erdőfénnyel, sötét fa panelek, arany kontúros címek ‹ › díszekkel, halvány narancsos listasorok, pergamen-arany főgomb; a Germania One címbetű csak ha telepítve van, különben fantasy serif). A téma **textúrái és háttere** (fa panelek, rúnás címsávok, menüsáv és egy WoW-erdő háttérkép, ~270 KB) a demo oldalról jönnek, **csak a saját gépedre**: `npm run theme:assets` tölti le a `client/public/theme-assets` mappába, amit a Git nem követ (a témához tartozó és Blizzard-anyag, ezért nem kerül a tárba). Nélkülük a téma színekkel és színátmenetekkel is jól néz ki. A háttér **enyhén elmosott és tompított** (`--bg-blur`, `--bg-sat`, `--bg-veil-*` a `theme-warcraft.css` elején). Másik háttér: ha a `client/public/theme-assets/warcraft/forever-horde.jpg` fájl ott van (a [Forever Horde key art](https://warcraft.wiki.gg/wiki/File:Forever_Horde_key_art.jpg), Alex Horley / Blizzard, 1920 × 1080), a téma automatikusan azt használja a liget helyett. A wiki az automatikus letöltést tiltja, ezért kézzel kell elmenteni. A témák CSS-változókra épülnek (`client/src/styles.css` az alap, `theme-wow.css` a WoW téma, `theme-warcraft.css` a Warcraft portál), új téma egy új `[data-theme='…']` blokk
- **Fiókok:** regisztráció és belépés felhasználónévvel + jelszóval (scrypt, 30 napos munkamenet). Aki létrehoz egy kalandot, az annak a DM-je; a játékosok **véletlen meghívó kulccsal** (a kaland kódja vagy a meghívó link) csatlakoznak. Egy fiók egyszerre lehet DM a saját kalandjaiban és játékos másokéban
- **Karaktereim:** a karakter a fiókhoz tartozik, **élő és közös** – amit az egyik kalandban szerez (szint, tárgy), azt a többiben is megkapja; a kalandba a játékos „behozza” (legfeljebb 3-at), és csak azonos szabálykönyvű kalandba vihető. A **karakterkészítő varázsló** végigvezet a szabálykönyv adatain: faj → osztály → képességek (standard tömb, pontvásárlás vagy dobás) → képzettségek → felszerelés → összegzés
- **Szabálykönyvek** (`shared/src/rulesets.ts`): minden szabályrendszer megmondja, mely könyvek tartalma tartozik hozzá; a faj-, osztály-, szörny- és tárgylista ehhez igazodik (a szerveren érvényesítve)
- Hexa pálya (állítható méret), terep festés: padló, nehéz terep (×2), víz (×2), fal (blokkol)
- Tokenek: HP / AC / sebesség / állapotok, rejtett tokenek (a játékos nem látja), NPC statok elrejtve a játékosok elől
- Kezdeményezés (d20 + bónusz), kör- és körsorrend kezelés
- Mozgás: kattintás a tokenre, majd üres mezőre. A játékos csak a saját körében és a sebességén belül mozoghat, a DM bármit
- Távolság mérés (mező / láb), elérhető mezők kiemelése
- **Támadás** (⚔ panel a token alatt, DM és játékos): a kijelölt token saját támadásai (szörnynél a bestiary támadó akciói, karakternél a felszerelés fegyverei + ütés; sima tokennél **egyedi támadás**: név, találat, sebzés `1d8+3`, típus, hatótáv), célpont a listából vagy a 🎯 gombbal a térképen. A **3D kockák az asztalon** dobják a d20-at és a sebzést, a szerver a találatot az **AC ellen** dönti el, és levonja a HP-t. Szabályok: nat 20 mindig talál és **kritikus** (dupla sebzés-kocka), nat 1 mindig mellé; **hatótáv** (közelharc a reach-en belül, távolsági a normál táv fölött hátránnyal, a hosszú táv fölött nem); **előny/hátrány az állapotokból** (pl. Kábult cél: előny, Mérgezett támadó: hátrány, Földön fekvő cél közelről előny, távolról hátrány; a kettő kiejti egymást; a Megbénult/Eszméletlen cél 5 lábon belül: kritikus) és kézzel is kérhető; játékos csak a saját körében támadhat (harcban), cselekvésképtelen hős nem. A 0 HP-ra esett hős **Eszméletlen** lesz, a szörny elesik. A naplóban mindenki látja a dobást és a találatot (az NPC AC-ját a játékos nem), a DM külön sort kap az AC-val, az okokkal és a HP-változással; a játékosok támadásairól a DM értesítést kap. Rejtett támadó vagy célpont csak a DM naplójába kerül.
- **Karakterkép és a token:** a karakterlap tetején **📷 Kép feltöltése** (a böngésző a közepét négyzetre vágja és 384 px-re kicsinyíti, a szerver csak PNG/JPG/GIF/WebP-t fogad, legfeljebb 1 MB, a tartalmát a bájtjaiból ellenőrzi). A kép a karakteré (a fiókban él, minden kalandban ugyanaz), és **a token arca lesz a pályán, alatta a névvel**; a halott vagy haldokló token képe szürke. **A többi kalandor is látja:** a karakterlapok ablakában a „A csapat többi tagja” kártyákon (kép, név, faj és osztály, szint, játékos), a DM csapat-panelén a kártyákon, és a tokeneken. A demó hősei **generált jelvényt** kapnak (a faj színű keret és az osztály emblémája: kód rajzolja, nincs szerzői jogi gond; `seed:demo` készíti, a meglévő demó hősökhöz `docker compose exec server npm run seed:portraits -w server`, `-- --force` mindet újragenerálja); bárki lecserélheti a sajátjára. A képek a `DATA_DIR/portraits` mappában vannak, bejelentkezett felhasználónak szolgálja ki őket a szerver (véletlen fájlnév), törléskor a fájl is törlődik.
- **Haldoklás és halálmentők:** 0 HP-nál a hős **eszméletlen és haldoklik**: a tokenen minden kudarc egy **véres karmolás**, a sikerek zöld pontok; 3 kudarc = **halott** (☠ jelölés, a körsorrend átugorja), 3 siker = **stabil** (🩹). A halálmentő a 🎲 gombbal a 3D asztalon gurul (a DM bárkinek, a játékos a sajátjának, harcban a saját körében és körönként egyszer): 10+ siker, alatta kudarc, természetes 1 két kudarc, természetes 20 feláll 1 HP-val. A földön lévő hős megsebzése kudarc (az eszméletlen mellett kritikus: kettő), a legalább a maximum HP-nyi túlcsordulás azonnal öl, gyógyítás (HP > 0) mindent nulláz. A szörny 0 HP-nál meghal. A haldokló hős körénél a napló emlékeztet a mentőre. Az eszméletlen, kábult, megbénult és halott hős nem mozoghat.
- **Állapotok a tokenen:** ikon-jelvények a token fölött (legfeljebb 5), és az **időzített** állapotokon a hátralévő saját körök száma. A DM a token panelén megadhatja, hány saját körig tartson egy új állapot (⏳ mező, 0 = amíg le nem veszi): a token minden saját körének végén **visszaszámol**, 0-nál az állapot megszűnik (a napló szól). Harcon kívül nem számol.
- Kockadobás napló (`2d6+3`, előny `2d20kh1`, hátrány `2d20kl1`)
- **3D kockák** (🎲 gomb a bal alsó sarokban, mindenkinek): fizikai szimulációjú kockák (d4, d6, d8, d10, d12, d20, d100; [@3d-dice/dice-box](https://github.com/3d-dice/dice-box), MIT). A gomb a bal alsó sarokban van; dobáskor a **térkép fölött kinyílik egy kis zöld posztós asztal** fa kerettel, és a piros kockák ebben gurulnak (a kerete az asztalnak a fal: a kockák nem esnek le róla), a cél és az összeg egy címkén jelenik meg az asztal fölött, kb. 9 másodperc után az asztal magától összecsukódik (vagy a ✕ gombbal). Dobhatsz egyedi kockákat (mennyit miből), módosítóval, **céllal** („Lopakodás”, „Támadás”…), **előnnyel / hátránnyal** (2d20) és „csak a DM látja” jelzéssel. Az eredményt a kockák adják (a dobó böngészője dönti el), a szerver ellenőrzi (létező kocka, érvényes érték), a naplóba írja, és **a DM értesítést kap** a játékosok dobásairól (felugró üzenet a céllal és az eredménnyel; ha másik lapon van, rendszerértesítés, a 🔔 gombbal engedélyezve). A titkos dobás csak a DM-nek és a dobónak látszik. A 3D motor az első dobásnál töltődik be (lusta betöltés), WebGL nélkül sima véletlen dobás van. A motor fájljai a `client/public/assets/dice-box` mappában vannak (a csomag `copyAssets` lépése rakja a gyökér `public/` mappába, azt a Git nem követi).
- **Karakterlap** (📜 gomb a fejlécben): faj, osztály, szint/XP, képességek (standard tömb gomb), mentők, 18 képzettség (jártasság + szakértelem), felszerelés (páncél/pajzs számolja az AC-t), HP/AC/sebesség/kezdeményezés automatikusan számolva, osztály- és fajtulajdonságok szint szerint. A „Token a pályára” gomb létrehozza vagy frissíti a harci tokent a lap értékeiből (az aktuális HP megmarad). A játékos csak a saját lapjait látja, a DM mindet
- **Bestiary** (👹 gomb, csak a DM-nek): keresés név, CR és típus szerint, teljes statblokk (statok, védelmek, tulajdonságok, akciók, legendás akciók), „A pályára” gomb darabszámmal, rejtett és HP-dobás opcióval. A kitett tokenek számozódnak (Goblin 1, 2…), típus szerint színezettek, és a token panelen a DM látja a statblokkot. A játékos nem tudja meg, melyik szörny van a token mögött
- **Kaland modul** (📖 gomb, DM): előtörténet és jelenetek (történet-jegyzet, felolvasandó szöveg, nyomok, ellenfelek a bestiaryból, zsákmány), aktív jelenet és kész-jelölő. Egy gombbal: a felolvasott szöveg vagy egy nyom **megosztása** a játékosokkal, a jelenet **ellenfeleinek kitétele** a pályára, a zsákmány **odaadása** egy karakternek (bekerül a karakterlap felszerelésébe). A játékosok csak az **útinaplót** látják, abban azt, amit a DM megosztott; a kaland többi része nem jut el hozzájuk. **Globális térkép a jelenethez:** a jelenetnek megadható egy atlasz-térkép (élő hivatkozás, a térkép az atlaszban marad), az „Odautazás” gomb odaviszi a csapatot, a harci térképet pedig az „Ellenfelek a pályára” is betölti, ha a csapat még nincs ott. A **🌍 Import az atlaszból** gombbal több térképet is be lehet jelölni a fából, mindegyikből egy jelenet lesz. A térkép **pinjei** vele jönnek: a jelenetben listázva vannak, a szabad térképen is látszanak, de a kalandban **nem módosíthatók** (a világszerkesztőben igen), a DM csak **elrejtheti** őket a játékosok elől (szobánként külön, a térkép pinjére kattintva vagy a jelenet listájából)
- **Világtérkép** (🗺 gomb): a DM feltölt térképképeket (PNG, JPG, GIF, WebP, max 8 MB), pineket tesz rájuk (kattintás + húzás; 9 fajta: város, vár, dungeon, veszély…), mindegyiknek van cím, nyilvános szöveg (a játékosoknak) és titkos DM jegyzet, opcionálisan kaland-jelenet hivatkozás. A térkép **megosztás** után nyitható meg a játékosoknak, a pin **felfedés** után látszik náluk (csak cím és nyilvános szöveg). A „✨ Mutasd az asztalnak” az egész asztal elé teszi a térképet: a játékosoknál kiemelődik a 🗺 gomb. Nagyítás csúszkával. A képek a `DATA_DIR/uploads` mappában vannak (reverse proxy mögött a kérés-méret korlát legyen ≥ 8 MB) **🌍 Import az atlaszból** (a Világtérkép ablak bal oldalán, a feltöltés alatt): a globális atlasz térképei fa-nézetben bejelölhetők, és élő hivatkozásként bekerülnek az ablakba (🌍 jelzéssel) a **pinjeikkel együtt**; az importált térkép képe és pinjei nem módosíthatók (a világszerkesztőben igen), a DM csak **elrejtheti** a pineket a játékosok elől (a pinre kattintva), megoszthatja a térképet, megmutathatja az asztalnak, és az **🧭 Odautazás** gombbal odaviheti a csapatot.
- **Tárgy-katalógus** (🎒 „Katalógusból” gomb a karakterlap felszerelésénél és a kaland zsákmányánál): 281 tárgy (2024-es alapfelszerelés + a WoW tárgyai), keresés névre, kategóriára és ritkaságra, részletes adatlap (ár, súly, AC, sebzés, tulajdonságok, hangolás, leírás). Páncél és pajzs az AC-t is magával hozza. A játékos csak a hétköznapi tárgyak közül választhat, a mágikus tárgy a DM jutalma. Az importer `--items WoW,XPHB` kapcsolóval állítható
- Szabályadat-katalógus: `DATA_DIR/catalog/*.json` (az importer ide ír); ha még nincs import, egy beépített mini katalógus a tartalék
- **5e.tools importer** (nyilvános GitHub-tükörből, csak saját gépre): 17 WoW faj, 13 WoW osztály (tulajdonságokkal) és 86 WoW szörny. Futtatás Dockerben: `docker compose exec server npm run import:5etools -w server` (más forrás: `-- --source WoW,XPHB`, újraletöltés: `-- --refresh`). A letöltött fájlok a `data/import-cache` mappába kerülnek, a Git nem követi. A WoW faj a 2024-es szabályokat követi, ezért nincs fix képességbónusz (az a háttérből jön, a lapon az alappontszámba írd bele)
- **Warcraft 5E bestiary importer** (a [wc5etools](https://github.com/orjanbp/wc5etools) MIT licencű repójából, csak saját gépre): +171 szörny (állatok, élőhalottak, gnollok, koboldok, murlocok, trollok, elementálok, sárkányok…) a WC5E forrással, a WoW szabálykönyv mellé. Futtatás: `docker compose exec server npm run import:wc5e -w server` (újraletöltés: `-- --refresh`). A ~180 markdown statblockot (kb. 260 KB) a `data/import-cache/wc5e` mappába tölti, és a `data/catalog/wc5e.json`-t írja; a már meglévő WoW szörnyek névegyezés esetén nem duplázódnak. A szerver magától újratölti, a szerkesztő a világszerkesztőben módosíthatja őket
- Valós idejű szinkron WebSocketen, szerver-oldali szabályellenőrzés, szobák mentése fájlba

## Futtatás

**Docker (fejlesztés, ajánlott)** – forráskód be van csatolva, mentéskor újratölt:

```powershell
docker compose up --build
```

Megnyitás: http://localhost:5173 (API: :3001). Az adatok a `rpg-data` volume-ban vannak.

**Docker (éles / felhő)** – egy konténer, a szerver a buildelt klienst is kiszolgálja:

```powershell
docker compose -f docker-compose.prod.yml up --build -d
```

Felhőben tedd HTTPS reverse proxy mögé (Caddy, Traefik, Cloudflare Tunnel); a `/ws` ugyanazon a porton megy.

**Docker nélkül** (Node 20+):

```powershell
npm install
npm run dev
```

Tesztek és típusellenőrzés: `npm test`, `npm run typecheck`. Végpontok közötti füst-teszt futó szerverre: `$env:BASE='http://localhost:3001'; npx tsx server/test/smoke.ts`

## Felépítés

```
shared/   közös kód: hex matek, kocka, típusok, szabálymodulok (rulesets.ts)
server/   Express + ws; rooms.ts = játéklogika és jogosultságok, store.ts = JSON mentés
client/   Vite + React; HexMap.tsx (SVG térkép), Panels.tsx (oldalsáv)
```

A szerver a hiteles állapot; a kliens csak műveletet küld (`ClientMsg`), a szerver ellenőriz, majd mindenkinek a saját, szűrt nézetét küldi vissza (`buildView`). Így a rejtett tokenek és NPC statok nem szivárognak ki a játékosokhoz.

## Világszerkesztő és az atlasz (globális világ)

A kalandoktól független, közös világ: **térképek fában** (Azeroth → Kalimdor / Keleti Királyságok → régiók → dungeonok), valamint a **tárgyak és a bestiary** közös szerkesztése. Ezt a **világszerkesztő** szerepű fiók kezeli (a főoldalon a **🌍 Világszerkesztő** gomb); a kalandok élőben használják, tehát a szerkesztő változtatása azonnal megjelenik mindenhol.

```powershell
docker compose exec server npm run roles -w server -- grant <felhasználónév> worldEditor    # szerep kiadása
docker compose exec server npm run roles -w server -- revoke <felhasználónév> worldEditor   # visszavonása
```

A szerepek a `DATA_DIR/roles.json` fájlban vannak (újraindítás nélkül érvényesülnek); a szerepet így az adhatja ki, aki a szerver adatmappájához fér.

- **Képek tömeges betöltése**: a térképek fa alatt a **📁 Több kép betöltése…** egyszerre több képfájlból csinál térképeket (a fájl neve lesz a név, a kijelölt térkép alá, vagy legfelülre; ugyanolyan nevű térképnél a kép cserélődik, így a mappa újratöltése nem duplázza meg). A képeket te mented le, a Git nem követi őket; harci térképnél az „Új térkép” fajtája dönt.
- **A WoW Classic világ (zónatérképek)**: a saját gépedre mentett képekből (egy `azeroth.jpg` és a zónák: Barrens, Elwynn, Stranglethorn stb., összesen 38) kattintható világ lesz. Az **Azeroth** térképen a két kontinens pinje, a **Kalimdor** és a **Keleti Királyságok** ugyanennek a képnek a kinagyított része (a szabad térkép „kinagyított rész” beállítása), rajtuk a zónák pinjei; minden zónán a városok, dungeonok és a **szomszéd zónák** pinjei vannak (ott, ahol a nevük a pergamenre van írva), így a csapat zónáról zónára járhat, a Westfall pinje pedig a Halottbányába vezet. A pineket a `server/src/seed/zones.ts` tartalmazza (képet nem), a világszerkesztőben bármelyik javítható. Betöltés (előbb a demó adatok, hogy legyen szerkesztő fiók): `BASE=http://localhost:5173 npm run import:zones -w server -- "C:\Users\Dream\Pictures\wow_maps"`. Újrafuttatva nem duplázódik, a képek és pinek cserélődnek. A képek a Blizzard művei, csak nálad maradnak.
- **Szabad térkép**: nagy kép, amin a csapat szabadon kalandozik, hexa és köd nélkül. A pinek más térképre vezethetnek; a csapatjelölő (🧭) húzható. Az utazást a DM végzi egy pinre kattintva (▶ Odamegyünk), a fenti útvonalra kattintva vagy a legördülő listából.
- **Harci térkép** (dungeon): hexa rács, terepmezők (a szerkesztőben festhető vagy a képről felismertethető), belépési pont és köd. Utazáskor a kaland harci pályája ezzel áll be (rács, láb / mező, terep, a csapat a bejáratnál, friss köd); ugyanoda visszatérve a harc **folytatódik** (felfedezett rész, ellenségek), az **↺ Elölről** gomb újrakezdi.
- A játékos csak azt a térképet (és képet) kapja, ahol a csapat jár vagy járt; a pinek célját csak a DM látja, a nem bejárt dungeonok képe nem érhető el.
- **Tárgyak és bestiary**: új bejegyzés, az importáltak szerkesztése, törlés, és az **Eredeti visszaállítása**. A módosítások az importált katalógus fölé kerülnek (`DATA_DIR/world-catalog.json`), így az újraimportálás nem írja felül őket.



Egy kész kampány kipróbáláshoz: 6 fiók (DM, 4 játékos és az **Atlasz_Szerkeszto** világszerkesztő, aki az atlaszt is létrehozza: Azeroth → Kalimdor, Keleti Királyságok → Barrens, Durotar, Elwynn, Westfall → Halottbánya; a régiókhoz egyelőre generált helyőrző kép tartozik), 6 karakter (mágus, paladin, sámán, pap, zsivány, harcos – WoW fajokkal és osztályokkal), és egy 7 jelenetes kaland (**„A Defias Testvériség árnyékában”**: fogadó, murloc-tó, bánya, gépműhely, kalózhajó, VanCleef, epilógus) történettel, felolvasandó szöveggel, nyomokkal, a bestiaryból vett ellenfelekkel és katalógus-tárgyakból álló zsákmánnyal. Mellé 5 térkép pinekkel (Azeroth világtérkép és a Halottbánya a **hivatalos WoW könyv térképeivel**, mindkettő DM és játékos változatban; az Elwynn-erdő generált), egy festett harci térkép és útinapló.

```powershell
docker compose exec server npm run import:maps -w server   # a hivatalos WoW térképek letöltése (egyszer)
docker compose exec server npm run import:dungeons -w server   # a 6 dungeon harci térképként az atlaszba (zónák alá, pinekkel)
docker compose exec server npm run seed:demo -w server
```

A `import:maps` a WoW könyv 8 térképét (Azeroth, Halottbánya, Azjol-Nerub, Blackfathom Deeps, Dire Maul, Onyxia's Lair, Scarlet Monastery, Shadowfang Keep; DM és játékos változat, ~9 MB) tölti le a nyilvános 5etools képtükörből a `DATA_DIR/import-cache/img` mappába. **Ezek Blizzard/Wizards művei, csak a saját gépeden maradnak** (a Git nem követi őket, a tárba nem kerülnek); a demó nélkülük generált térképekkel indul. Már létező demó kalandnál: `seed:demo -- --update`.

Az `import:dungeons` a hat új dungeont (a Halottbánya mellé) **harci térképként** teszi az atlaszba a játékos-változat képével: a megfelelő zóna alá (Ashenvale, Feralas, Dustwallow Marsh, Tirisfal Glades, Silverpine Forest; az Azjol-Nerub a világtérkép alá), 10 láb / mező rácson (a térképek kinyomtatott lépték szerint), a képből felismert fal/padló rajzzal (`seed/dungeon-terrain.ts`, kép nélkül a tárban), bejárattal és a zóna pinjéről ide vezető hivatkozással. Újrafuttatható: a már megfestett terepet nem írja felül (`-- --update`: visszaállítja). A bejáratok becslések, a világszerkesztőben áthúzhatók. A `import:zones` újrafuttatása is megtartja a dungeon-hivatkozásokat.

### Játék a térkép képén

A harci pálya alá bármelyik világtérkép képe betehető (**🎮 Játék ezen a térképen** a térkép eszköztárán, vagy a harci oldal „Háttér” panelje): a rács a képre kerül, a mezőtípusok (padló, fal, víz, nehéz terep) áttetszően látszanak. A DM a **🪄 Terep felismerése a képről** gombbal a pergamen = fal, kék = víz alapján kap egy első vázlatot, amit kézzel javíthat; a **láb / mező** a kép léptéke (a Halottbányán 10 láb). A játékos tokenje csak járható úton mozoghat (falba nem léphet, harcban a sebessége szab határt), a térkép pinjén a **👥 Csapat ide** a csapatot odaviszi, a jelenet kezdőpontja (`at`) pedig oda rakja az ellenfeleket. A demó kalandban a Halottbánya hivatalos térképe már így van bekötve (kész, tesztelt terep: `server/src/seed/deadmines-terrain.ts`; maga a kép továbbra sem része a repónak).

**Köd (belátás).** Képes harci térképen alapból be van kapcsolva: a játékosok csak azt látják, amit a kalandozóik tokenjei látnak (a **látótáv** lábban állítható, alapból 60 láb), a falak eltakarják a kilátást, a már felfedezett részekre pedig emlékeznek (halványan). A falak és a még nem látott mezők sötétek, az ellenfelek csak látótávon belül jelennek meg, a nem felfedezett terep pedig el sem jut a játékoshoz. A DM mindent lát (halvány sötétítéssel jelölve, mit nem ismernek még), és a "Köd" panelen ki-be kapcsolhatja, **mindent felfedhet** vagy **törölheti a felderítést**. Fontos: a köd a képet a kliensben takarja, vagyis aki tudatosan megkeresi a kép URL-jét, a teljes térképet megnézheti – baráti asztalhoz ez elég, versenyszerű titkoláshoz nem.

A szkript a futó szerver ugyanazon API-ján át dolgozik (mint egy valódi DM és játékosok), újrafuttatva nem duplikál; a `-- --update` a kaland-modul szövegeit írja újra. A fiókok közös jelszava a `DEMO_PASSWORD` környezeti változó (alapból `User1234`, a README-ben és a kódban nyilvános; egy korábbi demó jelszóval létező fiók jelszavát a szkript átállítja), ezért **éles szerveren ne futtasd**. Fiókok: `Tirion_DM` (a kaland DM-je), `Jaina_P`, `Thrall_P`, `Selene_P`, `Valeera_P` (játékosok).

## Szabályforrás (5e.tools / WoW) – a következő lépések

- `shared/src/rulesets.ts` a szabálymodul-interfész. Jelenleg csak az alap 5e állapotok vannak benne; a `dnd5e-wow` ugyanezeket használja.
- A 5e.tools adatai JSON-ban vannak (fajok, osztályok, varázslatok, bestiary, itemek). Terv: **importer script**, amely a saját, letöltött 5etools JSON-jaidat alakítja a platform moduljaivá, így nem a repóba másolt szöveg a forrás. A WoW tartalom homebrew, a licencét/forrását érdemes külön ellenőrizni, mielőtt bárhol megosztod.
- Elkészült modulok: fiókok, harci térkép, karakter (varázslóval), bestiary, kaland, világtérkép, tárgy-katalógus. Még hátra van: több szabályrendszer (Shadowrun…), alosztályok és varázslatok az importerben, az alap D&D 5e (XPHB) faj/osztály importja (`--source WoW,XPHB`), Discord integráció (pl. kezdeményezés/kulcs link bot).
- Perzisztencia: most JSON fájl; ha a modulok nőnek, SQLite/Postgres.
- Hitelesítés: a szerepkör a fiókból jön (tulajdonos = DM, tag = játékos), a böngészőben csak a munkamenet-token van; a szerver csak a hash-ét tárolja. E-mail nincs, ezért **elfelejtett jelszót az üzemeltető állít vissza** (új jelszó hash-t kell a `DATA_DIR/accounts.json`-ba írni, vagy új fiókot csinálni).
- A fiókok és karakterek a `DATA_DIR/accounts.json` és `characters.json` fájlokban vannak (Dockerben a `rpg-data` volume), ezeket érdemes menteni. A régi (fiók előtti) szobákat a főoldal „Régi szobáid átvétele” része viszi át a fiókba, amíg a böngészőben megvan a régi DM kulcs.
