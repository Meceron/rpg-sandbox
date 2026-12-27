# Futtatás, adatbázis, biztonság

[← README](../README.md)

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

Tesztek és ellenőrzés: `npm test` (szerver és megosztott), `npm run test:client` (kliens, vitest), `npm run typecheck`, `npm run lint` (ESLint), `npm run format` / `npm run format:check` (Prettier), `npm run test:e2e` (végigjátszás egy valódi szerveren, [DEVELOPMENT.md](DEVELOPMENT.md)), `npm run test:browser` (**Playwright**: valódi böngésző egy valódi szerver ellen; helyben a saját Chrome-odat használja, előtte megépíti a klienst). Végpontok közötti füst-teszt futó szerverre: `$env:BASE='http://localhost:3001'; npx tsx server/test/smoke.ts`

## Adatbázis

A fiókok (és munkameneteik), a karakterek és a kalandok egyetlen **SQLite** fájlban élnek (`DATA_DIR/hexa.db`, `better-sqlite3`, WAL módban): a szerverben fut, nincs külön szolgáltatás, az írás tranzakciós (egy összeomlás nem hagy félkész mentést), és egy fájlt kell menteni. Táblák: `users`, `sessions` (a token hash-e, törlődik a fiókkal), `characters` (oszlopok: gazda, szabálykönyv, név + a lap JSON-ban), `rooms` (oszlopok: kód, gazda, név, szabálykönyv, világ, időbélyegek + a teljes állapot JSON-ban), `meta`, `portraits` (a karakterképek) és az atlasz, a katalógus-szerkesztések, a szerepek táblái. A sémát `PRAGMA user_version` verziózza (`server/src/db.ts`: a kiadott lépést sosem szerkesztjük, újat adunk hozzá).

A játéklogika a szobákat memóriában tartja, és egy pillanattal a változás után menti a sorukat (a forgalmas asztal változásai egy írás). **A kaland állapota részekre van bontva** (`server/src/roomparts.ts`, tábla `room_parts`, egy sor egy rész): törzs (`core`: kód, név, szabálykönyv, világ, gazda, játékosok, kitiltottak, atlasz-hely, és minden, amit más rész nem visz), kaland és útinapló (`adventure`), térképek (`world`), rács (`grid`), terep (`terrain`, a nagy pályán a legnagyobb és legritkábban változó rész), köd (`fog`), tokenek és harc és zónák (`tokens`), napló és kockák (`log`). A tároló minden mentésnél a részek szövegét összeveti az utoljára írttal, és csak a megváltozottat írja, egy tranzakcióban; egy token mozgatása így nem írja újra a 17 KB-os terepet, a jelenetek szerkesztése csak a `adventure` részt. A régi, egyben tárolt szobákat a 3. migráció vágja szét induláskor (az élő adaton ellenőrizve), az egyben maradt vagy JSON-ból importált sort a tároló továbbra is beolvassa, és az első mentés részekre teszi. A karaktereket azonnal írja és memóriában is tartja. **Átállás:** az első indításkor, ha a mellette lévő JSON-fájlok (`accounts.json`, `characters.json`, `rooms/*.json`) léteznek, a szerver egyszer átveszi őket (egy jelző a `meta` táblában, a hibás fájl kimarad), és a fájlokat **érintetlenül hagyja** az átvétel pillanatának mentéseként; később nem olvassa őket. Ugyanígy, egyszer (második jelző) átkerül az atlasz (`atlas.json`, `worlds/*/atlas.json`: egy sor egy térkép), a világkatalógus-szerkesztések (`world-catalog.json`) és a szerepek (`roles.json`) is az adatbázisba; csak a képek maradnak fájlok. A Docker-képek `node:22-slim` alapúak (az SQLite natív modul ehhez kap előre fordított változatot).

## Biztonság és üzemeltetés

