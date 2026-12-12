# Hexa RPG – DnD / WoW asztal

> **Kísérleti projekt AI-fejlesztési benchmarkinghoz.** A cél annak a kipróbálása és mérése, meddig jut el egy AI kódoló asszisztens egy valódi, sokrétű alkalmazás folyamatos fejlesztésében. Nem kiadott termék, támogatás és stabilitási garancia nélkül.

A tesztfeladat egy hobbi RPG platform baráti asztalhoz: hexa harctér, karakterlapok, bestiary, kalandok és világtérkép a böngészőben. A beszélgetés Discordon megy.

## A kísérlet

- **Fejlesztés:** AI-val, Claude Code-ban. A 2026-12-11-ig készült 309 commit mindegyike `Co-Authored-By: Claude Sonnet 5.5` jelölést visel.
- **Állapot (2026-12-11):** két hét alatt (első commit: 2026-11-27) kb. 67 ezer sor TypeScript / JavaScript / CSS a tesztekkel együtt, 104 tesztfájl.
- **Mérce:** a CI minden pushra és pull requestre típusellenőrzést, lintet, formázásellenőrzést, egység-, kliens-, végpontok közötti és böngészős teszteket, majd buildet futtat ([ci.yml](.github/workflows/ci.yml)).
- **Napló:** a fejlesztés menete a git historyban követhető vissza; a hiányosságok a [LIMITATION.MD](LIMITATION.MD) fájlban vannak.

A fenti számok pillanatképek, nem frissülnek maguktól.

## TL;DR

- **Mit tud:** D&D 5e (2014, 2024, WoW) karakterek faji, osztály-, háttér- és feat-adatokkal; valós idejű harc a szerver szabályaival; több szabálykönyvből összerakott világok.
- **Üres keretrendszer:** a Docker image nem tartalmaz játékrendszert. A világot, a szabálykönyveket és a téma képeit az admin **zipből** telepíti.
- **Technika:** TypeScript, Express + WebSocket, React + Vite, SQLite. A szerver a hiteles állapot.

## Indítás

Fejlesztés (Docker):

```powershell
docker compose up --build
```

Megnyitás: http://localhost:5173 (API: :3001).

Docker nélkül (Node 20+):

```powershell
npm install
```

```powershell
npm run dev
```

Éles telepítés kész image-ből: [docs/INSTALL.md](docs/INSTALL.md) (`scripts/install.ps1` / `scripts/install.sh`).

## Ellenőrzés

`npm test` · `npm run test:client` · `npm run test:e2e` · `npm run test:browser` · `npm run typecheck` · `npm run lint` · `npm run format:check`

## Dokumentáció

| Fájl | Mi van benne |
| --- | --- |
| [docs/FEATURES.md](docs/FEATURES.md) | Funkciók részletesen: fiókok, harc, karakter, varázslatok, kaland, térképek |
| [docs/INSTALL.md](docs/INSTALL.md) | Tiszta telepítés, főadmin, felhasználók, zipek (csomagok, világok, téma-képek) |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Futtatási módok, adatbázis, mentés, biztonság, build-jelzés |
| [docs/IMPORT.md](docs/IMPORT.md) | Szabályadatok importálása (5e.tools, wikik, WC5E) |
| [docs/WORLD.md](docs/WORLD.md) | Világszerkesztő, atlasz, demó kampány, játék a térképen |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Felépítés, modulok, végpontok közötti teszt |
| [docs/MODULES.md](docs/MODULES.md) | Új szabályrendszer, világ vagy lexikon írása |
| [docs/PACKS.md](docs/PACKS.md) | A zip csomagok formátuma |
| [docs/MAPGEN.md](docs/MAPGEN.md) | Térképgenerátor: biomok, működés, új biom hozzáadása |
| [LIMITATION.MD](LIMITATION.MD) | Ismert korlátok |

## Jogok

Az importált szabályszövegek, térképek és téma-képek harmadik fél művei: csak saját gépen maradnak, nincsenek a repóban, ne oszd meg őket.
