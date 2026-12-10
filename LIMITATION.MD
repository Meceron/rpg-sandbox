# Ismert korlátok

A platform jelenlegi korlátai és szándékos egyszerűsítései, témánként. Ha egy pont megszűnik, innen törölni kell.

## Varázslatok és területek

- **Világ több könyvből:** az egyesítés név szerint megy (a lejjebb álló könyv nyer), nem tartalom szerint: egy 2014-es és egy 2024-es osztály azonos néven egymás helyére lép. A karakter a bejegyzés azonosítóját tárolja, ezért ha a világ könyveit megváltoztatod, a kiesett faj, osztály vagy varázslat a lapon eltűnhet. A karakter világa a kalandba lépést nem korlátozza (a szabálykönyv igen), az asztalon a **kaland világának** könyvei számítanak. Új világot a szerkesztőben még nem lehet létrehozni (a meglévőket lehet összerakni; új világ csomagból jön). **Háttér és feat:** a háttér a rögzített képzettségeit és (2024) a képességbónuszát számolja; a „választható egy a ... közül” képzettség, a szerszám, a nyelvek, a felszerelés és a 2014-es háttér-jellemző csak szöveg. A feat-ek előfeltételét nem ellenőrzi; csak az egyszerű számokat számolja (README), a harci feat-eket (Savage Attacker, Great Weapon Master, Sharpshooter, Lucky ...), az Ability Score Improvement feat-et és a Magic Initiate varázslatait nem.
- A varázslatok osztálylistája a **karakterlapon** szűr (a varázsló csak a saját osztálya listájáról vehet fel varázslatot, a lista a könyvé), de csak ahol a varázslatnak van `classes` mezője: a wiki-importé és a csomagoké igen, az 5e.tools importé nem (az nem szűkül). A nem varázsló osztály (Harcos, Zsivány) nem szűkül, ezért az **alosztály-varázslók** (Eldritch Knight, Arcane Trickster) bármelyik varázslatot felvehetik; a DM kasztolhat bármit a tokenből.
- A hex-rácson a kocka és a kúp közelítés (a kúp félszöge ~27°, a kocka hexa-korongként közelít). A ferde vonal kissé szaggatott lehet.
- A **fal és a zárt ajtó megállítja a sablont** (és a zónát): egy mező csak akkor kerül a hatásterületbe, ha az eredet-pontból (a kasztoló vagy a kijelölt pont) hozzá húzott egyenes nem megy át falon vagy zárt ajtón; a fal mezője sosem, a zárt ajtó mezője igen. Ez az általános szabály egyenes vonalú kiterjedése: a **Fireball** és a többi, kanyarban is terjedő gömb a falsarkon **nem** kanyarodik át (az 5e szerint igen). A **fedezék** (félfal, bútor) nem áll meg, és az ellenfél nem kap mentő-bónuszt a fedezéktől. A sablonban álló rejtett vagy ködben lévő lényt is eltalálja (ez szándékos).
- A **Magic Missile** dartjait (3, magasabb helyen szintenként +1) a kasztoló célpontonként osztja szét; mindegyik külön 1d4+1, és külön sebzésnek számít (a koncentráló célpont mindegyikre ment). A dartok számát a program a varázslat szövegéből olvassa („create three … darts”, „one more dart”); más, hasonló „lövedékes” varázslat (Scorching Ray sugarai, Eldritch Blast nyalábjai) célpontonként egyet ad, ott a sugarak száma nincs számolva.
- A **koncentrációs mentőt** a játékos hősénél a játékos (vagy a DM) dobja; amíg nem dobta, a varázslat tart, és a mentők nem járnak le (a kör végén sem). Az előnyt adó képességeket (War Caster, Eldritch Mind) a program még nem nézi: a mentő egy d20. A DM ±HP gombja nem kér mentőt (csak a támadás, a varázslat és a zóna sebzése).
- A mellékhatásokat (terep-hatás) az azonnali varázslatoknál nem kezeli, csak a sebzést, a gyógyítást, az állapotot és a koncentrációt (a tartós zónák nehéz terepe lent). Kivétel a **Repelling Blast** lökése: találatnál egyenesen ellöki a lényt (Nagy vagy kisebb), falnál, zárt ajtónál, másik lénynél és a pálya szélén megáll. Egy találat egy lökést ad (az Eldritch Blast sugarait egy dobással intézi a program), a lökés nem vált ki lehetőségi támadást, és a zónába lökött lény csak a saját körében sebződik.
- Az **idézett lények** (`summonChoices`): a Find Familiar, a 2014-es Find Steed / Greater Steed, az Animate Dead és a 2014-es Conjure varázslatok bestiary-lényt adnak, a 2024-es Summon varázslatok a hely szintjével skálázott szellemet. A 2024-es Conjure-ök, a Giant Insect és a Phantom Steed helyőrző tokent hagynak (a varázslat saját statblokkja nincs a bestiaryban). A Summon szellem változata (Air/Land/Water, Demon/Devil/Yugoloth, Ghostly/Putrid/Skeletal ...) választható: az adja az alap HP-t és a saját támadásait és képességeit; választás nélkül a legkisebb HP az alap és minden változat támadása látszik. A Draconic és a Fey szellemnek nincs változata (a Draconic ellenállását és a Fey hangulatát a DM állítja); egy varázslat egy idézést tart (az újabb idézés kicseréli az előzőt), a falka külön tokenekből áll, és az idézettnek nincs saját kezdeményezése: a gazdája a saját körében mozgatja és támadtatja.
- A **rituálét** bármelyik varázsló elmondhatja a előkészített (ismert) rituálé-varázslatából; az osztályszabályokat (2014 Sorcerer és Warlock csak Ritual Casting feattel / Book of Ancient Secrets-szel, a Wizard előkészítés nélkül is a könyvéből) a program nem nézi. A +10 perc csak a naplóban látszik, időt nem léptet.
- A **Hunter's Mark / Hex** jele: a magasabb hely csak a varázslat idejét növelné (nem követjük, a jel a koncentrációig tart); a Hex választott képességének hátrányát és a Hunter's Mark Perception/Survival-előnyét a DM tartja számon.
- Az **erősítő varázslatok** (Elemental Weapon, Magic Weapon …) a forgató lényre kerülnek, nem a fegyverre: minden fegyveres találata kapja, akármelyik fegyverrel üt. Az Enlarge/Reduce a méretet nem változtatja a térképen (a token mérete marad), a Strength *próbák* előnye/hátránya és a tárgyra mondott változat a DM-é; a Shillelagh a bunkónak és a furkósbotnak nevezett fegyverre hat, a 2024-es force típus-választás nincs (a fegyver típusa marad), és a fegyver elengedése nem szakítja meg.
- A **sújtó varázslatok** a találattal együtt mennek (a 2024-es szabály); a 2014-es „a következő találatnál” változatot is így kezeljük, tehát nem lehet előre elmondani és kivárni vele. A Searing Smite égése gépesített, de csak a mentő, a koncentráció vagy az idő oltja el: a lángok eloltása akcióval vagy vízzel nincs gépesítve; a lökés (Thunderous) és a mentő nélküli mellékhatások a DM-é.
- A varázslat-leírások angolul maradnak, csak a felület magyar.

