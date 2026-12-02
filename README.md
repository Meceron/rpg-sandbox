# Hexa RPG – DnD / WoW asztal

Hobbi RPG platform baráti asztalhoz: hexa harctér, karakterlapok, bestiary, kalandok és világtérkép a böngészőben. A beszélgetés Discordon megy.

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

`npm test` · `npm run test:client` · `npm run test:e2e` · `npm run test:browser` · `npm run typecheck` · `npm run lint`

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
| [LIMITATION.MD](LIMITATION.MD) | Ismert korlátok |

## Jogok

Az importált szabályszövegek, térképek és téma-képek harmadik fél művei: csak saját gépen maradnak, nincsenek a repóban, ne oszd meg őket.
