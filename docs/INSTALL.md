# Telepítés: keretrendszer, főadmin, zipek

[← README](../README.md)

A **HexaRPG** telepíthető **játékrendszer nélkül**: egy Docker-példány, ami csak a keretrendszert tartalmazza, és egy **főadmint**, aki a világot és a szabályokat **zipből** telepíti (pl. `wow-dnd-5e-world.zip` és `wow-dnd-5e-rules.zip`, vagy bármilyen más világ).

**Egy paranccsal (script):** a kész image-et (`ghcr.io/meceron/rpg-sandbox:latest`, a CI minden zöld `main` után publikálja) tölti le, a forráskód nem kell hozzá.

```powershell
.\scripts\install.ps1                                   # Windows (PowerShell): rákérdez a főadmin nevére és jelszavára
.\scripts\install.ps1 -Dir C:\hexarpg -Admin Mester -GeneratePassword -Port 8080
```

```bash
./scripts/install.sh                                    # Linux / macOS / Git Bash
./scripts/install.sh --dir ~/hexarpg --admin Mester --generate-password --port 8080
```

A script megnézi a Dockert, megírja a `docker-compose.yml`-t és a `.env`-et a telepítési mappába (alapból `./hexarpg`), elindítja a szervert, megvárja, és **ellenőrzi, hogy a főadmin be tud lépni**; utána a jelszót **kiveszi a `.env`-ből** (a szervernek az admin létrejötte után nincs rá szüksége). Jelszó nélkül rákérdez (üresen hagyva generál egyet, és egyszer kiírja). **Újrafuttatva frissít**: új image-et tölt, újraindít, az adat a `rpg-data` kötetben megmarad. Segítség: `Get-Help .\scripts\install.ps1 -Full` / `./scripts/install.sh --help`.

**Forrásból** (ha az image-et te építed):

```powershell
copy .env.example .env     # töltsd ki: ADMIN_USERNAME, ADMIN_PASSWORD
docker compose -f docker-compose.prod.yml up --build -d     # -> http://localhost:3001 (HEXA_PORT-tal más port)
```

## Főadmin és felhasználók

**Főadmin:** az `ADMIN_USERNAME` / `ADMIN_PASSWORD` az **első indításkor** létrehozza a fiókot, és **admin** szerepet ad neki; az adat a `rpg-data` kötetben él, újraindításkor nem változik semmi (egy már létező fiók **jelszavát nem írja át**, a változók elhagyása után az admin szerep megmarad). A jelszó legalább 8 karakter. Ugyanez parancssorból: `docker compose exec app npm run roles -w server -- grant <név> admin`.

**Felhasználókezelés (admin, 👥 Felhasználók oldal, `/admin/users`; a főoldal „… fiókja” menüjéből):** **fiók létrehozása** (név, jelszó megadva vagy a szerver által generálva és egyszer megmutatva, nem kötelező e-mail cím, induló szerepek; a regisztrációs űrlap korlátja nélkül), a fiókok listája (e-mail, kalandok és karakterek száma, szerepek), **szerepadás** és **fióktörlés**. A többi: **jelszó-visszaállítás** (🔑: a script új, véletlen jelszót generál, egyszer mutatja meg, és a fiók minden munkamenete megszűnik), **fiók törlése** (🗑: a karaktereit és a kalandokbeli helyét viszi; ha a fiók kalandot vezet, csak a kalandokkal együtt, az admin külön megerősítésével), és **💾 adatbázis-mentés letöltése** (egy `.sqlite` fájl: fiókok, karakterek, kalandok, atlaszok, szerepek; a képek nincsenek benne). Visszaállítás: a szerver leállítva a fájl az adatmappa `hexa.db` helyére. A felhasználó a „… fiókja” menü **Fiók adatai** pontjában maga is **jelszót változtat** (a régit kéri; a többi eszközén kilép) és **törli a fiókját** (jelszó + a név beírása; ha kalandot vezet, előbb azokat kell törölnie). Az utolsó admin nem törölhető.

**Az admin** mindent tud, amit a világszerkesztő (🌍 Világszerkesztő → **📦 Csomagok**: zip telepítése, frissítése, kivitele, törlése), és a **👥 Felhasználók** oldalon **szerepet ad** másoknak (🌍 Világszerkesztő vagy 👑 Admin). A szerep azonnal érvényes. Az **utolsó admint nem lehet levenni**. A DM-jog nem szerep: mindenki a saját kalandjának DM-je.

## Mit telepíts zipből

🌍 Világszerkesztő → **📦 Csomagok**, három al-fülön: **📚 Szabálykönyvek**, **🌍 Világok**, **🎨 Témák**. Egy telepített csomag újabb verzióját a **⬆ Frissítés** gomb tölti be; több zip egyszerre is kijelölhető (a már telepítettek frissülnek).

