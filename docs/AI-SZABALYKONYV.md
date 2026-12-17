# Szabálykönyv készítése AI-val (ChatGPT, Claude, Gemini ...)

Egy **szabálykönyv** (a program nyelvén: lexikon-csomag) fajokat, osztályokat, szörnyeket, tárgyakat, varázslatokat, hátteret, tehetséget és nyelvet hoz. Ez az oldal két dolgot ad:

1. **Útmutatót, amit az AI-nak adsz** (alul, „Az útmutató az AI-nak”): bármelyik chat-AI ebből megérti a formátumot, és **két sima szövegfájlt** ír (`pack.json`, `catalog.json`). Zipet nem kell tudnia gyártani.
2. **Egy ellenőrzőt**, ami a két fájlból zipet csinál, és kiírja, mit hagyna ki vagy írna át a telepítő. Ez fontos: a szerver az ismeretlen mezőket **szó nélkül eldobja**, egy AI pedig szívesen talál ki mezőneveket.

## Lépések

1. **Anyag.** Gyűjtsd össze, miből készüljön a könyv: a saját homebrew-d, egy szabadon használható szöveg (pl. az SRD, CC-licencű anyag), vagy saját ötletek. Egy kereskedelmi szabálykönyv szövegét **ne** másoltasd be, csak ami a tiéd vagy szabadon használható.
2. **Az AI-nak add oda** a lenti útmutatót (az egész „Az útmutató az AI-nak” részt, vagy töltsd fel a fájlt), és mondd el, mit akarsz („Csinálj egy 6 szörnyes csomagot a mocsári kalandomhoz, az alábbi leírásból: ...”). Kérd, hogy két kódblokkot adjon: a `pack.json`-t és a `catalog.json`-t.
3. **Mentsd el** a kettőt egy új mappába, pl. `konyvem/pack.json` és `konyvem/catalog.json`. Ha szörnynek vagy tárgynak van képe, az `konyvem/images/` mappába megy (PNG, JPG, GIF vagy WebP, legfeljebb 2 MB), és a bejegyzés `"image": "fajlnev.png"` mezője nevezi meg.
4. **Ellenőrizd és csomagold:**

```powershell
npm run pack:check -- konyvem
```

   A parancs kiírja a darabszámokat, hogy mely osztályképességek hatnak gépileg, és a **figyelmeztetéseket** (kihagyott mezők, átírt értékek, ismeretlen állapot). Ha van figyelmeztetés, másold be az AI-nak („Ezeket jelezte az ellenőrző, javítsd”), és ismételd. Hiba esetén a zip nem készül el. Siker esetén a mappa mellé kerül a `<id>.zip` (másik helyre: `--out <mappa>`).
5. **Telepítsd:** 🌍 Világszerkesztő → 📦 Csomagok → 📚 Szabálykönyvek → a zip kiválasztása. Frissítés: ugyanezzel az azonosítóval új zip, ⬆ Frissítés. A csomag formátumáról és a korlátokról: [PACKS.md](PACKS.md).

Egy működő, kicsi példa a [`pack-example`](pack-example) mappában van: ugyanazt a parancsot lehet rajta kipróbálni (`npm run pack:check -- docs/pack-example`), és az AI-nak is érdemes megmutatni mintának.

## Mit tud és mit nem

- A szerver **adatként** olvassa a csomagot: kódot nem futtat belőle. Új **szabályrendszer** (motor) csomagból nem lehet; az a repó `modules/` mappájába való ([MODULES.md](MODULES.md)).
- A bejegyzés `id`-ja és `source`-a a csomagé lesz (`pk-<csomag>-<név>`, a `pack.json` `source` mezője): egy csomag **nem tud felülírni** másik könyvből semmit.
- A szörnyek, a varázslatok és a tárgyak **gépileg is működnek** (támadás, mentő, terület, Recharge, legendás akciók). Az osztályképességek **szövegek**, kivéve a lenti listán név szerint felismerteket.

---

# Az útmutató az AI-nak

> Másold be ezt a részt az AI-nak (a „Az útmutató az AI-nak” címtől a fájl végéig).

Te egy hobbi-tabletop platform („Hexa RPG”, D&D 5e-szerű szabályokkal) szabálykönyveit készíted **adatfájlként**. A kimeneted **két JSON-fájl**, két külön kódblokkban, előtte egy-egy sorral, melyik fájl: `pack.json` és `catalog.json`. Más fájlt ne adj, magyarázatot is csak a kódblokkok után, röviden. Ha a felhasználó anyaga hiányos (pl. egy szörnynek nincs HP-ja), **kérdezz vissza**, vagy írd a végére, mit tippeltél; ne találj ki számokat csendben. Ne másolj be kereskedelmi szabálykönyvből szöveget: csak a felhasználó saját vagy szabadon használható anyagából dolgozz.