### Tartós területek (Spirit Guardians, Moonbeam ...)

- A zóna sebez (mentő + sebzés, a Cloud of Daggersnél mentő nélkül), a varázslat **állapotát** sikertelen mentőnél (mentő nélküli zónánál mindig) a lényre teszi (Dirge: Prone, Lightning Ring: Deafened), és ha a szövege nehéz terepet vagy felezett sebességet ír (Spirit Guardians, Hunger of Hadar, Insect Plague), a mezői **nehéz terepek** az érintett lényeknek (a kasztoló auráját és a kímélt lényeket nem lassítja). A felezett sebességet nehéz terepként kezeli (egy lépés 2), ami a zónán belüli mozgásnál ugyanaz, de a zónán kívüli lépéseket nem drágítja. A lökést, a takarást, a sötétséget és a zónától független állapotot (pl. a Hunger of Hadar vaksága) nem kezeli; a csak mozgásra sebző területek (Spike Growth) és a sebzés nélküli területek (Web, Entangle, Sleet Storm) nem zónák.
- Egy játékos csak azt a zónát látja, aminek a kasztolóját látja (a követő aura különben elárulná a ködben álló ellenséget).
- Ha a varázslatnak több sebzés-fajtája van („radiant or necrotic”, kör eleje és vége), mindig az **első** érvényes; a kasztoló nem választhat.
- Belépéskor csak az sebződik, aki a **saját körében maga mozog** be a zónába (a DM húzása vagy a kasztoló mozgása nem számít); ha a kasztoló mozgása viszi az aurát valaki fölé, az a kör elején kapja meg.
- A körök csak harcban telnek (a kasztoló körének végén, kezdeményezés nélküli kasztolónál körönként egyszer); harcon kívül a zóna a koncentráció elvesztéséig marad. A 10 perces varázslat 99 körre vágott. A törölt kasztoló zónája a következő kör elején eltűnik.
- A zónát a kasztoló a koncentráció feladásával szünteti meg (külön gomb nincs); a hosszabb vagy kör nélküli, pontra tett területek (falak, ködök hatásai) nem zónák.

## Harc és cselekvés

- A karakter **AC-ja csak a felvett** páncélt és pajzsot számolja (a legjobb páncél, minden pajzs). A **katalógusból hozzáadott** páncél és pajzs ezért **azonnal fel van véve**, ha a karakter még nem visel ilyet (a varázslóban és a lapon is; a varázslóban „felvéve” jelölő is van); egy második páncél vagy pajzs csak **hordva** van, mert két pajzs összeadódna. **Nincs** Erő-követelmény (nehéz páncél), lopakodás-hátrány és páncélviselési jártasság-ellenőrzés; a Védtelen védelem (Unarmored Defense: barbár, szerzetes) és a Mage Armor **nem** számít bele az AC-ba (a lapon az `AC bónusz` mező adja). Az ezen javítás **előtt** készült karakterek páncélja hordva maradt: a lapon a „felvéve” jelölővel kell felvenni.
- A **Multiattack** a statblock szövegéből áll össze (`multiattackPlan`), ezért heurisztika: az „X or Y in any combination” az első támadást ismétli, a „..., or ...” alternatívák kimaradnak, a meg nem nevezett támadást a még nem használtak, végül az első pótolja; a „can replace one attack with a spell” csere nincs. Ha a szöveg nem értelmezhető, az első támadást ismétli. A támadássor minden lépése ugyanarra a célpontra megy (egy sorozaton belül nem lehet váltani), a DM az egyes támadásokat külön is használhatja.
- A hősök **Extra Attack**-ja fegyvereként külön „×N” bejegyzés, a Multiattack-hez hasonlóan ugyanarra a célpontra.
- A **lehetőségi támadás** az ellenség leghosszabb közelharci hatókörére figyel (legalább a szomszéd hexa, a 10 láb/hexás térképen is), csak közelharci lehet, és csak a mozgó saját körében, Disengage nélkül, nem rejtett mozgóra kínál ajánlatot; a Sentinel és a Polearm Master típusú kivételek nincsenek. Az ajánlat a mozgó körének végén lejár, és csak a tulajdonos és a DM látja.
- A kör befejezése **végleges**: nincs „vissza” gomb, és a DM sem tud egy befejezett kört visszavenni (a Következő ▶ csak előre lép). A játékos a körét a dobások, mozgás, támadás **ellenőrzése nélkül** fejezheti be (a ki nem használt akció elvész). A sorrend-sáv csak azokat a tokeneket mutatja, amelyeket a játékos lát: a rejtett ellenfél nem szerepel benne, és amíg az van soron, a sávban egyik token sincs kiemelve.
- Az állapotok időzítője kör-számlálós, a „kör vége / kör eleje” finom szabályok nincsenek.

## Osztályképességek

