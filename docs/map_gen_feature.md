# Térképgenerátor: mit tud és mik a korlátai

A világszerkesztőben egy harci térképhez **kész, játszható pályát** lehet generálni: **kép + hexa-terep + belépési pont** egyszerre. A kép és a terep ugyanabból a magból (seed) készül, ezért mindig egyeznek, és minden térkép ugyanabban a stílusban néz ki. A működés és az új biom hozzáadása: [MAPGEN.md](MAPGEN.md).

## Hol van

**Világszerkesztő (főoldal): 🌍 Világszerkesztő → 🗺 Térképek → egy harci térkép → 🎲 Térkép generálása** (összecsukható panel, csak harci térképnél látszik). A beállítások után az **✔ Alkalmaz erre a térképre** gomb rakja rá az eredményt. Az előnézet a panelben azonnal frissül. Két további gomb:

- **➕ Új térkép belőle**: új harci térképet készít a panel beállításaival ugyanazon szülő alatt, az eredeti térkép változatlan marad, és az új lesz kijelölve.
- **🖌 Kép újrarajzolása a mostani terepből**: a térkép jelenlegi terepét (a kézi javításokkal, ajtókkal együtt) rajzolja újra a kiválasztott biom, stílus és seed szerint. A terep nem változik, így egy kézzel átfestett pályának is egységes kinézetet ad, bármelyik meglévő harci térképen.

## A kalandon belül is

A DM a játék közben a parancspanelen dolgozik: a **Terep** fülön festi a terepet (típusok: padló, nehéz terep, víz, fal, ajtók), ugyanitt a **Pálya, háttér** gomb nyitja a méretet és a generátort (oszlopok × sorok, a generátor ezt használja; alatta a **Háttér generálása**: biom, stílus, seed, díszek), az **Új token** pedig a **Lények** fülön van.

- **Rajzolás, majd háttér:** fess a típusokkal, állítsd be a méretet, aztán a **🖼 Háttér a festett terepből** a rács mostani terepéből (a kézi javításokkal, ajtókkal együtt) rajzol háttérképet. A terep nem változik. A kalandnak **egyetlen generált térképe van, „Generált háttér" néven**: minden rajzolás ennek a képét cseréli (újratöltés után is), így a térképek listája nem telik meg. Terep nélkül a gomb le van tiltva.
- **🎲 Új terep + háttér:** a biom beállításaiból (az „Új terep generálásának beállításai” csúszkák) új terepet és képet generál, kijelöli a csapat **belépési pontját** is. A festett terepet lecseréli, ezért rákérdez, ha van mit felülírni.
- Nincs előnézet: a háttér azonnal a pályára kerül, a terep is látszik rajta. Az „azonnali” mód megszűnt, mert egy csúszka mozdítása felülírta volna a festett terepet.
- Nagy térképnél a rajzolás pár másodpercig tart (a böngésző főszálán).

Az atlaszt a kalandból nem módosítja: az a világszerkesztő dolga. Itt nincs mentett recept és nincs „új térkép belőle” / újrarajzolás gomb; ha később finomítani akarsz, jegyezd fel a seedet, vagy készítsd a pályát a világszerkesztőben.

## Mit tud

### Biomok (nyolc darab)

| Biom | Jellemzők |
|---|---|
| 🌲 Erdő | sűrű lombkoronák tisztásokkal, aljnövényzet a fák alatt, patak két gázlóval, tavak |
| 🐸 Mocsár | sötét víz, iszapos sás, száraz fák, a szárazabb föld szigetek |
| 🌾 Mező | nyílt virágos rét, magas fű, szikla-kibúvások, patak és tavak |
| 🏜️ Sivatag | homok, dűnék (nehéz terep), vörös sziklák, kaktuszok, oázisok |
| ❄️ Havas táj | havas fenyők, mély hó (nehéz terep), jeges patak és tavak jégtáblákkal |
| 🏖️ Tengerpart | tenger a pálya egyik oldalán, homokos part csónakokkal, füves dűnék (nehéz terep), sziklák, beljebb zöld rét |
| 🕳️ Barlang | kanyargó járatok és termek tömör sziklában, föld alatti tavak, cseppkövek, kristályok |
| ⛏️ Bánya | szobák és folyosók **ajtókkal**, fatámaszok, ládák, hordók, érc, elárasztott szobák |

### Területek és épületek egy térképen

A panel előnézete fölött választható ki, mit raksz le: **tájat** (erdő, mocsár, mező, sivatag, havas táj, tengerpart, barlang, bánya) vagy **épületet**. Kattintásra a szokásos méretben, húzásra a kihúzott méretben kerül a képre; a lista soraiban levehető, az épület bejárata bármelyik oldalra tehető, és a ház, a fogadó, a bolt és a kovácsműhely L vagy U alakú, a templom kereszt alakú is lehet. A külső és a belső rész egy pályán van:

