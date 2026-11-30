// Demo content: a multi-scene adventure ("The Defias Brotherhood"), maps with pins and a party of adventurers.
// The story is original text inspired by public Warcraft lore; monsters and items come from the imported WoW catalog.

export const ADVENTURE_NAME = 'A Defias Testvériség árnyékában';

export const BACKSTORY = `Stormwind újjáépítése éveken át tartott. A munkát a kőművesek és bányászok ezrei végezték, ám amikor a falak elkészültek, a nemesek megtagadták a bérüket. A kiábrándult mesterek maszkot húztak, és megalapították a Defias Testvériséget. Vezetőjük, Edwin VanCleef, egykor tisztességes kőműves volt, ma az Elwynn-erdő és Westfall réme.

A Testvériség a Moonbrook mellett elhagyott bányából indul rajtaütéseire. Aki a mélyébe merészkedik, hamar rájön, hogy a bánya titkos műhelyt, hajójavító dokkot és egy föld alatti kalózhajót rejt. A járókelők szerint az éjszakai kalapálás nem csak a bányászoké.

Az Aranyfa fogadó asztalánál a hírek gyorsan terjednek, és a Stormwindi Őrség jutalmat ígér mindenkinek, aki véget vet a fosztogatásnak.`;

export const HANDOUT = {
  title: 'Levél a Stormwindi Őrségtől',
  text: `„Bátor kalandozók!

A Defias Testvériség elfogta a Stormwindba tartó karavánok felét. Az Őrség emberei kevesen vannak, a nemesek pedig nem hajlandók fizetni a védelemért. Ha véget vettek a fosztogatásnak, a Város hálás lesz: 300 arany jár a csapatnak, és az Őrség kapitánya személyesen is köszönetet mond.

A bánya a Moonbrook-i úton található. Vigyázzatok: a Testvériség gépeket is használ, VanCleef pedig nem hagy kegyelmet.

– Marcus Jonathan hadnagy, Stormwindi Őrség”`,
};

export interface SceneSpec {
  id: string;
  title: string;
  story: string;
  readAloud: string;
  hints: string[];
  encounters: { monster: string; count: number; hidden?: boolean }[];
  /** Where on the battle map picture (Deadmines) the encounter starts: fractions of its width / height. */
  at?: { x: number; y: number };
  /** [item name candidates, qty, note] – the first candidate found in the catalog is used, otherwise a custom item. */
  loot: { names: string[]; qty?: number; note?: string }[];
}

