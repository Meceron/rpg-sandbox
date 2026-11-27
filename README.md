# Hexa RPG – DnD / WoW asztal

Hobbi RPG platform baráti asztalhoz. A beszélgetés Discordon megy, ez a felület a **hexa harci térkép** (DM + játékos nézet), később a világtérkép, a szabály-, kaland- és karakter-modulok.

## Állapot (v0.2 – harci térkép, karakter, bestiary, kaland, világtérkép)

- Szoba létrehozás (DM) / csatlakozás kóddal vagy meghívó linkkel (játékosok)
- Hexa pálya (állítható méret), terep festés: padló, nehéz terep (×2), víz (×2), fal (blokkol)
- Tokenek: HP / AC / sebesség / állapotok, rejtett tokenek (a játékos nem látja), NPC statok elrejtve a játékosok elől
- Kezdeményezés (d20 + bónusz), kör- és körsorrend kezelés
- Mozgás: kattintás a tokenre, majd üres mezőre. A játékos csak a saját körében és a sebességén belül mozoghat, a DM bármit
- Távolság mérés (mező / láb), elérhető mezők kiemelése
- Kockadobás napló (`2d6+3`, előny `2d20kh1`, hátrány `2d20kl1`)
- **Karakterlap** (📜 gomb a fejlécben): faj, osztály, szint/XP, képességek (standard tömb gomb), mentők, 18 képzettség (jártasság + szakértelem), felszerelés (páncél/pajzs számolja az AC-t), HP/AC/sebesség/kezdeményezés automatikusan számolva, osztály- és fajtulajdonságok szint szerint. A „Token a pályára” gomb létrehozza vagy frissíti a harci tokent a lap értékeiből (az aktuális HP megmarad). A játékos csak a saját lapjait látja, a DM mindet
- **Bestiary** (👹 gomb, csak a DM-nek): keresés név, CR és típus szerint, teljes statblokk (statok, védelmek, tulajdonságok, akciók, legendás akciók), „A pályára” gomb darabszámmal, rejtett és HP-dobás opcióval. A kitett tokenek számozódnak (Goblin 1, 2…), típus szerint színezettek, és a token panelen a DM látja a statblokkot. A játékos nem tudja meg, melyik szörny van a token mögött
- **Kaland modul** (📖 gomb, DM): előtörténet és jelenetek (történet-jegyzet, felolvasandó szöveg, nyomok, ellenfelek a bestiaryból, zsákmány), aktív jelenet és kész-jelölő. Egy gombbal: a felolvasott szöveg vagy egy nyom **megosztása** a játékosokkal, a jelenet **ellenfeleinek kitétele** a pályára, a zsákmány **odaadása** egy karakternek (bekerül a karakterlap felszerelésébe). A játékosok csak az **útinaplót** látják, abban azt, amit a DM megosztott; a kaland többi része nem jut el hozzájuk
- **Világtérkép** (🗺 gomb): a DM feltölt térképképeket (PNG, JPG, GIF, WebP, max 8 MB), pineket tesz rájuk (kattintás + húzás; 9 fajta: város, vár, dungeon, veszély…), mindegyiknek van cím, nyilvános szöveg (a játékosoknak) és titkos DM jegyzet, opcionálisan kaland-jelenet hivatkozás. A térkép **megosztás** után nyitható meg a játékosoknak, a pin **felfedés** után látszik náluk (csak cím és nyilvános szöveg). A „✨ Mutasd az asztalnak” az egész asztal elé teszi a térképet: a játékosoknál kiemelődik a 🗺 gomb. Nagyítás csúszkával. A képek a `DATA_DIR/uploads` mappában vannak (reverse proxy mögött a kérés-méret korlát legyen ≥ 8 MB)
- **Tárgy-katalógus** (🎒 „Katalógusból” gomb a karakterlap felszerelésénél és a kaland zsákmányánál): 281 tárgy (2024-es alapfelszerelés + a WoW tárgyai), keresés névre, kategóriára és ritkaságra, részletes adatlap (ár, súly, AC, sebzés, tulajdonságok, hangolás, leírás). Páncél és pajzs az AC-t is magával hozza. A játékos csak a hétköznapi tárgyak közül választhat, a mágikus tárgy a DM jutalma. Az importer `--items WoW,XPHB` kapcsolóval állítható
- Szabályadat-katalógus: `DATA_DIR/catalog/*.json` (az importer ide ír); ha még nincs import, egy beépített mini katalógus a tartalék
- **5e.tools importer** (nyilvános GitHub-tükörből, csak saját gépre): 17 WoW faj, 13 WoW osztály (tulajdonságokkal) és 86 WoW szörny. Futtatás Dockerben: `docker compose exec server npm run import:5etools -w server` (más forrás: `-- --source WoW,XPHB`, újraletöltés: `-- --refresh`). A letöltött fájlok a `data/import-cache` mappába kerülnek, a Git nem követi. A WoW faj a 2024-es szabályokat követi, ezért nincs fix képességbónusz (az a háttérből jön, a lapon az alappontszámba írd bele)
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

## Szabályforrás (5e.tools / WoW) – a következő lépések

- `shared/src/rulesets.ts` a szabálymodul-interfész. Jelenleg csak az alap 5e állapotok vannak benne; a `dnd5e-wow` ugyanezeket használja.
- A 5e.tools adatai JSON-ban vannak (fajok, osztályok, varázslatok, bestiary, itemek). Terv: **importer script**, amely a saját, letöltött 5etools JSON-jaidat alakítja a platform moduljaivá, így nem a repóba másolt szöveg a forrás. A WoW tartalom homebrew, a licencét/forrását érdemes külön ellenőrizni, mielőtt bárhol megosztod.
- Elkészült modulok: harci térkép, karakter, bestiary, kaland, világtérkép. Még hátra van: több szabályrendszer (Shadowrun…), alosztályok és varázslatok az importerben, Discord integráció (pl. kezdeményezés/szoba link bot), tárgy-katalógus (items), fogadó/DM fiók.
- Perzisztencia: most JSON fájl; ha a modulok nőnek, SQLite/Postgres.
- Hitelesítés: a DM a böngészőjében tárolt titkos tokennel azonosítja magát. Ha törlöd a böngészőadatokat, elveszíted a DM jogot, ezért érdemes később DM-fiók vagy visszaállító kulcs.
