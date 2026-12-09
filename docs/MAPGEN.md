# Térképgenerátor (biomok)

A világszerkesztő **Térképek** fülén egy harci térkép alatt a **🎲 Térkép generálása** panel egy kész, játszható pályát készít: **kép + hexa-terep + belépési pont** egyben. A beállítások: biom, **stílus**, oszlop/sor, láb / mező, seed, három csúszka (fa/szikla, aljnövényzet/sás, víz), a **fák mérete** (50–160%) és a **Díszek** kapcsoló sűrűség-csúszkával (25–200%). A seed egy szöveg vagy szám: ugyanaz a seed ugyanazt a térképet adja; a 🎲 gomb újat sorsol. Az **Alkalmaz** a térkép képét és terepét lecseréli (rákérdez), utána a megszokott terepszerkesztővel kézzel javítható.

## Miért egységes a kinézet

Minden biomot **ugyanaz a renderer** fest (`shared/src/mapgen/render.ts`): fény északnyugatról, ugyanaz az árnyalás, kontúr, árnyék és sprite-méret, a határok zajjal torzítva (szerves, nem hatszögletű). A biom csak palettát és sprite-fajtát ad. A terep és a kép ugyanabból a magból készül, ezért a kép mindig egyezik a járható réteggel.

## Stílus: rajzfilmes és realisztikus

A **Stílus** választó két kinézetet ad ugyanazokra a biomokra és ugyanarra a terepre (`style: 'cartoon' | 'realistic'` a `renderMap`-ben, az alap a rajzfilmes). Mindkettőt ugyanaz a fény (északnyugat) és ugyanaz a sprite-méret jellemzi, így egy stílusban a térképek egységesek.

- **Rajzfilmes** (`render.ts`): kontúr a terepek határán, lapos, gömbszerűen árnyalt sprite-ok, tiszta színek.
- **Realisztikus** (`render-real.ts`): nincs kontúr, a terepek zajos, puha átmenettel olvadnak egymásba; többléptékű textúrájú talaj (foltok, csupasz föld, fűszálak); a víz a parton átlátszó, iszapos fenékkel, a közepén sötét, csillanásokkal; a fák több száz lombfoltból állnak, hosszú lágy árnyékkal; a sziklák lapokra bontottak; a színek kissé fakítottak. Lassabb: a 60×45-ös játszható kép néhány másodperc.

## Fák mérete és díszek

- **Fák mérete:** csak a képet érinti, a terepet nem. A kisebb fák több is jut egy mezőre (50–60%-nál három), így a kis fás erdő sűrű marad; a nagyobbak ráléphetnek a szomszéd mezőre is (a járhatóságot mindig a terep adja, nem a kép).
- **Díszek:** biomspecifikus apróságok és kellékek, csak díszek (a járhatóságot nem érintik). Erdő: virág, páfrány, gomba, kidőlt fa, tuskó, ritkán csont; mocsár: gomba, kidőlt fa, tuskó, páfrány, csontváz; mező: sok virág, ritkán tuskó, rönk, csont; sivatag: kaktusz, csontváz, szarvas koponya, száraz rönk. A kapcsoló kikapcsolva egyetlen díszt sem rajzol (a kép ettől tisztább), a sűrűség-csúszka a biom alapgyakoriságát szorozza. A díszek helye a seedből jön: ugyanaz a seed ugyanoda teszi őket.

## Hogyan működik

1. `generateTerrain` (`terrain.ts`): folyó két gázlóval → tavak → falak → nehéz terep (a falak és a víz mellé gyűlik). A rétegek **arányra** (nem küszöbre) készülnek, így a „fal 30%" tényleg ~30%. Ami nem a legnagyobb járható darab, azt a biom „zsebe" tölti ki (erdő: fa, mocsár: víz): a térkép mindig egy összefüggő darab. A belépő az alsó sorok nyílt mezőjén áll.
2. `renderMap` (`render.ts`): RGBA képpontok, DOM nélkül. A böngésző canvasra teszi (előnézet 7 px/hexa, játszható kép legfeljebb 26 px/hexa, JPEG ≤ 8 MB), és a szokásos kép-feltöltéssel kerül az atlaszba.

## Új biom

A biom **adat** (`shared/src/mapgen/biomes.ts`, `BiomeDef`), a `BIOMES` listába kerül, a renderer és a generátor nem változik:

- `labels`: a három csúszka neve a szerkesztőben.
- `gen`: blobméret, a fal / nehéz terep / víz alaparánya, van-e folyó, mire hajlik a térkép széle (`wall` / `water` / `none`), mivé váljanak az elérhetetlen zsebek.
- `style`: a talaj két árnyalata, a fal fajtája (`canopy`, `deadtree`, `rock`) és színei, a nehéz terep fajtája (`bush`, `reeds`, `rubble`, `dune`) és színei, víz (sekély, mély, hab), díszek a talajon és a vízen (`flower`, `pebble`, `tuft`, `lily`, `cactus`, `log`, `stump`, `mushroom`, `fern`, `bones`, `skull`), mindegyik saját gyakorisággal (`density`), így biomonként más a kínálat.

Jelenleg: **erdő**, **mocsár**, **mező** (virágos rét, sziklakibúvások, patak) és **sivatag** (dűnék, vörös sziklák, kaktuszok, oázis). Egy új biom a meglévő sprite-fajtákból (`canopy`, `deadtree`, `rock`, `bush`, `reeds`, `rubble`, `dune`; díszek: `flower`, `pebble`, `tuft`, `lily`, `cactus`, `log`, `stump`, `mushroom`, `fern`, `bones`, `skull`) csak adat; új sprite-fajta (pl. pálma, hó, jég) a `render.ts` `drawWall` / `drawDifficult` / `drawScatter` függvényeibe kerül.

## Korlátok

- A generált kép tiszta, egységes, kissé „festett csempe" stílusú, nem a könyv kézzel festett térképe. Textúrával / sprite-lappal (CC0) a renderer bővíthető.
- Szabadtéri generátor: barlang / épület (szobák és folyosók, ajtók) még nincs.
- A generátor a szerkesztőben fut (böngésző); a szerver csak a kész képet és terepet tárolja.