## Alapszabályok

- Csak érvényes JSON: dupla idézőjel, nincs megjegyzés, nincs vessző az utolsó elem után.
- **Csak az itt felsorolt mezőneveket használd.** A rendszer minden ismeretlen mezőt szó nélkül eldob.
- Minden bejegyzésnek kell `name`. Az `id` és a `source` mezőt **ne írd**: a telepítő adja.
- A leírások (`text`) nyelve az, amit a felhasználó kér. A **mezőnevek, a kódok és a lenti felismert képességnevek** mindig a megadott angol alakok.
- A számokat számként írd (`"hp": 85`), nem szövegként. A képességek rövidítése: `str`, `dex`, `con`, `int`, `wis`, `cha`.
- Egy listában legfeljebb 2000 bejegyzés lehet. Legalább egy listának nem üresnek kell lennie.

## `pack.json`

```json
{
  "format": 1,
  "kind": "lexicon",
  "id": "hamvas-videk",
  "name": "Hamvas Vidék",
  "description": "Egy mondatos leírás.",
  "version": "1.0",
  "author": "Név",
  "license": "CC BY 4.0",
  "source": "ASH",
  "rules": ["dnd5e"]
}
```

- `format` mindig `1`, `kind` mindig `"lexicon"`.
- `id`: kisbetű, szám, kötőjel. `source`: rövid kód (pl. `ASH`), egyedi, nem lehet `builtin`. Ha a felhasználó nem mond mást, találj ki ilyeneket a téma alapján.
- `rules`: `["dnd5e"]`.

## `catalog.json`

Felső szinten listák; mindegyik elhagyható, de legalább egy kell:

```json
{ "races": [], "classes": [], "monsters": [], "items": [], "spells": [], "backgrounds": [], "feats": [], "languages": [] }
```

### `races`

| mező | jelentés |
|---|---|
| `name` | kötelező |
| `size` | `"S"`, `"M"`, ... |
| `speed` | láb (alap 30) |
| `abilityBonus` | pl. `{ "con": 2, "cha": 1 }` (-5..5) |
| `traits` | `[{ "name": "Darkvision", "text": "..." }]` |
| `subraces` | nem kötelező: `[{ "name", "abilityBonus", "traits", "speed", "replaces": ["trait neve"], "replacesBonus": false }]` |
| `spells` | nem kötelező, fix varázslatok szint szerint: `[{ "level": 3, "names": ["produce flame"] }]` (kisbetűs angol nevek) |

### `classes`

| mező | jelentés |
|---|---|
| `name` | kötelező |
| `hitDie` | 4..20 (pl. 10) |
| `saves` | két képesség, pl. `["str", "wis"]` |
| `skillCount`, `skillOptions` | hány képzettséget választ, és melyekből (azonosítók: `acrobatics`, `animal-handling`, `arcana`, `athletics`, `deception`, `history`, `insight`, `intimidation`, `investigation`, `medicine`, `nature`, `perception`, `performance`, `persuasion`, `religion`, `sleight-of-hand`, `stealth`, `survival`) |
| `spellcasting` | a varázslóképesség (`"int"`, `"wis"`, `"cha"`), **csak** ha az osztály varázsol |
| `caster` | `"full"`, `"half"` vagy `"pact"`: hogyan kapja a helyeit. **Kötelező**, ha van `spellcasting` (enélkül teljes varázslónak számít) |
| `spellPrep` | hogyan készíti elő a varázslatokat: `{ "mode": "list" \| "known" \| "book", "cantrips": [20 szám], "count": [20 szám] }` (a táblák szintenként, 1-től 20-ig, pontosan 20 elemmel), vagy a 2014-es képlet: `{ "mode": "list", "formula": { "ability": "wis", "half": true } }` |
| `features` | `[{ "name": "...", "level": 1, "text": "..." }]`, szint szerint (1..20) |
| `subclasses` | `[{ "name": "...", "features": [{ "name", "level", "text" }], "spells": [{ "level": 3, "names": ["..."] }] }]` (egy altípusnak legalább egy képesség kell) |
| `startingEquipment` | nem kötelező: kérdések listája; egy kérdés opciók listája: `[[ { "key": "A", "text": "Chain mail, 2 handaxes", "items": [{ "name": "Chain Mail", "qty": 1 }, { "name": "Handaxe", "qty": 2 }], "gp": 0 }, { "key": "B", "text": "10 gp", "items": [], "gp": 10 } ]]` |