- Csak a **neve alapján felismert** képességek hatnak (`shared/src/features.ts`): Második szél, Akciólöket, Düh, Gyógyító érintés, Bárdi inspiráció, Arkánus helyreállítás, Settenkedő támadás, Ravasz akció, Isteni sújtás, Rendkívüli kitérés, a szerzetes ki-lépései és Harcművészete, a félork Kitartása és Vad támadása. Minden más osztály- és fajtulajdonság (Wild Shape, Channel Divinity, Metamágia, Fighting Style, Indomitable, a többi faji képesség ...) **csak szöveg** a lapon, hatás nélkül; egy új képesség a táblába és a `doFeature`-be kerül.
- A **Düh** nem ellenőrzi a páncélt (nehézben is bekapcsol), nem ad előnyt az Erő-próbákra és -mentőkre, és **nem szűnik meg**, ha a barbár nem támadt és nem sebződött a körében; véget ér a harc végén, 0 HP-nál, pihenőnél és kézzel. A fele-sebzés csak a **támadásokra** (fegyver) hat, a varázslatok zúzó/szúró/vágó sebzését nem felezi. A közelharci pluszt a motor minden közelharci fegyverre rárakja, nem nézi, hogy az Erő számít-e.
- A **Settenkedő támadás** a fegyver *finesse* tulajdonságát a katalógusból olvassa (a kézzel gépelt támadás nem kap), a távolsági használat (lőfegyver, dobott fegyver) minden fegyverre jár. A „szövetséges a célpont mellett” feltételt a token helyéből számolja (egy élő, cselekvésre képes szövetséges a célpont szomszédjában), a „körönként egyszer” a kör azonosítójához kötött (egy lehetőségi támadás egy másik kör).
- A **Bárdi inspiráció** automatikus: a megkapó hős mellé ment támadása, ha a kocka a mellét találattá fordítja, a kockát elhasználja; a próbákra és mentőkre nem használható, és a harc végén elveszik (nincs 10 perces időzítő).
- Az **Isteni sújtás** a támadásnál választott helyet **csak találatnál** költi (a kockák a találat előtt gurulnak, a hely a találat után fogy); a kliens a választást egy támadás után törli, tehát a sorozat minden ütésénél újra kell jelölni. Nincs plusz kocka élőholt / ördög ellen, és nincs külön „bónusz cselekvéses” változat.
- A **Rendkívüli kitérés** **automatikus**: ha a hősnek harcban megvan a reakciója, és egy látott támadás eltalálja, a motor a reakciót elhasználja és felezi a sebzést; így nem marad reakció egy lehetőségi támadásra, és nem lehet kihagyni. A Düh felezése után számol.
- A **Harcművészet** csak a fegyvertelen ütés kockáját (d4 → d10 a szinttel) és módosítóját (Ügyesség vagy Erő, a jobbik) adja; külön „bónusz cselekvéses ütés” gomb nincs, a bónusz ütéseket az **Ütéssorozat** adja. Az Ütéssorozat nem követeli meg, hogy előbb az Attack akciót használd; a két ütés a következő két fegyvertelen támadás, a kör végén a megmaradt elvész. A **ki-készlet** a szinttel egyezik, és a szerzetes ki-lépései egy közös készletből fogynak.
- A **Kitartás** a DM kézi HP-szerkesztésére nem hat (0-ra állítás elesik); az azonnali halált okozó (a maximális HP-t elérő túlcsordulású) sebzés ellen nem véd. A **Vad támadás** a kritikus fegyvertámadásra egy extra kockát gurít (nem a dobóasztalon).
- A **Gyógyító érintés** csak életerőt állít helyre (betegség, méreg nincs), és nem tesz különbséget élőholt/konstrukció között.
- Az **Arkánus helyreállítás** automatikusan a legmagasabb szintű helyeket adja vissza (nem lehet választani), és a „naponta egyszer” a hosszú pihenőig tart.
- A **rövid pihenő** a DM és a játékos saját harcon kívüli döntése (nincs 1 órás időmérés, nem kötelező a társaságnak együtt pihenni); a **hosszú pihenő** az életerő-kockák felét (legalább egyet) adja vissza. A mágus a rövid pihenőn nem kap helyet, a paktum-mágia (boszorkánymester) minden helyét visszakapja.
- A képesség **használatait a token tárolja**, nem a karakterlap: egy másik kalandba átvitt hős friss tokent kap teljes használatokkal, és egy újra létrehozott token is. A használat a hosszú pihenővel, nem a kaland-váltással tér vissza.

## Tiszta telepítés és az admin