| Épület | Legkisebb méret | Mi van benne |
|---|---|---|
| 🏠 Ház | 5 × 5 | szoba tűzhellyel és asztallal, nagyobb méretnél külön háló |
| 🍺 Fogadó | 10 × 9 | ivó pulttal, hordókkal és asztalokkal, vendégszobák ajtóval |
| 🛒 Bolt | 7 × 7 | eladótér pulttal és polcokkal, raktár |
| ⚒️ Kovácsműhely | 8 × 7 | kohó (világít), üllő, köszörűkő, szerszámos asztal, fegyverállvány, széles kapu, nagyobb méretnél a kovács szobája |
| 🎪 Piac | 8 × 7 | fal nélküli kövezett tér standokkal és kúttal |
| ⛪ Templom | 7 × 9 | oltár, szőnyeg, padsorok, nagyobb méretnél oszlopok |
| 🏰 Vár | 18 × 16 | várfal kapuval, négy torony, udvar kúttal, öregtorony trónteremmel, nagyobb méretnél szállás és raktár |

- **Világszerkesztő:** a területek a recepttel együtt mentődnek, és az adatcsomagba is bekerülnek.
- **Kalandban** (a **🏘 Területek és épületek** lenyíló): a **🏘 Területek a festett terepre + háttér** gomb a rács mostani terepére rakja őket, a többi mező marad; az **🎲 Új terep + háttér** az új terepre is ráteszi. A kijelölt területeket az adott böngésző jegyzi meg.

### Beállítások

