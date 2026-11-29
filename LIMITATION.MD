# Ismert korlátok

A platform jelenlegi korlátai és szándékos egyszerűsítései, témánként. Ha egy pont megszűnik, innen törölni kell.

## Varázslatok és területek

- A varázslatok osztálylistája nincs szűrve: a játékos bármelyik felvett varázslatot kasztolhatja, a katalógus nem ellenőrzi, hogy az osztálya tudja-e.
- A hex-rácson a kocka és a kúp közelítés (a kúp félszöge ~27°, a kocka hexa-korongként közelít). A ferde vonal kissé szaggatott lehet.
- A falak és a fedezék nem állítják meg a sablont, a hatásterület nem néz látóvonalat. A sablonban álló rejtett vagy ködben lévő lényt is eltalálja (ez szándékos).
- A Magic Missile egy lövés, nem három külön dart.
- A koncentrációs mentő automatikus (DC 10 vagy a sebzés fele), nem kérdezi meg a játékost.
- A mellékhatásokat (lökés, terep-hatás) nem kezeli, csak a sebzést, a gyógyítást, az állapotot és a koncentrációt.
- A tartós zóna csak sebez (mentő + sebzés), az állapotot, a lökést és a terep-hatást (nehéz terep, takarás) nem kezeli; a hosszú, 10 perces varázslat 99 körre vágott; a zónát a kasztoló a koncentráció feladásával szünteti meg (külön gomb nincs).
- A varázslat-leírások angolul maradnak, csak a felület magyar.

## Harc és cselekvés

- A Multiattack és az Extra Attack nincs automatikus folyamatként összekötve: a támadásokat egyenként indítod, a panel csak számolja a maradékot.
- A lehetőségi támadás csak 5 láb hatókörre figyel (a hosszú fegyver 10 láb hatókörét nem veszi figyelembe), és csak közelharci támadás lehet; a Sentinel és a Polearm Master típusú kivételek nincsenek.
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

## Jelenetek és térképek

- Minden **📋 Mentés jelenetként** kattintás új jelenetet hoz létre (ugyanabból a pályából többet is), a meglévőt a jelenet „Felülírás a mostanival” gombja frissíti.
- Az elmentett pálya az ellenfeleket tele életerővel, kezdeményezés és állapotok nélkül menti; a hősök állapota nem része.
- Az ajtó állapota (zárt / nyitott) a terep része, így a mentett állapotban marad.

## Moduláris keret (HexaRPG)

- A szabály-motor és a szabály-UI már cserélhető (`RulesEngine`, `registerRulesUi`, karakterlap- és varázsló-slot, `rollInitiative`-horog), de a közös típusok még 5e alakúak: a `Token` típusban vannak a halálmentők, akció-pontok és varázshelyek mezői, a `Character` 5e mezői (képesség, osztály, faj, szint) és a `MonsterDef` / `ItemDef` is. Más rendszer a `token.ext` / `character.ext` zsákot használja, vagy ezeket a mezőket hagyja alapértéken.
- A `dicepool` demó rendszernek nincs lexikona (nincs bestiary, tárgy): a tokeneket kézzel kell a pályára tenni, a számaikat a DM a panelen állítja.
- A bestiary és a tárgyak szerkesztője (CatalogEditor) még 5e statblockot szerkeszt.
- Kód-modul csak a repóból jöhet (a `DATA_DIR`-be telepítés szándékosan tiltott); csak-adat csomag (világ, lexikon) telepítése még nincs.
- Mindkét preset az Azeroth világban játszik (a régi viselkedés), nincs általános világ.
- Világot a szoba létrehozásakor lehet választani, de csak akkor látszik a választó, ha a szabályrendszernek több világa van (most csak az Azeroth van).

## Legnagyobb hatású következő lépések

1. (kész: Multiattack, lehetőségi támadás, tartós területek)