- A **Docker image a `framework` profillal indul** (`HEXA_PROFILE=framework`, a `Dockerfile`-ban): a WoW-hoz tartozó modulok (`world-azeroth`, `lexicon-wow/wc5e/phb/xphb`, `preset-dnd5e-wow`, `preset-dnd5e`) **nincsenek betöltve**, tehát a kalandlétrehozás az „Üres homokozó” világot és a keretrendszer szabálykönyveit kínálja (D&D 5e, 2014, 2024, World of Warcraft, kockakészlet-demó), amelyek tartalmát a telepített zipek adják. A fejlesztői példány (és a teszt) a `full` profillal fut, minden modullal. A profil **a modul `profiles` mezője** (hiányában minden profilban betöltődik); az **adat** nem szűrődik: ha egy meglévő, WoW-adatos (importált katalógusos, Azeroth-atlaszos) szervert `framework` profillal indítasz, a szobái a nem betöltött presetre (`dnd5e-wow`) hivatkoznak, ezért az **alapértelmezett presetre esnek vissza** (`dnd5e-open`), és az importált könyvek katalógusa nem látszik. Egy futó telepítés profilját ezért **ne** váltsd.
- A telepítő script (`scripts/install.ps1`, `install.sh`) a **publikált GHCR image**-et használja (`ghcr.io/meceron/rpg-sandbox:latest`: a CI publikálja, a repó és a csomag nyilvános, belépés nélkül letölthető; privátra állítva előbb `docker login ghcr.io` kell). A `latest` mindig a legutóbbi zöld `main`: nincs verziózott kiadás, és a frissítés egy lépésben a legújabbra visz (nincs visszagörgetés; a kötet adatát a szerver migrációi viszik tovább). Egy gépen **egy telepítést** támogat: a compose projektneve `hexarpg`, két mappa ugyanazt a konténert és kötetet venné. Nincs benne HTTPS / reverse proxy és nincs a gépen kívüli mentés (a szerver saját napi adatbázis-mentése a `/data/backups`-ban él, ugyanazon a köteten; a képek csak `BACKUP_IMAGES=1`-gyel kerülnek bele). A Windows PowerShell 5.1 miatt a `install.ps1` BOM-mal mentett UTF-8; a script csak a Dockert és a `curl`-t (bash) használja, mást nem telepít.
- A **felhasználókezelő oldal** (`/admin/users`) kliens-oldalon csak az **admin** gombján át érhető el, de az **útvonal maga nyitva van**: aki beírja a címet, megkapja az oldalt, és a szerver **403**-mal utasítja el a hívásait (ezt a böngészős teszt is ellenőrzi: lista és létrehozás nélkül). **Tömeges** műveletek nincsenek (több fiók egyszerre létrehozása vagy törlése, CSV-import), a lista nem lapozható és nem rendezhető (a keresés névre és e-mailre szűr; ~1000 fiókig, a `MAX_ACCOUNTS` határáig használható), a létrehozott fiókot **nem kell** első belépéskor jelszócserére kötelezni, és **nincs meghívó-link / e-mail** a létrehozott fióknak: a jelszót az admin adja át.
- A **beépített tartalék-katalógus** (Ember, Elf, Törpe, Félszerzet; Harcos, Varázsló, Zsivány, Pap) **csak addig él**, amíg se importált könyv, se telepített lexikon-csomag nem hoz fajt vagy osztályt: egy tiszta telepítésen így lehet hőst csinálni a zipek előtt. Amint egy **lexikon-csomag fajokat vagy osztályokat hoz** (pl. a WoW szabály-zip), a tartalék **eltűnik**, hogy ne keveredjen a csomag saját fajaival (két „Elf”). Egy csak szörnyeket / tárgyakat hozó csomag a tartalékot nem érinti. **Következmény:** egy hős, amit a csomag telepítése **előtt** a tartalékból készítettél (osztálya például `fighter`), a csomag telepítése után **ismeretlen osztályú** lesz (a lapon üres osztály, 8-as életerő-kocka): új hős kell a csomag osztályával, vagy a csomagot a hősök előtt telepítsd.
- A főadmin az env-ből **csak létrejön**; a jelszavát az admin-fiókok **egymásnak** állíthatják vissza (🔑), a **legutolsó admin elfelejtett jelszavára nincs felületi megoldás**: egy másik admin kell, vagy a szerveren a `roles grant <név> admin` egy másik fióknak. Nincs fiók-**átnevezés**. A `ADMIN_PASSWORD` az env-ben (és a `.env`-ben) sima szövegben áll: az a gép védelmén múlik (a telepítő script az admin létrejötte után törli a fájlból).
- A **fióktörlés** végleges és **nem ürít ki mindent**: a fiók, a karakterei, a szerepei, a munkamenetei és a helye a kalandokban törlődik; a kalandjai csak az admin kifejezett kérésére (a felhasználó maga előbb törli őket). A **más kalandokban maradó nyomok**: a naplóban a neve (a „kilépett” sorral), és a kitiltási lista bejegyzése; a tokenjei a pályáról lekerülnek (mint egy kilépésnél). Egy törölt név **újra regisztrálható**, és az új fiók nem örökli a régi adatait.
- Az **adatbázis-mentés letöltése** az adatbázis konzisztens pillanatképe (`VACUUM INTO`), **jelszó-hash-ekkel és munkamenet-hash-ekkel együtt**: kezeld titokként. A **karakterképek benne vannak** (az adatbázisban élnek), a **fájlként tárolt képek** (a térképek: feltöltések, atlasz- és katalógusképek) **nincsenek benne**, ezeket a Docker-kötetből kell menteni (a világ képei a zip-csomagból újra telepíthetők). **Visszaállító felület nincs**: kézzel, leállított szerverrel.
- Az **e-mail cím** a fióknál **nem ellenőrzött és nem egyedi**: bárki beírhat bármilyen (formailag jó) címet, és két fiók ugyanazt is megadhatja. Ezért **nem alapozható rá** jelszó-visszaállítás és értesítés (idegen címre menne levél); csak információ, amíg a Google-belépés hitelesített azonosságot nem hoz. Nincs levélküldő (SMTP) beállítás sem. Csak a fiók tulajdonosa és az admin látja, a `PublicUser`-ben szándékosan nincs benne.
- A szerepek: `worldEditor` és `admin`; nincs finomabb jog (pl. „csak csomagot telepíthet”), és az admin látja az **összes** fiók nevét (jelszavát és kalandját nem).
- A `pack:build` a **jelenlegi állapotot** csomagolja: az Azeroth atlaszt (minden térkép, kép) és a `dnd5e-wow` szabálykönyv bejegyzéseit; a szörny- és tárgyképek csak akkor kerülnek a rules zipbe, ha a bejegyzésnek van képe (az importált könyveknél nincs: 0 kép). A verzió és a szerző kézzel adható meg (`--version`, `--author`); egy frissebb zip a **Frissítés** gombbal (`PUT`) telepíthető a régi helyére. A zipek id-je rögzített (`wow-dnd-5e-world`, `wow-dnd-5e-rules`), a forrásuk kódja `WoW5e`.
- A telepített rules zip bejegyzései **új azonosítót** kapnak (`pk-<csomag>-...`): a már létező karakterek és kalandok, amelyek a repó importált könyveinek azonosítóit használták (`goblin|wow`), nem találják a zip megfelelőjét; tiszta telepítésnél ez nem számít, egy meglévő szerveren igen.

## Böngészős teszt (Playwright)