export const SCENES: SceneSpec[] = [
  {
    id: 'sc-fogado',
    title: 'Az Aranyfa fogadó',
    story:
      'Goldshire fogadója, ahol a csapat összeismerkedik. A fogadós, Tilda néni szívesen mesél a Defias-rablásokról, ha a vendégek rendelnek valamit. Egy törpe bányász, Brogg, részegen mutogat egy Defias-jelvényt, amelyet a bánya közeléből szedett fel. A jelenet szerepjátékra épül: a játékosok kérdezhetnek, kocsmai vitába keveredhetnek, és eldönthetik, merre induljanak. Ha valaki Meggyőzés-próbát dob (DC 12), Brogg elárulja, hogy a bánya bejáratát a Moonbrook-i út végén kell keresni.',
    readAloud:
      'Az Aranyfa fogadóban meleg a fény és erős a sör szaga. A kandalló mellett törpe bányász hajol egy szakadt jelvény fölé, a pult mögött pedig a fogadós halkan beszél a vendégekkel. Amikor beléptek, minden fej felétek fordul, majd lassan visszatérnek a beszélgetések.',
    hints: [
      'A fogadós szerint éjszaka kalapálás hallatszik a Moonbrook-i bánya felől.',
      'Brogg Defias-jelvénye vörös zsebkendő mintájú, és friss vér van rajta.',
      'Az Őrség hadnagya jutalmat ígért: 300 arany jár a csapatnak, ha véget vetnek a rablásoknak.',
    ],
    encounters: [],
    loot: [{ names: ['Potion of Rejuvenation'], qty: 2, note: 'Tilda néni ajándéka az induláshoz' }],
  },
  {
    id: 'sc-tavak',
    title: 'Az Eastvale-tó murlocjai',
    story:
      'A Moonbrook felé vezető út az Eastvale-tó partján halad. Egy murloc-horda költözött a partra, és a Defias-karavánokról szerzett holmikat gyűjtik a fészkükben. Négy ügyes murloc és egy jósló (Murloc Oracle) várja a csapatot. A jóst hallani lehet, mielőtt látni, ezért érdemes megadni a Hallgatózás-lehetőséget. A fészekben egy ládát találnak, amelyből kiderül, hogy a Testvériség a murlocoknak adott gyógyitalokat cserébe a csendért.',
    readAloud:
      'A tó vize olajos fényben csillog, a parton fonott fészkek és csontokból összerótt totemek állnak. A nádasban halk „mrgl-mrgl” hang válaszol a lépteitekre, majd több pár nagy, nedves szem tűnik fel a sötétben.',
    hints: ['A fészekben egy Defias-pecséttel lezárt láda áll.', 'A murlocok félnek a tűztől és a fényes fémtől.'],
    encounters: [
      { monster: 'Murloc Forager', count: 4 },
      { monster: 'Murloc Oracle', count: 1 },
    ],
    loot: [
      { names: ['Rope', 'Hempen Rope'], qty: 1, note: 'a fészekben találták' },
      { names: ['Potion of Rejuvenation'], qty: 1, note: 'a Defias-ládából' },
    ],
  },
  {
    id: 'sc-bejarat',
    title: 'A bánya bejárata',
    story:
      'A Moonbrook-i bánya kapuja félig beomlott, de az őrök ösvényt vágtak a romok között. Az előcsarnokban Rhahk’Zor, a brutális művezető tartja rendben a Testvériség rabszolgáit, egy fel imp kíséretében, amely a szomszéd barlangban őrködik. A művezető csak akkor támad, ha a csapat átlépi a vörös vonalat; egy ügyes Ravaszság-próbával (DC 14) észrevétlenül elosonhatnak mellette.',
    readAloud:
      'A bánya szája fekete torokként nyílik a hegyoldalban. Odabent nehéz levegő, vas- és olajszag. A falon láncok csörögnek, egy mély hang pedig ordít: „Dolgozni! Aki megáll, azt eltemetem!”',
    hints: [
      'A falra kréta-rajz van: a Testvériség jele, alatta egy nyíl a műhely felé.',
      'A rabszolgák egyike suttogva elárulja, hogy VanCleef a hajón alszik.',
    ],
    encounters: [
      { monster: "Foreman Rhahk'Zor", count: 1 },
      { monster: 'Fel Imp', count: 1 },
    ],
    at: { x: 0.2, y: 0.6 }, // the mast room
    loot: [{ names: ['Torch'], qty: 5, note: 'a művezető kamrájából' }],
  },
  {
    id: 'sc-muhely',
    title: 'Sneed gépműhelye',
    story:
      'A bánya mélyén Sneed, a gnóm mérnök a gépműhelyben épít és javít. Az óriási fakitermelő gépe (Sneed’s Shredder) ellenséges mozgásra aktiválódik. A műhelyben ládák, hordók és csörgő fogaskerekek állnak: az ügyes játékosok ezekkel akadályt építhetnek, vagy a gép karjait elakaszthatják. A hordókban nyers olaj van, és tűz hatására robbanhat (3d6 tűzsebzés a szomszédos mezőkön).',
    readAloud:
      'A járat hirtelen tágul, és egy hatalmas műhelybe értek. Fogaskerekek csikorognak, gőzfelhők szállnak, a központban pedig egy fakitermelő gép ágaskodik, penge-karjai fenyegetően forognak. Valahol egy gnóm hangja kiabál: „Nem eladó! Nem eladó!”',
    hints: [
      'Az olajoshordók tűz hatására robbannak: 3d6 tűzsebzés a szomszédos mezőkön.',
      'A gép leállítható a hátoldalán lévő karral (Ügyesség-próba, DC 15).',
    ],
    encounters: [{ monster: "Sneed's Shredder", count: 1 }],
    at: { x: 0.324, y: 0.826 }, // the goblin foundry
    loot: [
      { names: ["Thieves' Tools", 'Thieves Tools'], qty: 1, note: 'Sneed szerszámkészlete' },
      { names: ['Studded Leather Armor', 'Leather Armor'], qty: 1, note: 'egy Defias-őr páncélja' },
      { names: ['Goblin Jumper Cables'], qty: 1, note: 'Sneed fiókjából' },
    ],
  },
  {
    id: 'sc-hajo',
    title: 'A kalózhajó',
    story:
      'A bánya legmélyén egy föld alatti öböl nyílik, ahol a Testvériség hajója horgonyoz. Greenskin kapitány és két murloc-matróz őrzi a fedélzetet. A csapat választhat: megrohamozzák a hajót a stégről, vagy a vízen át (Atlétika, DC 13) megkerülik. A kapitány kiabálva riasztja VanCleefet, ezért ha a harc elhúzódik, a következő jelenet ellenfele már készülődve vár.',
    readAloud:
      'A barlang tágul, és egy föld alatti öböl tárul fel. A víz sötét és mozdulatlan, a stégnél pedig egy rozzant kalózhajó ringatózik, fedélzetén lámpások égnek. Valaki a korlátról lenéz, és rátok kiált: „Betolakodók! Riadó!”',
    hints: ['A fedélzeten rövid kötélhíd vezet a hajó hátsó kabinjához.', 'Greenskin kapitány nyakában kulcs lóg: VanCleef kabinjának kulcsa.'],
    encounters: [
      { monster: 'Captain Greenskin', count: 1 },
      { monster: 'Murloc Forager', count: 2 },
    ],
    at: { x: 0.78, y: 0.55 }, // the Juggernaut
    loot: [
      { names: ['Shield'], qty: 1, note: 'a kapitány pajzsa' },
      { names: ['Potion of Rejuvenation'], qty: 2, note: 'a hajó raktárából' },
    ],
  },
  {
    id: 'sc-vancleef',
    title: 'VanCleef kabinja',
    story:
      'Edwin VanCleef a hajó hátsó kabinjában várja a csapatot. Nem ostoba: a kabin padlóján szúrós csapdák vannak, és két szolgát (egy Voidwalkert és egy Fel Impet) hívott magához. VanCleef tárgyalni is hajlandó, ha a csapat a nemesek igazságtalanságáról beszél; egy ügyes Meggyőzés-próbával (DC 17) elérhető, hogy ne vérontás legyen a vége. Ha a csapat megöli, a Testvériség szétszéled; ha életben hagyja, rendíthetetlen szövetségest nyernek.',
    readAloud:
      'A kabin ajtaja nyikorogva nyílik. Odabent térképek és hajózási jegyzetek borítják a falakat, az asztalnál pedig egy kemény arcú férfi áll, vörös kendővel. „Vártalak titeket” – mondja halkan. – „Tudom, ki küldött. Ha meghallgattok, talán nem kell vérnek folynia.”',
    hints: ['A kabin padlóján szúrós csapdák vannak (Észlelés, DC 14).', 'VanCleef asztalán egy levél: a nemesek kifizetését igazolja, de soha nem fizettek.'],
    encounters: [
      { monster: 'Edwin VanCleef', count: 1 },
      { monster: 'Voidwalker', count: 1 },
    ],
    at: { x: 0.775, y: 0.41 }, // VanCleef's cabin
    loot: [
      { names: ['Defias Leather'], qty: 1, note: 'VanCleef saját páncélja' },
      { names: ['Shadowfang'], qty: 1, note: 'a kabin ládájából' },
    ],
  },
  {
    id: 'sc-epilogus',
    title: 'Epilógus: Stormwind hálája',
    story:
      'A csapat visszatér Stormwindba. A jutalmat a Stormwindi Őrség kapitánya adja át, és a nemesek is kénytelenek elismerni a hőstetteket. Ha VanCleef életben maradt, a Testvériség feloszlik, és a bányászok újra tisztességes bért kapnak. Az epilógusban a játékosok döntéseik következményeit élik át, és új kalandok szálai is megjelennek: Westfall, Redridge és a Vörös Gerinc rejtélyei.',
    readAloud:
      'Stormwind kapui szélesre tárulnak előttetek. A járókelők tapsolnak, a katonák tisztelegnek. Az Őrség kapitánya egy nehéz erszényt nyújt át, a szemében hála és kimerültség keveredik. „Elwynn ma biztonságosabb” – mondja. – „De ez még nem a vég.”',
    hints: [
      'Az Őrség kapitánya említ egy új megbízást Westfallból: valaki eltünteti a gazdák termését.',
      'A nemesek közül valaki titokban kapcsolatban állt a Testvériséggel.',
    ],
    encounters: [],
    loot: [
      { names: ['@gold'], qty: 300, note: 'a Stormwindi Őrség jutalma (arany)' },
      { names: ['Hearthstone'], qty: 1, note: 'a kapitány ajándéka: hazatérés bárhonnan' },
    ],
  },
];