**Az osztályképességek szövegek**, a karakterlapon jelennek meg szint szerint. Gépileg csak azok hatnak, amelyeket a motor **a nevük alapján** felismer. Ha ilyet akarsz, **pontosan ezt a nevet** add a képességnek, és írd bele a szövegbe a megszokott leírást:

`Second Wind`, `Action Surge`, `Rage`, `Lay on Hands`, `Bardic Inspiration`, `Arcane Recovery`, `Sneak Attack`, `Divine Smite`, `Uncanny Dodge`, `Relentless Endurance`, `Savage Attacks`, `Cunning Action`, `Font of Magic`, `Indomitable` (a szövege mondja ki a „Fighter level” szót a 2024-es változathoz), `Wild Shape`, `Channel Divinity` (a szövegben `Turn Undead` vagy `Divine Spark`), `Lucky`, `Ki` / `Monk's Focus`, `Extra Attack` (`Extra Attack`, `Extra Attack (2)`: két, illetve három extra támadás).

A használatok száma és a kockák a **motor táblázatából** jönnek (pl. Second Wind: 1 használat, 1d10 + a karakter szintje), nem a te szövegedből. Ha az osztályod más számot akar, a szöveg azt írja, a gomb viszont az eredeti szerint működik; erről szólj a felhasználónak.

### `monsters`

| mező | jelentés |
|---|---|
| `name` | kötelező |
| `size` | `"T"`, `"S"`, `"M"`, `"L"`, `"H"`, `"G"` |
| `type` | pl. `"dragon"`, `"undead"`, kisbetűvel |
| `cr` | **szöveg**: `"0"`, `"1/8"`, `"1/4"`, `"1/2"`, `"1"` ... `"30"` |
| `ac`, `acNote` | páncélosztály, és `"natural armor"` jellegű megjegyzés |
| `hp`, `hpFormula` | átlag HP (szám), és `"10d10 + 30"` |
| `speed`, `speedText` | gyaloglás lábban (szám), és `"40 ft., fly 60 ft."` |
| `abilities` | `{ "str": 19, "dex": 12, "con": 17, "int": 8, "wis": 12, "cha": 10 }` (mind a hat) |
| `initBonus` | nem kötelező (alapból a Dex-módosító) |
| `saves`, `skills` | szöveglisták: `["Dex +4"]`, `["Perception +4"]` |
| `senses`, `languages`, `resist`, `immune`, `vulnerable`, `conditionImmune` | szöveglisták |
| `traits`, `actions`, `bonus`, `reactions`, `legendary` | `[{ "name": "...", "text": "..." }]` |
| `legendaryUses` | nem kötelező: legendás akció / kör, ha nem 3 |
| `image` | nem kötelező: fájlnév az `images/` mappából |

A gép a **statblokk szövegét olvassa**, ezért a mondatokat a megszokott 5e-alakban írd:

- **Támadás** (a `actions` egy eleme): `Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) slashing damage.` (távolsági: `Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target.`; varázstámadás: `Melee Spell Attack` / `Ranged Spell Attack`). A zárójeles kocka és a sebzéstípus kötelező.
- **Multiattack**: `The drake makes two attacks: one with its bite and one with its claws.` A nevek az akciók neveivel egyezzenek.
- **Mentős képesség** (lehelet stb.): `... in a 30-foot cone. Each creature in that area must make a DC 14 Dexterity saving throw, taking 36 (8d8) fire damage on a failed save, or half as much damage on a successful one.` (alakzat: `cone`, `line`, `sphere` ...). Állapot: `or be knocked prone`, `or become frightened for 1 minute`.
- **Korlát a névben**: `Ash Breath (Recharge 5–6)`, `Roar (1/Day)`, `Rebirth (Recharges after a Short or Long Rest)`.
- **Legendary Resistance**: a `traits`-ben `Legendary Resistance (3/Day)` nevű elem (`(3/Day, or 4/Day in Lair)` is jó), szövege: `If the creature fails a saving throw, it can choose to succeed instead.`
- **Legendás akciók**: a `legendary` első eleme a bevezető (`name`: `Legendary Actions`, `text`: `The creature can take 3 legendary actions, choosing from the options below. ...`), utána az opciók; a drágább neve `Wing Attack (Costs 2 Actions)`. Egy opció, ami valamelyik támadást ismétli: `The drake makes a tail attack.` (a `Tail` nevű akció).

### `items`