- A `npm run test:browser` (`browser/`, ~30 mp) **valódi böngészőben** járja be a fő útvonalakat egy **valódi szerver** ellen, amit a teszt indít (saját adatmappa, a demó-seed, egy admin az env-ből, két zip a fixture katalógusból): regisztráció → kaland létrehozása → e-mail mentése → jelszóváltoztatás → újra belépés → fióktörlés; a DM a demó-kalandban (térkép, csapat, DM-eszközök, a hős képességei, rövid pihenő); egy játékos ugyanaz az asztal DM-eszközök nélkül, és **csak a saját hőse** képességeivel; az admin a zipek **telepítése a böngészőből**; a **felhasználókezelő oldalon** fiók létrehozása (generált jelszóval, e-mail címmel, szereppel; az új fiók be tud lépni), foglalt név elutasítása, szerepadás, jelszó-visszaállítás (az új jelszóval be lehet lépni, a régivel nem), fióktörlés, a mentés gombja. Egy mutációs próbával ellenőriztem: ha a Képességek panel elveszti a tulajdonos-ellenőrzést, a teszt elbukik.
- **Helyben a saját Chrome-odat használja** (`channel: chrome`, nem tölt le böngészőt; `PW_CHANNEL=msedge` más böngésző, `PW_CHANNEL=chromium` a Playwright saját Chromiumja, amit `npx playwright install chromium` tölt le). A CI Chromiumot telepít, és hibánál feltölti a jelentést és a képernyőképeket.
- **Nem fedi:** a **3D dobókockát** (a 3D motor WebGL-t igényel; a fej nélküli Chrome-ban nem próbáltam, ezért a tesztek a kockadobást nem indítják), a harc **teljes menetét** a felületen (a kattintós támadás, a varázslatválasztó, az átlépés a körön: ezt a szerveroldali e2e játssza végig üzenetekkel), a **térképszerkesztőt és a harci rács festését** (a világszerkesztőből csak a Csomagok fül van tesztelve), a **karakterkészítő varázslót**, a hangulati **témákat**, a **mobil** nézetet és más böngészőket (Firefox, Safari). A tesztek a **szöveg** alapján keresnek: egy felirat átírása a tesztet is javítja.
- A tesztek **egy szerveren, egymás után** futnak (`workers: 1`): egy elbukott teszt a megosztott adatot félig hagyhatja (a tesztek saját, egyedi fiókot használnak, ahol írnak).

## Kaland-fájl más szerveren

- Egy kaland-fájl (`kaland-XXXX.zip`) a **másik szerver szabálykönyvét és világát** nevezi meg. Ha ezen a szerveren nincs ilyen azonosító (a csupasz keretrendszer nem ismeri a `dnd5e-wow`-t és az `azeroth`-ot), az import **nem utasít el**, hanem: (1) ugyanahhoz a **szabályrendszerhez** (a fájl `rules` mezője; régi fájlnál a szabálykönyv-azonosító első szava: `dnd5e-wow` → `dnd5e`) tartozó szabálykönyvvel jön létre (a keretrendszeren a „D&D 5e”, `dnd5e-open`), jegyzettel; ha ilyen szabálykönyv sincs, 409; (2) a **világot** a fájl világának **másaként** megjelölt (`aliases`) telepített világ-csomagban hozza létre (a `pack:build` az Azeroth-csomagba beírja az `azeroth` azonosítót), különben azt a világot, amelynek térképei a fájl atlasz-hivatkozásaira **csomag-kulcs** szerint illenek, különben a szabálykönyv alapvilágát; (3) a **szörnyeket név alapján** keresi meg újra (a fájl azonosítója a név szlagja, „fel-imp”, „wc5e-fel-imp”; a csomag bejegyzése `pk-<csomag>-fel-imp`), és jegyzetben közli, amit nem talált.
- Ez **heurisztika**: a szörnyek párosítása a névre épül (két azonos nevű szörnynél az első talál, a 30 karakternél hosszabb nevek megcsonkulnak, egy átnevezett szörny nem találódik meg), az atlasz-térképeké a csomag-kulcsra (csak olyan világ-csomagból, amit **ugyanabból az atlaszból** építettek, mint amin a fájl készült). A **szerkezeti** hiány jegyzet (a jelenet indításakor hiányzó szörny hibát ad), az adat nem vész el. A **karakterek** nem utaznak a fájllal, ezért itt újak kellenek.
- A **fájl-összeolvasztás** (egy meglévő kalandba) azonos **szabályrendszert** kér, nem azonos szabálykönyvet.

## Biztonság

- A sebesség-korlátok memóriában élnek (újraindításkor nullázódnak) és egy szerverpéldányra érvényesek.
- A WebSocket egyszer használatos jegyet, a képek aláírt, lejáró **képkulcsot** (`?k=`) kapnak az URL-ben: a munkamenet-token sehol nincs a címekben. A képkulcs azonban egy-két órán át bárkinek megnyitja az **összes** képet, amit a gazdája látni jogosult (a kulcs nem egy képre szól): egy kiszivárgott cím addig használható, kijelentkezésig vagy lejáratig. A képek fájlnevei véletlenek, de nem jogosultság-ellenőrzöttek minden útvonalon (portré és katalógus-kép: bármely bejelentkezett felhasználónak).
- Egy valódi, de szokatlan fejlécű kép (pl. nem szabványos JPEG) „olvashatatlan méret” hibával elutasítódhat.
- A szobakód egyben a meghívó: aki ismeri, bejelentkezve csatlakozhat (korlátozott próbálkozással).

## Üzemeltetés

- A **build-jelzés** (az oldalak alján) csak a CI-ban épített képnél tud időt és commitot: a `GIT_SHA`/`BUILD_TIME`/`GIT_REPO` build-argumentumot a `publish` job adja. Kézzel épített képen (és `npm run dev`-ben) „fejlesztői példány”, az indulás idejével. A jelzés a futó *szerverfolyamatot* írja le: ha a Watchtower új képet húz, de a konténer még nem indult újra, a régi build látszik.
- A biztonsági mentés ugyanabban a Docker-kötetben van, mint az adat: a kötet elvesztése ellen nem véd, a `backups/` mappát máshová is ki kell másolni.
- A szerver futás közben TypeScriptet fordít (`tsx`), ezért az indulás lassabb és a képben a `typescript`-eszköz is bent van; teljes build csak akkor lesz, ha a modulok motorjai is lefordítva szállnak.
- Van ESLint (`npm run lint`, hibák nélkül; a figyelmeztetések egy része szándékos), és **Prettier** (`npm run format`, a CI `format:check`-je a nem formázott kódot elutasítja; a Markdown-fájlok kizártak, azok kézi tördelésűek). A CI a típusellenőrzést, a lintet, a formázás-ellenőrzést, a szerver- és megosztott tesztet (`npm test`) és a kliens-tesztet (`npm run test:client`) futtatja. A kliens-tesztek a böngésző nélküli logikát (kérés-segéd, képkulcs, szabály-UI regiszter) és néhány panelt fednek **markupra renderelve** (`react-dom/server`: a Képességek panel, a kezdeményezési sáv, az ajtó-ablak: ki mit lát, melyik gomb szürke); a **kattintást és az állapotváltást** nem próbálják (nincs jsdom / Testing Library). A kattintást a **böngészős teszt** (Playwright, `npm run test:browser`) járja be: lásd lent.
- A **végpontok közötti teszt** (`npm run test:e2e`, ~1 perc) egy valódi szervert és három klienst használ, de **böngészőt nem** (azt a `test:browser` fedi); a kockákat a szerver dobja, nem a 3D motor. A dobások véletlenek (a teszt ezért ismételve próbálja a feltörést, és a harc kimenetét nem állítja), a harc csak két kört játszik végig. A hivatalos Warcraft-képek és az importált katalógus nélkül fut, egy kis saját katalógussal.