export interface PinSpec {
  title: string;
  x: number;
  y: number;
  kind: string;
  publicNote: string;
  note: string;
  revealed: boolean;
  scene?: string; // scene id the pin links to
}

export interface MapSpec {
  name: string;
  shared: boolean;
  /** Key of an official WoW book map (see import/maps.ts); used when `npm run import:maps` has been run. */
  real?: string;
  /** Generated stand-in used when the real image is not on this machine (its pins differ: fallbackPins). */
  fallback?: 'elwynn' | 'deadmines' | 'kingdoms';
  pins: PinSpec[];
  fallbackPins?: PinSpec[];
}

// Pin positions are fractions of the image (x: left→right, y: top→bottom); on the real maps they sit on the places
// the story talks about (Eastern Kingdoms in the south-east of the world map, the Deadmines' named halls).
export const MAPS: MapSpec[] = [
  {
    name: 'Azeroth világtérkép',
    shared: true,
    real: 'azeroth-player',
    fallback: 'kingdoms',
    pins: [
      {
        title: 'Stormwind',
        x: 0.79,
        y: 0.6,
        kind: 'castle',
        publicNote: 'Az emberek fővárosa, a kaland helyszíne: a környező Elwynn-erdő a külön térképen látható.',
        note: 'A Defias Testvériség az Elwynn-erdőben tanyázik.',
        revealed: true,
      },
      {
        title: 'Ironforge',
        x: 0.83,
        y: 0.53,
        kind: 'mountain',
        publicNote: 'A törpék hegyi fővárosa.',
        note: 'A hegy gyomrában gőzmozdonyok járnak.',
        revealed: true,
      },
      {
        title: 'Lordaeron',
        x: 0.824,
        y: 0.31,
        kind: 'town',
        publicNote: 'Az északi királyság, ma romokban.',
        note: 'Későbbi kampányszál: a Pestis földje.',
        revealed: true,
      },
      {
        title: 'Northrend',
        x: 0.49,
        y: 0.17,
        kind: 'danger',
        publicNote: 'A fagyos észak. Nagyon veszélyes.',
        note: 'A Lich King birodalma, egy későbbi kampány helyszíne.',
        revealed: true,
      },
      {
        title: 'Westfall',
        x: 0.775,
        y: 0.72,
        kind: 'quest',
        publicNote: 'Gazdák földje, nyugtalan hírekkel.',
        note: 'A kaland utáni lehetséges folytatás.',
        revealed: false,
      },
    ],
    fallbackPins: [
      { title: 'Stormwind', x: 0.55, y: 0.62, kind: 'castle', publicNote: 'Az emberek fővárosa, innen indul a kaland.', note: '', revealed: true },
      {
        title: 'Ironforge',
        x: 0.5,
        y: 0.42,
        kind: 'mountain',
        publicNote: 'A törpék hegyi fővárosa.',
        note: 'A hegy gyomrában gőzmozdonyok járnak.',
        revealed: true,
      },
      {
        title: 'Lordaeron',
        x: 0.56,
        y: 0.14,
        kind: 'town',
        publicNote: 'Az északi királyság, ma romokban.',
        note: 'Későbbi kampányszál: a Pestis földje.',
        revealed: true,
      },
      {
        title: 'Elwynn-erdő',
        x: 0.47,
        y: 0.55,
        kind: 'forest',
        publicNote: 'Stormwind környéke, a kaland helyszíne.',
        note: 'A Defias Testvériség erdeje.',
        revealed: true,
      },
      {
        title: 'Westfall',
        x: 0.42,
        y: 0.73,
        kind: 'quest',
        publicNote: 'Gazdák földje, nyugtalan hírekkel.',
        note: 'A kaland utáni lehetséges folytatás.',
        revealed: false,
      },
    ],
  },
  {
    name: 'Azeroth – DM változat',
    shared: false,
    real: 'azeroth-dm',
    pins: [],
  },
  {
    name: 'Elwynn-erdő',
    shared: true,
    fallback: 'elwynn',
    pins: [
      {
        title: 'Stormwind',
        x: 0.27,
        y: 0.09,
        kind: 'castle',
        publicNote: 'A fővárost védő falak és tornyok.',
        note: 'Ide térnek vissza a hősök az epilógusban.',
        revealed: true,
        scene: 'sc-epilogus',
      },
      { title: 'Északi Apátság', x: 0.15, y: 0.23, kind: 'town', publicNote: 'Béke és gyógyítás. A kezdő papok otthona.', note: '', revealed: true },
      {
        title: 'Goldshire – Aranyfa fogadó',
        x: 0.5,
        y: 0.52,
        kind: 'town',
        publicNote: 'Az út menti falu, a kaland kezdete.',
        note: 'Itt kezdődik az 1. jelenet.',
        revealed: true,
        scene: 'sc-fogado',
      },
      {
        title: 'Eastvale-tó',
        x: 0.75,
        y: 0.68,
        kind: 'danger',
        publicNote: 'A tavat murlocok lakják. Éjszaka veszélyes.',
        note: '2. jelenet: Murloc-horda.',
        revealed: true,
        scene: 'sc-tavak',
      },
      {
        title: 'Moonbrook-i bánya',
        x: 0.17,
        y: 0.75,
        kind: 'dungeon',
        publicNote: 'Elhagyott bánya, a Testvériség búvóhelye.',
        note: 'Itt kezdődik a 3. jelenet. A játékosok csak a Brogg-féle jelvény után tudják meg.',
        revealed: false,
        scene: 'sc-bejarat',
      },
      {
        title: 'Jasperlode-bánya',
        x: 0.87,
        y: 0.35,
        kind: 'secret',
        publicNote: 'Elfeledett ércbánya a hegyekben.',
        note: 'Kiegészítő helyszín: egy másik kaland kiindulópontja.',
        revealed: false,
      },
    ],
  },
  {
    name: 'A Halottbánya – DM térkép',
    shared: false,
    real: 'deadmines-dm',
    fallback: 'deadmines',
    pins: [
      {
        title: 'Bejárat – a bánya járatai',
        x: 0.12,
        y: 0.17,
        kind: 'dungeon',
        publicNote: 'A bánya beomlott kapuja.',
        note: 'A 3. jelenet kezdőpontja (Mine Tunnels).',
        revealed: false,
        scene: 'sc-bejarat',
      },
      { title: 'Beomlott folyosó', x: 0.4, y: 0.17, kind: 'danger', publicNote: '', note: 'Szűk átjáró, jó hely egy rajtaütéshez.', revealed: false },
      {
        title: 'Az árbocterem – a művezető',
        x: 0.2,
        y: 0.6,
        kind: 'danger',
        publicNote: '',
        note: 'Rhahk’Zor és a fel imp (3. jelenet).',
        revealed: false,
        scene: 'sc-bejarat',
      },
      {
        title: 'Goblin öntöde – Sneed műhelye',
        x: 0.32,
        y: 0.83,
        kind: 'danger',
        publicNote: '',
        note: 'A fakitermelő gép. Olajoshordók! (4. jelenet)',
        revealed: false,
        scene: 'sc-muhely',
      },
      {
        title: 'Vaspáncélos-öböl',
        x: 0.83,
        y: 0.2,
        kind: 'danger',
        publicNote: '',
        note: 'A föld alatti kikötő, Greenskin kapitány őrjárata.',
        revealed: false,
        scene: 'sc-hajo',
      },
      {
        title: 'A Juggernaut – a kalózhajó',
        x: 0.78,
        y: 0.55,
        kind: 'danger',
        publicNote: '',
        note: 'Greenskin kapitány és a legénység (5. jelenet).',
        revealed: false,
        scene: 'sc-hajo',
      },
      {
        title: 'VanCleef kabinja',
        x: 0.775,
        y: 0.41,
        kind: 'secret',
        publicNote: '',
        note: 'A végső összecsapás helyszíne (6. jelenet).',
        revealed: false,
        scene: 'sc-vancleef',
      },
    ],
    fallbackPins: [
      {
        title: 'Bejárat',
        x: 0.09,
        y: 0.5,
        kind: 'dungeon',
        publicNote: 'A bánya beomlott kapuja.',
        note: '3. jelenet kezdőpontja.',
        revealed: false,
        scene: 'sc-bejarat',
      },
      { title: 'A művezető terme', x: 0.48, y: 0.36, kind: 'danger', publicNote: '', note: 'Rhahk’Zor és a fel imp.', revealed: false, scene: 'sc-bejarat' },
      {
        title: 'Sneed műhelye',
        x: 0.52,
        y: 0.57,
        kind: 'danger',
        publicNote: '',
        note: 'A fakitermelő gép. Olajoshordók!',
        revealed: false,
        scene: 'sc-muhely',
      },
      {
        title: 'A föld alatti kikötő',
        x: 0.76,
        y: 0.8,
        kind: 'danger',
        publicNote: '',
        note: 'Greenskin kapitány és a hajó.',
        revealed: false,
        scene: 'sc-hajo',
      },
      {
        title: 'VanCleef kabinja',
        x: 0.86,
        y: 0.26,
        kind: 'secret',
        publicNote: '',
        note: 'A végső összecsapás helyszíne.',
        revealed: false,
        scene: 'sc-vancleef',
      },
    ],
  },
  {
    name: 'A Halottbánya – játékos térkép',
    shared: false, // the DM shares it when the party reaches the mine
    real: 'deadmines-player',
    pins: [
      {
        title: 'A bánya bejárata',
        x: 0.12,
        y: 0.17,
        kind: 'dungeon',
        publicNote: 'A beomlott kapun át lehet bejutni a bánya járataiba.',
        note: '',
        revealed: true,
      },
      {
        title: 'A Juggernaut',
        x: 0.78,
        y: 0.55,
        kind: 'danger',
        publicNote: 'Egy óriási kalózhajó a föld alatti öbölben.',
        note: 'Csak akkor fedd fel, ha a csapat már látta a hajót.',
        revealed: false,
      },
    ],
  },
];