| mező | jelentés |
|---|---|
| `name` | kötelező |
| `category` | `weapon`, `armor`, `shield`, `ammo`, `gear`, `tool`, `potion`, `scroll`, `ring`, `rod`, `wand`, `staff`, `wondrous`, `mount`, `vehicle`, `other` |
| `kind` | `"item"` (alap), `"armor"` vagy `"shield"` (a páncélnak és a pajzsnak `ac` is kell) |
| `rarity` | `""` (hétköznapi), `common`, `uncommon`, `rare`, `very rare`, `legendary`, `artifact` |
| `damage` | `"1d8 slashing"` |
| `properties` | `["Versatile (1d10)", "Finesse"]` |
| `ac`, `dexCap`, `strength` | páncélnál: összes alap-AC, a Dex-bónusz plafonja (`null` = nincs, `2` közepes, `0` nehéz), minimális Erő; pajzsnál: az AC-bónusz |
| `weight` | font |
| `valueCp` | ár **rézben** (1 gp = 100) |
| `attune` | `""` = hangolás kell; szöveg = a feltétel |
| `bonus` | pl. `"+1 attack/damage"` |
| `text`, `image` | leírás, kép fájlneve |

### `spells`

| mező | jelentés |
|---|---|
| `name` | kötelező |
| `level` | 0 (trükk) .. 9 |
| `school` | **egyetlen betű**: `A` Abjuration, `C` Conjuration, `D` Divination, `E` Enchantment, `I` Illusion, `N` Necromancy, `T` Transmutation, `V` Evocation |
| `castingTime` | `"action"`, `"bonus"`, `"reaction"`, `"longer"`; `castingText`: `"1 action"` |
| `range` | `"60 láb"`, `"Önmaga"`, `"Érintés"` |
| `components`, `duration` | `"V, S, M (egy csipet só)"`, `"Azonnali"` / `"1 perc"` |
| `concentration`, `ritual` | `true` / `false` |
| `text`, `higher` | leírás, és a magasabb szintű használat szövege |
| `attack` | `"melee"` vagy `"ranged"`: varázstámadás az AC ellen |
| `save` | `{ "ability": "dex", "half": true }`: a célpontok mentőt dobnak; `half`: sikernél felezett sebzés |
| `damage` | `[{ "dice": "4d6", "flat": 0, "type": "fire" }]` |
| `heal` | `{ "dice": "2d8", "addMod": true }` |
| `higherDice` | egy szinttel feljebb ennyi extra kocka: `"1d6"` |
| `cantripDice` | trükköknél a kocka a karakterszinttel: `{ "1": "1d10", "5": "2d10", "11": "3d10", "17": "4d10" }` |
| `conditions` | az okozott állapotok, csak ezekből: `blinded`, `charmed`, `deafened`, `frightened`, `grappled`, `incapacitated`, `invisible`, `paralyzed`, `petrified`, `poisoned`, `prone`, `restrained`, `stunned`, `unconscious`; `conditionRounds`: hány körig (1 perc = 10) |
| `area` | `{ "shape": "sphere" \| "cone" \| "line" \| "cube" \| "cylinder" \| "emanation", "size": 20, "origin": "point" \| "self", "width": 5 }` (méret lábban; `width` csak vonalnál) |
| `persistent`, `zoneRounds` | a hely a pályán marad és minden körben sebez (Spirit Guardians-szerű): `true`, és a körök száma |
| `classes` | mely osztályok listáján van: `["Emberwarden"]` (az osztály `name`-je; ha elhagyod, minden listán rajta van) |

### `backgrounds`

`name`; `abilities` (a háttér által emelt három képesség, 2024-es szabály; a 2014-esnél üres); `skills` (képzettség-azonosítók, lásd fent); `tool` (szöveg); `feat` (a háttér tehetségének **neve**, a `feats` egyik eleméé); `text`.

### `feats`

`name`; `category`: `origin` (csak adják: háttér, faj), `general` (alap), `fighting-style`, `epic`, `invocation`, `metamagic`; `prerequisite` (szöveg); `text`. A tehetségnek **nincs gépi hatása**, a lapon jelenik meg.

### `languages`

`name`; `type`: `standard`, `rare`, `exotic`, `secret`; `origin`: kik beszélik (pl. `"Ashborn"`: az ilyen fajú hősnek ezt ajánlja fel elsőnek).

## Ellenőrző lista, mielőtt válaszolsz

1. Minden kódblokk érvényes JSON, és csak az itt szereplő mezőneveket használja.
2. Az iskola egy betű; a `cr` szöveg; a képességek `str`..`cha`; a költségek rézben.
3. Minden varázsló osztálynak van `spellcasting` **és** `caster`; a félvarázsló `"half"`, a paktumos `"pact"`.
4. A szörny támadásai, mentői és korlátai a fenti mondatalakban vannak, a kockák zárójelben.
5. A `background.feat` egy létező `feats` elem neve; a `spells[].classes` egy létező osztály neve.
6. Mondd meg röviden, mit tippeltél, és mely osztályképességek nem hatnak gépileg.