## Kockák és hitelesség

- A 3D kockákat a dobó böngészője jelenti, a szerver csak a tartományt és a darabszámot ellenőrzi. Egy csaló kliens tehát választhat értéket a tartományon belül.
- Rossz darabszámnál a szerver maga dob, hibás tartománynál hibát ad.
- A 3D kockák rejtett vagy háttérbe került böngészőablakban megállnak (a fizika a képkockákra épül); automatikus teszteléskor látható ablak kell.

## Adat, import, jogok

- A harci és világtérképek, a háttérképek és a portrék harmadik fél művei: csak helyben maradnak, a Git nem követi őket.
- A WoW-tartalom homebrew, a licencét érdemes külön ellenőrizni, mielőtt bárhol megosztod.
- A **wikidot importer** (`import:wikidot`) a wiki oldalait olvassa, nem strukturált adatot: a varázslatok számolása szövegfelismerés (a 2014-es leírásokban a területek és az állapotok kevésbé egységesek, mint a 2024-esben, ezért itt néhány állapot vagy terület hiányozhat, vagy tévesen kerülhet bele; a varázslat szövege mindig olvasható). A mágikus tárgyak általános leírással jönnek (nincs AC-módosító vagy fegyver-bónusz mező, csak a nevében lévő +N), a páncél és a pajzs csak a felszerelés-táblákból (alap AC). Nem importálja a fajokat és osztályokat (a PHB-k fajait és osztályait az 5e.tools importer hozza, lásd README). A PHB-ból való fajok almezői (alfajok, pl. hegyi törpe) nincsenek: a faj alapváltozata jön. A wiki szövege angol, a mezők magyar feliratokkal.
- A demó jelszava nyilvános (`User1234`), ezért a seedet éles szerveren soha nem szabad futtatni.
- A demó karakterek varázslatait csak a még könyv nélküli hősök kapják meg, a meglévőket nem frissíti.
- A fiókok (köztük a tesztfiókok) a felületről nem kezelhetők, a karakterek és a kalandok csak a gazdájuké.

## Kalandok

- A **kaland törlése végleges**: nincs kuka és nincs visszavonás, csak a gazda törölhet; a gazda nem léphet ki. A játékos kiléphet (🚪) és a DM eltávolíthatja (🚫, a meghívó kulccsal nem tér vissza, amíg a DM vissza nem engedi): a kitiltás **fiókhoz** kötött (egy új fiókkal vissza lehet jönni), legfeljebb 50 kitiltott lehet, és a kitiltott nem kap értesítést a kitiltás okáról. A kilépés azonnali, nem kér jóváhagyást a DM-től.
- A **kivitel** (⬇) csak a DM munkáját viszi: a játékosok, a karakterek, a pályán álló tokenek, a harc, a napló és a kockák nem; a világ-atlaszhoz kötött térképek és elmentett pályák csak akkor élnek tovább, ha a célszerveren ugyanaz a világ megvan **ugyanazokkal a térkép-azonosítókkal** (az azonos szerveren, vagy egy olyan szerveren, ahol a világ ugyanabból az adatból jön; egy csomagból újonnan telepített világ azonosítói mások, ott ezek kimaradnak). A betöltés **új** kalandot csinál; meglévőbe a DM a Kaland ablak „Kaland fájlból beolvasztása” mezőjével olvaszthatja be: a jelenetek, térképek és naplóbejegyzések **hozzáadódnak** (új azonosítókkal, a meglévő semmi nem változik), de a már meglévő jelenetek **nem frissülnek** a fájlból (két verzió egymás mellett lesz), a cím és az előzmény csak ott töltődik be, ahol a kalandnak még nincs, és a fájlnak ugyanahhoz a szabálykönyvhöz kell készülnie. Ha a térképek, jelenetek vagy naplóbejegyzések száma meghaladná a korlátot (12, 60, 200), semmi nem kerül be. A kaland-fájl nincs aláírva; formátuma: `adventure.json` és `images/` (`server/src/adventure-io.ts`).
- A betöltés szinkron munka: egy nagy fájl (legfeljebb 100 MB tömörítve) néhány másodpercre leköti a szerverét; egyszerre egy betöltés fut, és az új kalandok óránkénti korlátja (10) ide is érvényes.

## Jelenetek és térképek