- **Sebesség-korlátok** (`server/src/ratelimit.ts`, token bucket): minden `/api` hívás IP-nként 240-es löketet (`API_BURST`) és 12/mp-et kap; a regisztráció 10-et, utána óránként 10-et (`SIGNUP_BURST`); a szobakód-keresés és a csatlakozás 20-at (`LOOKUP_BURST`), utána percenként 20-at; új kaland felhasználónként óránként 10; egy WebSocket-kapcsolat 40-es löketet és 20 üzenet/mp-et. Fiókból legfeljebb `MAX_ACCOUNTS` (alapból 1000), egy felhasználó legfeljebb 25 kalandot vezethet.
- **Reverse proxy mögött** (Caddy, Traefik, Cloudflare Tunnel) állítsd be a `TRUST_PROXY` környezeti változót (pl. `1`: egy proxy), különben minden felhasználó ugyanazt az IP-t kapja, és a belépés- és a sebesség-korlát közös lesz. Proxy nélkül ne állítsd be.
- **Szobakód:** 8 karakter (31^8 lehetőség, modulo-torzítás nélküli kisorsolás), a `GET /api/rooms/:code` már bejelentkezést kér és korlátozott; a régi, 6 karakteres kódok érvényesek maradnak.
- **WebSocket-jegy:** a szoba WebSocketje már nem a munkamenet-tokent viszi az URL-ben: a kliens előbb kér egy jegyet (`POST /api/rooms/:code/ws-ticket`, bejelentkezéssel és a szobához tartozással), és a `/ws?code=…&ticket=…` címet használja. A jegy véletlen, egyszer használatos, egy szobára szól és 30 másodpercig él.
- **Képkulcs:** a képek címében (a `<img>` nem küldhet fejlécet) sem a munkamenet-token utazik: a kliens bejelentkezés után kér egy **aláírt, lejáró képkulcsot** (`POST /api/auth/image-key`, `client/src/imageKey.ts`), és a képeket `?k=<kulcs>` címen kéri. A kulcs `<munkamenet-azonosító-előtag>.<lejárat>.<HMAC>` alakú (a titkot a szerver egyszer készíti és az adatbázis `meta` táblájában tartja): csak képeket nyit meg (a szerver a kulcsot csak a kép-útvonalakon fogadja el, minden más útvonal csak a fejlécet), a munkamenettel együtt megszűnik (kijelentkezés, lejárat), és egy-két órán belül magától lejár. Egy órán át ugyanaz a kulcs adódik, így a címek és a böngésző gyorsítótára nem változnak folyton; a kliens húsz percenként megújítja. A munkamenet-token a címekben, naplókban, előzményekben, másolt linkekben így sehol nincs.
- **Képméret-korlát:** a feltöltött kép mérete pixelben is korlátos (egy oldal legfeljebb 12 000 px, összesen 50 megapixel), a fejlécből kiolvasva dekódolás nélkül: egy pár KB-os, kitömörítve óriási PNG („decompression bomb”) nem dönti össze a böngészőt. Az olvashatatlan fejlécű képet a szerver elutasítja.
- **Biztonsági fejlécek:** szigorú tartalom-biztonsági szabályzat (csak a saját scriptek és a 3D kockák WASM-ja futhat, beágyazás tiltva), `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` (a tokenek URL-ben is utaznak), HSTS HTTPS-en. Az éles buildet a szabályzat mellett végigpróbáltam: a 3D kocka motorja (munkaszál, WASM) hibátlanul indul.

**Melyik build fut.** Minden oldal alján (belépés, főoldal, felhasználók) egy halk sor mondja meg: `Build: 2026. 12. 01. 19:40 · 0957e09`, a rövid hash a GitHub-commitra mutat. A CI a képépítésnek `GIT_SHA`, `BUILD_TIME` és `GIT_REPO` build-argumentumot ad, a `Dockerfile` ezeket `HEXA_BUILD_SHA`, `HEXA_BUILD_TIME`, `HEXA_BUILD_REPO` környezeti változóvá teszi, és a nyilvános `GET /api/version` adja át a kliensnek (a hash-t, az időt és az `owner/name` alakot a szerver ellenőrzi, a rosszat eldobja). Kézzel épített képnél (`docker build .`) nincs build-adat, ott a sor azt mondja, hogy fejlesztői példány, és mikor indult el. Az idő az olvasó időzónájában jelenik meg; az egérrel fölé víve a teljes hash és a profil látszik.

**Éles futtatás és mentés.** A produkciós kép (`docker compose -f docker-compose.prod.yml up --build -d`) kétlépcsős: az első lépcső építi a klienst, a második csak a futáshoz kellő csomagokat tartalmazza (nincs vite és tesztkészlet), nem rootként (`node` felhasználó) fut, és `HEALTHCHECK`-je az `/api/health`-et nézi. A szerver és a modulok TypeScriptje a `tsx`-szel fut indulásnál (futásidejű függőség), így egy modul build nélkül hozhat `engine.ts`-t. A CI (`.github/workflows/ci.yml`) minden pushnál lefuttatja a típusellenőrzést, a teszteket, a klienst építi és a Docker-képet.

A szerver **dátumozott biztonsági mentést** készít a `DATA_DIR/backups/ÉÉÉÉ-HH-NN-ÓÓPP` mappába: induláskor (ha a legújabb egy napnál régebbi), aztán hatóránként ellenőrizve; az adatbázis egy következetes pillanatképe (`VACUUM INTO`, futás közben is biztonságos), a szerepek, a világkatalógus és az atlaszok dokumentumai kerülnek bele (a képek csak `BACKUP_IMAGES=1`-gyel; adatbázis nélküli, régi mappánál a szobák, fiókok és karakterek JSON-ja). Beállítás: `BACKUP_KEEP` (alapból 7 mappa marad), `BACKUP_IMAGES`, `BACKUP_DISABLED=1`. Kézzel: `docker compose exec server npm run backup -w server` (`-- --images` a képekkel). **Visszaállítás:** állítsd le a szervert, másold a kívánt dátumozott mappa tartalmát a `DATA_DIR` gyökerébe (a `hexa.db` felülírja az adatbázist; töröld mellőle a `hexa.db-wal` és `hexa.db-shm` fájlt), indítsd újra. A mentés ugyanabban a kötetben van, ezért **gépszintű védelemhez másold ki a `backups/` mappát** máshová is (pl. `docker cp` vagy a kötet mentése).