| Zip | Mi van benne | Hogyan készül (a saját gépen) |
| --- | --- | --- |
| `dnd5e-2014-phb`, `dnd5e-2024-phb` | fajok, osztályok, hátterek, feat-ek, varázslatok, tárgyak | `npm run pack:build-books -w server` |
| `dnd5e-2014-dmg`, `dnd5e-2024-dmg` | mágikus tárgyak | ugyanaz |
| `dnd5e-2014-xge`, `dnd5e-2014-tce` | további varázslatok, tárgyak, feat-ek | ugyanaz |
| `dnd5e-2014-mm`, `dnd5e-2024-xmm`, `dnd5e-2024-srd52`, `dnd5e-2014-vgm`… | bestiary-könyvek: szörnyek | `npm run import:bestiary -w server`, majd `npm run pack:build-books -w server -- --bestiary` |
| `wow-dnd-5e-world`, `wow-dnd-5e-rules` | az Azeroth atlasz, illetve a WoW fajok, osztályok, szörnyek | `npm run pack:build -w server` |
| `theme-warcraft` | a „Warcraft portál” téma képei | `node scripts/build-theme-zip.mjs` |

A zipek **harmadik fél anyagát** tartalmazzák: maradjanak nálad, ne kerüljenek a gitbe.

### Szabálykönyv-zipek

`pack:build-books` a `DATA_DIR/pack-build` mappába ír, könyvenként egy csomagot (forráskódok: `PHB14`, `PHB24`, `DMG14`, `DMG24`, `XGE14`, `TCE14`, a bestiary-könyveknél a könyv kódja és a kiadás: `MM14`, `MM24` = a 2025-ös Monster Manual, `VGM14`, `MPMM14`…, az SRD-é `SRD52`); előtte az importok kellenek ([IMPORT.md](IMPORT.md)). Opciók: `-- --books PHB,XPHB --version 1.1 --author "Név" --out /data/pack-build`; `-- --bestiary`: csak a bestiary-könyvek. A 2014-es könyvek a 2014-es, a 2024-es (és későbbi) könyvek a 2024-es szabálykönyv alatt jelennek meg. Egy szerverre legfeljebb 50 csomag telepíthető: csak azokat a bestiary-könyveket tedd fel, amelyekkel játszotok.

**Telepítés bejelentkezés nélkül** (a kezelő a szerveren): `docker compose cp ./data/pack-build/. server:/tmp/packs`, majd `docker compose exec server npm run pack:install -w server -- /tmp/packs/dnd5e-2014-phb.zip ...` (`--update`: a telepített lexikont cseréli), végül `docker compose restart server`. A fejlesztői példányon, ahol a 2024-es PHB az 5e.tools importból is megvan, a `dnd5e-2024-phb` ugyanazokat a varázslatokat másodszor hozza; ott hagyd ki.

### WoW világ és szabályok

`pack:build` opciói: `-- --author "Név" --version 1.1 --out /data/pack-build --world azeroth --ruleset dnd5e-wow`. A script a kész zipeket visszaolvassa a telepítő kódjával. Kimásolás: `docker cp dnd-wow-server-1:/data/pack-build/wow-dnd-5e-world.zip .`.

### Téma-képek

A „Warcraft portál” téma képei nincsenek a repóban és a Docker image-ben (harmadik fél művei), ezért egy friss szerveren a téma csupasz. A saját gépen: `node scripts/build-theme-zip.mjs` → `data/pack-build/theme-warcraft.zip`; a szerveren: 🌍 Világszerkesztő → 📦 Csomagok → **🎨 Témák** fül. Csak kép lehet benne, csak a téma által ismert fájlnevekkel; a `DATA_DIR/theme-assets` mappába kerül. (A fejlesztői példányon a Vite a saját `client/public/theme-assets` mappáját adja.)

## Profil és szabálykönyvek a keretrendszerben

A Docker image `HEXA_PROFILE=framework` profillal indul: nincs benne WoW-adat és importált könyv, a világ az „Üres homokozó”. A kínált szabálykönyvek a telepített csomagokból dolgoznak: **D&D 5e** (minden, amit másik preset nem tart magáénak), **2014 szabályok**, **2024 szabályok**, **D&D 5e – World of Warcraft** (a `wow-…` csomagok). A világ zip a „Világ” listán jelenik meg; a világ saját könyveit a **📚 Szabályok** fülön lehet megadni ([WORLD.md](WORLD.md)). A fejlesztői példány `full` profillal, minden modullal fut.

Az admin-folyamatot a `npm run test:e2e` **install.e2e.ts**-e járja végig egy valódi szerveren.