- Minden **📋 Mentés jelenetként** kattintás új jelenetet hoz létre (ugyanabból a pályából többet is), a meglévőt a jelenet „Felülírás a mostanival” gombja frissíti.
- Az elmentett pálya az ellenfeleket tele életerővel, kezdeményezés és állapotok nélkül menti; a hősök állapota nem része.
- A **belépési pont** egy mező (nem terület), és csak a DM állítja; a csapat odatétele a legközelebbi szabad, nem fal mezőkre megy (zsúfolt helyen messzebb is eshet), és nincs külön pont az egyes játékosoknak vagy az ellenfeleknek.
- Az **ajtó** egy mezős; van nyitott, zárt és **reteszelt** állapota. A reteszelt ajtót a DM **zárral** is elláthatja (nehézség, opcionális kulcs): a hős kulccsal, feltöréssel vagy betöréssel nyithatja, a DM sima jobb kattintása is. A zár a **jelenetbe mentett pályával**, a **kaland-fájllal** és az **atlasz-harctérképpel** (és így a világcsomaggal) is megmarad; a zárat a **világszerkesztőben** is be lehet állítani (a harci rács szerkesztőjében **Alt + jobb klikk** egy ajtón: nehézség és kulcs; egy sima ajtóra tett zár zárt ajtóvá teszi, a levétele reteszelve hagyja), egy kalandban pedig a jelenetbe menthető. A szerkesztő zár-ablaka ugyanaz az űrlap, mint a kalandban, de **nem próbáltam böngészőben** (a fejlesztői példányban nincs világszerkesztő fiók bejelentkezve); a markupja kliensteszttel, a mentés szabálya (egy kérésben a terep és a zár, a levétel) szerverteszttel fedett. A zár csak olyan mezőn marad meg, ami (még) reteszelt ajtó: átfestve a zára is elvész. A zár próbái egyszerűek: korlátlanul ismételhetők (nincs elromló zártörő eszköz, nincs „csak egyszer próbálhatod”), a feltöréshez nem kell tolvajszerszám, a Zsebmetszés-képzettség adja a bónuszt, és a betörés nem sebez és nem hívja fel az őrséget (a DM kezeli). A hős kulcsa a karakterlap tárgy-nevével azonosít (nem a katalógus-azonosítóval): elgépelt név nem nyit. Az ajtó állapota a terep része, így a mentett jelenetben is megmarad.
- A **terepfelismerés** csak a pergamen-narancsot és a kép szélét elérő sima (fehér, fekete, átlátszó) hátteret tekinti falnak: a belső falakat és az ajtókat kézzel kell megrajzolni (vonal-, téglalap- és kitöltés-ecset). A 6 mezőnél kisebb kék folt padló, tehát egy valódi kis tó is padló lesz; a felismerés után az „↩ Előző terep” gomb visszaállítja a régit.
- Az ecset-kitöltés a nagy területet 6000 mezős csomagokban küldi (a szerver legfeljebb 8000-et fogad egy festésben).

## Technikai

- A kaland állapota **nyolc részre** bontva van az adatbázisban (`room_parts`: törzs, kaland, világ, rács, terep, köd, tokenek, napló), és egy mentés csak azt írja, ami megváltozott; a részek azonban még **JSON-szövegek**, nem külön táblák soronként: a tokenek, a jelenetek vagy a napló sorai SQL-lel nem kérdezhetők (a `json_extract` igen). A tokenek mozgatása a tokenek, a köd és a napló részt írja (a naplóé akár 8 KB), a terepet nem. Minden módosítás teljes pillanatképet küld WebSocketen; nagy pályán (150×150) ez drága lehet.
- Az atlasz (térkép soronként), a világkatalógus-szerkesztések és a szerepek már az adatbázisban vannak; a **karakterképek is az adatbázisban vannak** (`portraits` tábla; a pillanatképbe és a letöltött mentésbe belekerülnek). A **térképek, a háttérképek és a katalógusképek szándékosan fájlok maradtak** a `DATA_DIR` alatt (az Azeroth atlasz képei ~14 MB, egy kép akár 3 MB: az adatbázist megnövelnék, és a mentést is), ezért a mentés csak kérésre (`BACKUP_IMAGES=1`) viszi őket.
- A **karakterképek átvétele** egyszeri: az adatbázis első megnyitásakor a `DATA_DIR/portraits` mappából azok a fájlok kerülnek a `portraits` táblába, amelyekre egy karakter még hivatkozik (az árva fájlokat nem viszi át). A **mappa ott marad** (nem törli a szerver; kézzel törölhető, ha az átvétel rendben volt, a naplóban a „karakterképek átvéve” sor mutatja, hány kép ment át). Egy kép legfeljebb 1 MB, a böngésző 384 px-esre kicsinyíti (tipikusan 30–80 KB), ezer karakter nagyjából 50 MB; a legrosszabb eset 1 GB. A kép a karakterrel együtt törlődik (a karakter törlésekor és a fiók törlésekor is); a már árván maradt régi fájlok nem kerülnek át.
- Egy szerverpéldány dolgozik egy adatbázis-fájllal; több példányhoz (skálázás) az állapotot ki kellene venni a memóriából.
- Az SQLite natív modul miatt a Docker-képek Node 22-n (`node:22-slim`) futnak, a CI is; a fejlesztői gépen a Windowsos előre fordított változat Node 20-szal is működik.
- Docker alatt Windowson a fájlfigyelés polling-gal megy.
- A 3D kockák motorja (Babylon + Ammo) nehéz, az első dobásnál tölt be.

## Moduláris keret (HexaRPG)

- A szabály-motor és a szabály-UI már cserélhető (`RulesEngine`, `registerRulesUi`, karakterlap- és varázsló-slot, `rollInitiative`-horog), de a közös típusok még 5e alakúak: a `Token` típusban vannak a halálmentők, akció-pontok, varázshelyek és a lehetőségi támadás mezői, a `Character` 5e mezői (képesség, osztály, faj, szint) és a `MonsterDef` / `ItemDef` is. Más rendszer a `token.ext` / `character.ext` zsákot használja, vagy ezeket a mezőket hagyja alapértéken.
- A `dicepool` demó rendszernek nincs lexikona (nincs bestiary, tárgy): a tokeneket kézzel kell a pályára tenni, a számaikat a DM a panelen állítja.
- A bestiary és a tárgyak szerkesztője (CatalogEditor) még 5e statblockot szerkeszt.
- Kód-modul csak a repóból jöhet (a `DATA_DIR`-be telepítés szándékosan tiltott); a csak-adat csomag (világ, lexikon) telepíthető zipből, lásd a következő részt.
- Mindkét preset az Azeroth világban játszik (a régi viselkedés), nincs általános világ.
- Világot a szoba létrehozásakor lehet választani, de csak akkor látszik a választó, ha a szabályrendszernek több világa van (most csak az Azeroth van).

## Adatcsomagok (.zip)