export interface CharacterSpec {
  owner: string; // username
  name: string;
  race: string;
  cls: string;
  abilities: Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>;
  skills: string[]; // preferred skill ids; filled up from the class options
  equipment: { names: string[]; qty?: number; equipped?: boolean }[];
  notes: string;
  /** Spells of the sheet by name (found in the imported spell catalog; names it does not have are skipped). */
  spells?: string[];
}

/** Where the party enters the Deadmines (the mine tunnels, top left of the picture). */
export const DEADMINES_ENTRANCE = { x: 0.12, y: 0.17 };

export const LEVEL = 4;
export const XP = 2700;

export const PARTY: CharacterSpec[] = [
  {
    owner: 'Jaina_P',
    name: 'Lyra Napfény',
    race: 'elf',
    cls: 'mage',
    abilities: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
    skills: ['arcana', 'investigation', 'history'],
    equipment: [{ names: ['Quarterstaff'], equipped: true }, { names: ['Dagger'] }, { names: ['Backpack'] }, { names: ['Torch'], qty: 3 }],
    notes: 'Egy elf mágus, aki az arkánum titkait kutatja. Szívesen kérdezgeti az öregeket a régi legendákról.',
    spells: ['Fire Bolt', 'Ray of Frost', 'Magic Missile', 'Shield', 'Scorching Ray', 'Hold Person', 'Burning Hands'],
  },
  {
    owner: 'Jaina_P',
    name: 'Mirel Szélhárfa',
    race: 'human',
    cls: 'paladin',
    abilities: { str: 15, dex: 8, con: 13, int: 10, wis: 12, cha: 14 },
    skills: ['persuasion', 'athletics', 'insight'],
    equipment: [
      { names: ['Longsword'], equipped: true },
      { names: ['Chain Mail'], equipped: true },
      { names: ['Shield'], equipped: true },
      { names: ['Rope', 'Hempen Rope'] },
    ],
    notes: 'Fiatal, hívő lovag, aki a Stormwindi Őrségben szolgált, mielőtt a kalandozást választotta.',
    spells: ['Bless', 'Cure Wounds', 'Shield of Faith'],
  },
  {
    owner: 'Thrall_P',
    name: 'Grommak Vasököl',
    race: 'orc',
    cls: 'shaman',
    abilities: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
    skills: ['athletics', 'survival', 'perception'],
    equipment: [{ names: ['Greataxe'], equipped: true }, { names: ['Handaxe'], qty: 2 }, { names: ['Backpack'] }],
    notes: 'Egy ork sámán, aki a földdel és az ősökkel beszél. A hordától távol keresi a saját útját.',
    spells: ['Guidance', 'Healing Word', 'Thunderwave', 'Shillelagh'],
  },
  {
    owner: 'Selene_P',
    name: 'Selene Hajnalfény',
    race: 'human',
    cls: 'priest',
    abilities: { str: 10, dex: 12, con: 14, int: 8, wis: 15, cha: 13 },
    skills: ['medicine', 'insight', 'religion'],
    equipment: [
      { names: ['Mace'], equipped: true },
      { names: ['Scale Mail', 'Chain Shirt'], equipped: true },
      { names: ['Shield'], equipped: true },
      { names: ["Healer's Kit"] },
    ],
    notes: 'Az Északi Apátság egykori novíciusa. Gyógyít, de ha kell, a buzogánya is megszólal.',
    spells: ['Sacred Flame', 'Guidance', 'Cure Wounds', 'Healing Word', 'Bless', 'Spiritual Weapon'],
  },
  {
    owner: 'Valeera_P',
    name: 'Vex Zsebes',
    race: 'goblin',
    cls: 'rogue',
    abilities: { str: 8, dex: 15, con: 14, int: 13, wis: 12, cha: 10 },
    skills: ['stealth', 'sleight-of-hand', 'perception', 'acrobatics', 'investigation'],
    equipment: [
      { names: ['Rapier', 'Shortsword'], equipped: true },
      { names: ['Dagger'], qty: 2 },
      { names: ['Studded Leather Armor', 'Leather Armor'], equipped: true },
      { names: ["Thieves' Tools", 'Thieves Tools'] },
    ],
    notes: 'Egy gobo zsebtolvaj, aki a Kereskedő-szövetség elől szökött meg. Mindent megvizsgál, ami fényes.',
  },
  {
    owner: 'Valeera_P',
    name: 'Brom Mélyhegy',
    race: 'dwarf',
    cls: 'warrior',
    abilities: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
    skills: ['athletics', 'perception', 'intimidation'],
    equipment: [
      { names: ['Warhammer', 'Longsword'], equipped: true },
      { names: ['Chain Mail'], equipped: true },
      { names: ['Shield'], equipped: true },
      { names: ['Handaxe'] },
    ],
    notes: 'Egy Ironforge-i törpe harcos. A sörért és a becsületért harcol, de főleg a sörért.',
  },
];

export const DEMO_USERS = [
  { name: 'Tirion_DM', note: 'a kaland DM-je' },
  { name: 'Jaina_P', note: 'játékos: Lyra (mágus) és Mirel (paladin)' },
  { name: 'Thrall_P', note: 'játékos: Grommak (sámán)' },
  { name: 'Selene_P', note: 'játékos: Selene (pap)' },
  { name: 'Valeera_P', note: 'játékos: Vex (zsivány) és Brom (harcos)' },
];
