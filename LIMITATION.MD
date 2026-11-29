# Ismert korlátok

A platform jelenlegi korlátai és szándékos egyszerűsítései, témánként. Ha egy pont megszűnik, innen törölni kell.

## Varázslatok és területek

- A varázslatok osztálylistája nincs szűrve: a játékos bármelyik felvett varázslatot kasztolhatja, a katalógus nem ellenőrzi, hogy az osztálya tudja-e.
- A hex-rácson a kocka és a kúp közelítés (a kúp félszöge ~27°, a kocka hexa-korongként közelít). A ferde vonal kissé szaggatott lehet.
- A falak és a fedezék nem állítják meg a sablont, a hatásterület nem néz látóvonalat. A sablonban álló rejtett vagy ködben lévő lényt is eltalálja (ez szándékos).
- A Magic Missile egy lövés, nem három külön dart.
- A koncentrációs mentő automatikus (DC 10 vagy a sebzés fele), nem kérdezi meg a játékost.
- A mellékhatásokat (lökés, terep-hatás) nem kezeli, csak a sebzést, a gyógyítást, az állapotot és a koncentrációt.
- A tartós területek (Spirit Guardians, Moonbeam) egyszer találnak, nem követik a köröket és nem sebeznek minden kör elején.
- A varázslat-leírások angolul maradnak, csak a felület magyar.

## Harc és cselekvés

- A Multiattack és az Extra Attack nincs automatikus folyamatként összekötve: a támadásokat egyenként indítod, a panel csak számolja a maradékot.
- A lehetőségi támadást (opportunity attack) a játék csak figyelmeztetésként jelzi, nem indítja el.
- Az állapotok időzítője kör-számlálós, a „kör vége / kör eleje” finom szabályok nincsenek.

## Kockák és hitelesség

- A 3D kockákat a dobó böngészője jelenti, a szerver csak a tartományt és a darabszámot ellenőrzi. Egy csaló kliens tehát választhat értéket a tartományon belül.
- Rossz darabszámnál a szerver maga dob, hibás tartománynál hibát ad.

## Adat, import, jogok

- A harci és világtérképek, a háttérképek és a portrék harmadik fél művei: csak helyben maradnak, a Git nem követi őket.
- A WoW-tartalom homebrew, a licencét érdemes külön ellenőrizni, mielőtt bárhol megosztod.
- A demó jelszava nyilvános (`User1234`), ezért a seedet éles szerveren soha nem szabad futtatni.
- A demó karakterek varázslatait csak a még könyv nélküli hősök kapják meg, a meglévőket nem frissíti.

## Technikai

- Az állapot JSON-fájlokban él, minden módosítás teljes pillanatképet küld WebSocketen. Nagy pályán (150×150) ez drága lehet.
- Docker alatt Windowson a fájlfigyelés polling-gal megy.
- A 3D kockák motorja (Babylon + Ammo) nehéz, az első dobásnál tölt be.
- A tesztszobákban maradt próbaadat: a „Teszt” és „Bench 150” szobák tokenjei, és Tirion_DM játékosként beült a 4EXDGU szobába.

## Moduláris keret (HexaRPG)

- A szabály-motor és a szabály-UI már cserélhető (`RulesEngine`, `registerRulesUi`), de az adatmodell még 5e: a `Token` típusban vannak a halálmentők, akció-pontok és varázshelyek mezői, a `Character` (képesség, osztály, faj, szint), a `MonsterDef` és az `ItemDef` 5e alakú. Más rendszer vagy ezeket használja újra, vagy (később) a `token.ext` / `character.ext` mezőket kapja.
- A karakterlap és a karakterlétrehozó nem szabály-függő: nincs rájuk UI-slot, a lap mindig az 5e lap.
- A kezdeményezés-dobás a magban van (`d<kocka> + bónusz`); egy kockakészlet-alapú rendszernek (Shadowrun) ehhez külön horog kell.
- Kód-modul csak a repóból jöhet (a `DATA_DIR`-be telepítés szándékosan tiltott); csak-adat csomag (világ, lexikon) telepítése még nincs.
- Mindkét preset az Azeroth világban játszik (a régi viselkedés), nincs általános világ.
- A szoba létrehozásakor a felület még a régi szabálykönyv-választót mutatja (a preset), világot nem lehet külön választani.

## Legnagyobb hatású következő lépések

1. A tartós területek körönkénti sebzése.
2. A Multiattack / Extra Attack automatikus folyamata.
3. A lehetőségi támadás tényleges lebonyolítása.