- **Biom**, **stílus**, **oszlopok / sorok** (12–100 × 10–80 hexa), **láb / mező** (alap 5), **seed**.
- **Seed:** szám vagy szöveg (pl. „Elveszett erdő"). Ugyanaz a seed + ugyanazok a beállítások = ugyanaz a térkép. A 🎲 gomb újat sorsol.
- **Három csúszka** (biomonként más felirattal): fák / szikla / kőzet, aljnövényzet / sás / dűne / mély hó / törmelék, víz / tó / oázis / tenger. A térkép tényleg ennyi százalékban lesz az adott terep (a rétegek arányra készülnek, nem küszöbre).
- **Fák mérete** (50–160%): csak a képet érinti. Kisebb fából több jut egy mezőre, a nagyobb a szomszéd mezőre is ráléphet. A szikla biomoknál (barlang, bánya) nem jelenik meg.
- **Díszek** kapcsoló + sűrűség (25–200%): virág, gomba, páfrány, kidőlt fa, tuskó, csont, koponya, kaktusz, kristály, cseppkő, láda, hordó, fatámasz, érc. Biomonként más a kínálat, kikapcsolva egyet sem rajzol.
- **Stílus:** 🎨 **Rajzfilmes** (kontúr, lapos, gömbszerűen árnyalt sprite-ok) és 🌿 **Realisztikus** (puha átmenetek, textúrás talaj, lombfoltokból álló fák, lágy árnyékok, fakított színek).

### Amit a generátor garantál

- A járható terület **egy összefüggő darab** (az elszigetelt zsebeket kitölti sziklával, fával vagy vízzel).
- A **belépési pont nyílt mezőn** áll, a térkép alsó részén.
- Ugyanaz a seed ugyanazt a **terepet és képet** adja (a díszek helye is a seedből jön).
- A barlang és a bánya **minden oldalon zárt**, a bányában a szobákat összekötő folyosókat a víz nem vágja el.
- Az eredmény egy **közönséges atlasz térkép**: ugyanúgy kézzel szerkeszthető (terepecset, ajtók, zárak, belépő), exportálható és adatcsomagba tehető, mint a feltöltött.

## Korlátok

### Kinézet

- A stílus **tiszta, egységes, procedurális rajz**, nem a könyv kézzel festett térképe. A realisztikus mód közelebb áll a festett/fotós hatáshoz, de nem éri el egy művész rajzát. Ennél többhöz textúra- vagy sprite-készlet (pl. CC0) kellene.
- A fény mindig **északnyugatról** jön, és ez nem állítható.
- A kép a **hexa-rácshoz igazodik** (a terepet nem lehet a rácstól függetlenül rajzolni). A határok zajjal torzítottak, de a járhatóságot továbbra is a hexa-terep adja, a kép csak ábrázolás.
- **Nagy fák** a képen ráláthatnak a szomszéd mezőre, miközben ott a terep járható; a játékban a terep számít, nem a kép.
- A **díszek csak képek**: nem akadályozzák a mozgást, és nincs hozzájuk játékbeli tárgy (ládában nincs tartalom, az érc nem gyűjthető). Ha egy ládát bele akarsz tenni a játékba, azt kézzel kell felvenni.

### Terep és elrendezés

- A generátor csak a **terepfajtákat** használja: padló, fal, víz, nehéz terep és (bányában) ajtó. **Zárat, csapdát, titkos ajtót, többszintes pályát** nem készít; zárt ajtó (`L`) és zár nincs.
- Épület csak **lerakva** kerül a térképre, magától nem; emelet és pince kérhető hozzá, a tájon kívülre, a pálya szélén egy külön sávba kerül. A vár és a piac mindig téglalap alakú. **Barlangnál** nincsenek szobák; **a bánya** csak téglalap alakú szobákat és L-alakú folyosókat ismer.
- A **listából levett terület** a már lerakott terepet nem állítja vissza, azt a terepecsettel kell átfesteni vagy újragenerálni. A **csúszkák** csak az alapbiomra hatnak, a lerakott tájak a saját alaparányukkal készülnek.
- A **belépési pont** mindig a legalsó nyílt mezők egyike, nem állítható a generálás előtt (utána a szerkesztőben át lehet tenni).
- A **folyó** csak az erdőben és a mezőn van, mindig két gázlóval, a rövidebb oldalon átszelve; kikapcsolni nem lehet, csak a víz csúszkát lehet nullára venni.
- Szélsőséges csúszkaértékeknél (pl. 70% fal egy kis térképen) a térkép **kevés járható részt** hagy; ilyenkor érdemes a méretet növelni vagy a falat csökkenteni. A csúszkák felső határa a felületen 70%.
- Barlangban a **kőzet csúszka** a padló és a fal arányát együtt szabja meg, ezért a százalék kissé eltérhet a simítás miatt.

### Használat

- **Az Alkalmaz felülírja** a térkép képét és terepét (rákérdez). A régi kép törlődik. A beállított **zárak** a terepet követik (ami már nem zárt ajtó, arról leesik), a **pinek** a helyükön maradnak, de a kép új, így érdemes átnézni őket.
- A **beállítások a térképhez mentődnek** (biom, stílus, seed, méret, csúszkák, díszek), a panel újranyitáskor ezekkel áll fel, és az adatcsomagba is bekerülnek. A kézi szerkesztés a mentett receptet nem írja át: a seed a generált terepet adná vissza, nem a kézzel javítottat. A javított terepet az **újrarajzolás** gomb használja.
- Nincs **visszavonás** az Alkalmaz és az újrarajzolás után. Ha meg akarod tartani a régit, előbb használd az **➕ Új térkép belőle** gombot: az új változat külön térkép lesz. A térkép **másolata** (a már meglévő kép és terep átvétele) nincs: az új térkép mindig újra generálódik.
- Az **újrarajzolás** mindig a kiválasztott biom palettájával és díszeivel fest: egy más jellegű, kézzel rajzolt terepen (pl. város) a fal, a víz és a nehéz terep is a biom kinézetét kapja.
- A generálás **a böngészőben fut, a főszálon**: a játszható méretű képet ez idő alatt nem lehet használni a lapon. Mérések (a böngészőpanelben): 60×45 hexa rajzfilmes ~1,4 s, realisztikus ~3,3 s; a legnagyobb, 100×80 ~3,5 s, illetve ~8 s. Gyenge gépen lassabb.
- A játszható kép legfeljebb ~12 megapixeles (a hexa mérete 10–26 képpont), **JPEG** formátumú, a feltöltési korlát 8 MB alatt marad (a mért legnagyobb ~3,5 MB). Nagyítva a kép nem éles, mint egy vektoros térkép.
- Nincs **szerveroldali vagy parancssori** generálás, és nincs kötegelt mód (több térkép egyszerre); ez csak a világszerkesztő panelje.

### Bővíthetőség

- Új biom **adat** (`shared/src/mapgen/biomes.ts`), ha a meglévő elrendezéseket (`open`, `cave`, `rooms`), falfajtákat és díszeket használja. **Új sprite-fajta** (pálma, hó, jég, kapu ...) vagy **új elrendezés**, épület kódot kér a generátorban.
- Ez **beépített funkció**, nem telepíthető modul: a modulkeret szándékosan nem tölt be kódot a `DATA_DIR`-ből (biztonság), így új biomot csak a repóba lehet tenni.

### Ellenőrzöttség

- A terepgenerátor és a renderer **automatikus teszteket** kapott (determinizmus, összefüggőség, arányok, méret, stílusok, ajtók, árnyék). A panel (`MapGenerator.tsx`) **nincs automatikusan tesztelve**; élesben a rajzolás, a JPEG-készítés és a méret mérése megtörtént a böngészőpanelben, az Alkalmaz, az Új térkép belőle és az újrarajzolás gombot a felhasználó adatainak védelme miatt nem kattintottam végig; a szerveroldali tárolás (mentés, tisztítás, adatcsomag) viszont tesztelt.