- Csomag csak **világ** vagy **lexikon** lehet; szabályrendszer (kód) nem. A lexikon fajt, osztályt, szörnyet, tárgyat és varázslatot hozhat; a szörnyhöz és a tárgyhoz kép is tartozhat (legfeljebb 2 MB), a fajhoz és az osztályhoz nem. Az **osztály jellemzői csak szövegek**: nincs gépi hatásuk (életerő, védelem, támadás, jellemző-használat), és a varázshelyek ütemét az osztály `caster` mezője adja (full / half / pact), saját táblázatot csomag nem hozhat. A csomag osztályának varázslólistája nincs: a karakter bármelyik, a szabálykönyvhöz tartozó varázslatot felveheti.
- A **frissítés** a térképeket és pineket a csomag kulcsa szerint párosítja: ha egy kulcs megváltozik vagy kimarad, az a térkép/pin új (vagy törölt) lesz, és a kalandokban a rá mutató hivatkozás elveszik; ha egy használt térkép kimarad, a frissítés meg sem történik. A verziókat a szerver nem hasonlítja össze, régebbi fájllal is „frissíthető”, és visszagörgetés a sikeres frissítés után nincs (előtte a mentés az egyetlen védelem). A `source` nem változhat. A repó világait (pl. Azeroth) csomaggal nem lehet frissíteni.
- A világ és a lexikon **eltávolítása végleges** (a térképek és képek törlődnek). Lexikon eltávolításakor a pályára már letett tokenek megmaradnak, de a katalógusban már nem keresheti őket senki.
- A zip olvasása és a képek ellenőrzése szinkron: egy nagy (több száz MB kicsomagolt) csomag néhány másodpercre leköti a szervert. Csak a `worldEditor` szerep telepíthet, 6 telepítés / 10 perc / szerkesztő.
- A csomagnak nincs aláírása vagy származás-ellenőrzése: a szerver a formátumot és a méreteket védi, azt nem, hogy a tartalom jó és jogtiszta. A képek és a szövegek a játékosok elé kerülnek.
- A kivitel az Azeroth világot is csomagolja, a harmadik fél képeivel együtt: a jogot a kivivő ellenőrzi.

## Nem tervezett (szándékosan nincs a tervben)

- **Fedezék és kanyarban terjedő sablon:** a félfal, a bútor és a fedezék-bónusz nem lesz, és a Fireball-szerű gömb sem fog falsarkon átkanyarodni (lásd „Varázslatok és területek”); a falak megállítják a sablont, ez marad.
- **Biztonsági mentés a Docker-kötetből kivéve:** a mentés ugyanabban a kötetben marad, mint az adat (lásd „Üzemeltetés”); a `backups/` mappát az üzemeltető másolja máshová. Ez csak hosztoláskor lesz kérdés, addig nem foglalkozunk vele.

## Fejlesztési lehetőségek a szabálykönyvek alapján

A könyvek és az eddigi adatok szerint ami még hiányzik (2026. december).

### Karakter

| Hiány | Mit jelent most | Munka |
| --- | --- | --- |
| Alosztályok | nincs Eldritch Knight, Champion, Life Domain; 3. szinttől a karakter fél | nagy |
| Alfajok | nincs hegyi törpe, magaself (főleg 2014) | közepes |
| Vezetett szintlépés | a szintet kézzel írod át; nincs HP-, ASI- / feat- és varázslat-lépés. A képesség-alapértékek a lapon zárolva vannak, de megerősítéssel feloldhatók (csak a felületen, a szerver nem tiltja): a szintlépéssel a feloldás megszűnik | közepes–nagy |
| Ismert / előkészített varázslatok száma | a listáról bármennyi felvehető | kicsi–közepes |
| Kezdő felszerelés | az osztály és a háttér nem ad csomagot | közepes |
| Jártasságok | fegyver, páncél, szerszám, nyelv nincs számolva | közepes |

### Harc

- Harci feat-ek: Great Weapon Master, Sharpshooter, Lucky.
- Fegyver-mesterség: **kész** a Vex, Sap, Graze, Topple; a Push, Slow, Cleave, Nick csak naplóbejegyzés. A mesterség minden fegyverre hat, a választott fegyverfajtákat nem követi; a Vex / Sap a következő támadásig (vagy a harc végéig) él, nem kör végéig.
- Mágikus tárgyak: **kész** néhány gyakori tárgy és a +N fegyver. A többi tárgy, a töltetek, a varázstárgyak sebzés-extrái (pl. Flame Tongue) és a +N páncél (a lap AC-mezőjébe kell írni) nincs.
- Osztályképességek kiadásonként (Düh, Második szél): most egy közös tábla.

### DM

- **Bestiary a 2014-es és 2024-es szabályokhoz** (Monster Manual): a könyv-csomagokban alig van szörny. A letöltött wikikben nincs bestiary, előbb az adat forrását kell tisztázni.
- Találkozó-nehézség számítása.

### Könyvek kezelése

- Keresés a szabályokban játék közben (varázslat, tárgy, feat, állapot egy helyen).
- Homebrew a felületen: saját faj, háttér, feat, varázslat.
- Új világ létrehozása a világszerkesztőben.

### Javasolt sorrend

1. Monster Manual import (ettől lesznek játszhatók a nem WoW-os asztalok).
2. Vezetett szintlépés alosztályokkal.
3. Mágikus tárgyak hatása és a fegyver-mesterség.

Előtte egy végigjátszott ülés a hoston megmutatja, mi zavar valójában. A sorrendet eldönti: melyik kiadással játszunk (2014, 2024, WoW), és a játékos- vagy a DM-oldalt erősítjük.

## Legnagyobb hatású következő lépések

1. **Google-belépés** (Gmail-azonosítás) a felhasználónév és jelszó mellé vagy helyett; a munkamenet-réteg (`accounts.ts`) fogadja az OAuth-azonosságot.
2. **(Kész: SQLite a fiókoknak, karaktereknek, kalandoknak, atlaszoknak, katalógus-módosításoknak és szerepeknek, a kaland állapota részekre bontva.)** Következő: a részek (tokenek, napló) soronkénti táblákba bontása, ha lekérdezés vagy statisztika kell hozzájuk.
3. **(Kész: világok és lexikonok telepítése és frissítése .zip csomagból, fajjal, osztállyal és képpel; lásd `docs/PACKS.md`.)**
4. (Kész: kaland kivitele és betöltése, beolvasztása meglévőbe, kilépés és eltávolítás, aláírt képkulcsok.)
5. A közös típusok (`Token`, `MonsterDef`) általánosítása, hogy egy új rendszer (Shadowrun, Trench Crusade) ne az 5e mezőin át dolgozzon; érdemes az adatbázis-sémával együtt tervezni.
6. (Kész: reteszelt ajtó, zár és kulcs, a sablonok és zónák megállnak a falon.) ESLint és kliens-tesztek is vannak már.
