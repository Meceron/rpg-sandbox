// Which landscape a creature lives in, so the suggested enemies fit the map. The bestiary import keeps the book's own list
// (MonsterDef.environment); for a creature without one (home-made, or from a book that has no such list) its name, type and
// movement tell. A landscape is a biome of the map generator (its id) or `town`: houses, inns, streets.
import type { MonsterDef } from './monster';

/** The landscape that is not a biome: inhabited places and buildings. */
export const TOWN = 'town';

/** The environments of the books that belong to each landscape. One that is not here suits every creature. */
const LANDS: Record<string, string[]> = {
  forest: ['forest'],
  swamp: ['swamp'],
  meadow: ['grassland', 'hill'],
  desert: ['desert'],
  cave: ['underdark'],
  mine: ['underdark'],
  snow: ['arctic'],
  coast: ['coastal'],
  [TOWN]: ['urban'],
};

/** The environments of the books a home-made creature can be given. */
export const ENVIRONMENT_NAMES: Record<string, string> = {
  forest: 'Erdő',
  swamp: 'Mocsár',
  grassland: 'Mező',
  hill: 'Dombok',
  mountain: 'Hegyek',
  desert: 'Sivatag',
  arctic: 'Havas táj',
  coastal: 'Tengerpart',
  underwater: 'Víz alatt',
  underdark: 'Barlang, föld alatt',
  urban: 'Település',
  any: 'Bárhol',
};

export type Dweller = Pick<MonsterDef, 'name' | 'type'> & Partial<Pick<MonsterDef, 'environment' | 'speed' | 'speedText'>>;

const UNDERGROUND = ['underdark'];
const WILD = ['forest', 'grassland', 'hill'];
/** What a name says; every line that fits counts. */
const BY_NAME: [RegExp, string[]][] = [
  [/\b(wol(f|ves)|worgs?|bears?|owlbears?|boars?|elks?|deer|stags?|badgers?|weasels?|panthers?|lynx|displacer|ettercaps?)\b/, ['forest']],
  [/\b(treants?|trees?|dryads?|satyrs?|sprites?|pixies?|blights?|centaurs?|unicorns?|awakened|elven|elf|needle|vine|druids?|apes?|gorillas?)\b/, ['forest']],
  [/\b(goblins?|hobgoblins?|bugbears?|worgs?|gnolls?|orcs?|ogres?|ettins?|trolls?|hill giants?)\b/, WILD],
  [
    /\b(lions?|tigers?|hyenas?|elephants?|rhinoceros|horses?|ponies|pony|goats?|rams?|ox|oxen|jackals?|ankhegs?|bulettes?|hippogriffs?|griffons?|cockatrices?|axe beaks?)\b/,
    ['grassland', 'hill'],
  ],
  [/\b(\w*saur(us)?|raptors?|triceratops|pteranodons?|mammoths? herd|scarecrows?)\b/, ['grassland']],
  [
    /\b(lizardfolk|lizards?|frogs?|toads?|bullywugs?|crocodiles?|alligators?|hydras?|yuan-ti|snakes?|leech(es)?|catoblepas|will-o'-wisps?|shambling|bog|swamp|marsh|mud|mire|green hag|black dragons?|grungs?)\b/,
    ['swamp'],
  ],
  [/\b(murlocs?|nagas?)\b/, ['swamp', 'coastal']],
  [
    /\b(scorpions?|camels?|mumm(y|ies)|sphinx(es)?|\w*sphinx|lamias?|jackalweres?|gnolls?|thri-kreen|vultures?|sand|dust|desert|dune|blue dragons?|brass dragons?|scarabs?|efreet\w*|yikaria)\b/,
    ['desert'],
  ],
  [
    /\b(bats?|dark mantles?|darkmantles?|ropers?|piercers?|grimlocks?|drow|duergar|derro|svirfneblin|deep|kuo-toa|troglodytes?|mind flayers?|illithids?|intellect devourers?|beholders?|umber hulks?|hook horrors?|carrion crawlers?|grick|gricks|xorns?|cloakers?|rust monsters?|myconids?|quaggoths?|kobolds?|minotaurs?|purple worms?|gibbering|neothelids?|fungus|fungi|shriekers?|cave|crypts?|tunnels?|bone nagas?|fire giants?|stone giants?|hell hounds?|salamanders?|magma|earth|centipedes?)\b/,
    UNDERGROUND,
  ],
  [/\b(giant )?(spiders?|rats?)\b/, ['underdark', 'forest', 'urban']],
  [
    /\b(yetis?|remorhaz\w*|ice|frost|snow|snowy|frozen|winter|polar|arctic|glacial|rime|white dragons?|silver dragons?|mammoths?|saber-toothed|walrus\w*|icewind)\b/,
    ['arctic'],
  ],
  [
    /\b(crabs?|sea|merrows?|merfolk|sahuagins?|tritons?|sharks?|pirates?|bandit captains?|harp(y|ies)|kraken|dragon turtles?|chuuls?|octopus\w*|seahorses?|water|storm giants?|bronze dragons?|coastal|tide|reef|corsairs?|sailors?|seagulls?|drowned)\b/,
    ['coastal'],
  ],
  [
    /\b(pirates?|thugs?|sp(y|ies)|assassins?|nobles?|guards?|knights?|priests?|cultists?|cult|commoners?|mages?|gladiators?|veterans?|wererats?|doppelgangers?|cats?|dogs?|mastiffs?|vampires?|gargoyles?|mimics?|rug|animated|acolytes?|archmages?|merchants?|soldiers?|warriors?|apprentices?|professors?|bards?|inquisitors?|foreman|defias)\b/,
    ['urban'],
  ],
  [/\b(bandits?|scouts?|berserkers?|tribal|barbarians?)\b/, ['forest', 'grassland', 'hill', 'desert', 'arctic', 'coastal']],
  [/\b(red dragons?|gold dragons?|copper dragons?)\b/, ['hill']],
  [/\b(green|faerie) dragons?\b/, ['forest']],
  [/\b(eagles?|hawks?|owls?|ravens?|rocs?|wyverns?|manticores?|perytons?|chimeras?|galeb duhr|gorgons?|basilisks?|cyclops)\b/, ['hill']],
  [/\b(air|djinni|smoke|fire|flame)\b/, ['desert']],
  [/\b(were\w+|hags?|banshees?|ghosts?|scouts?)\b/, ['forest']],
  [/\b(ghouls?|ghasts?|ghosts?|banshees?|zombies?|skeletons?|specters?|shadows?|wights?|wraiths?|vampires?|lich(es)?)\b/, ['urban', 'swamp', 'underdark']],
  [/\bboars?\b/, ['grassland']],
  [/\b(kobolds?|goblins?|hobgoblins?|orcs?|trolls?|ogres?)\b/, UNDERGROUND],
];

const EVERYWHERE = ['any'];
/** What the type alone says; the ones of other planes (fiends, celestials, elementals) are at home in no landscape. */
const BY_TYPE: Record<string, string[]> = {
  aberration: UNDERGROUND,
  beast: WILD,
  construct: ['urban', ...UNDERGROUND],
  celestial: [],
  dragon: ['hill', 'forest'],
  elemental: [],
  fiend: [],
  fey: ['forest', 'swamp'],
  giant: ['hill'],
  humanoid: EVERYWHERE,
  monstrosity: ['underdark', 'hill'],
  ooze: ['underdark', 'swamp'],
  plant: ['forest', 'swamp'],
  undead: ['urban', 'swamp', ...UNDERGROUND],
};

/** The book's list, else a guess. */
export function environmentsOf(m: Dweller): string[] {
  if (m.environment?.length) return m.environment;
  const name = m.name.toLowerCase();
  const said = [...new Set(BY_NAME.flatMap(([re, where]) => (re.test(name) ? where : [])))];
  if (said.length) return said;
  // it only swims
  if (m.speed !== undefined && m.speed <= 5 && /\bswim\b/i.test(m.speedText ?? '') && !/\bfly\b/i.test(m.speedText ?? '')) return ['underwater'];
  return BY_TYPE[m.type] ?? EVERYWHERE;
}

/** Does this creature live in this landscape? */
export function livesIn(m: Dweller, land: string): boolean {
  const wanted = Object.hasOwn(LANDS, land) ? LANDS[land] : null;
  if (!wanted) return true;
  const at = environmentsOf(m);
  return at.includes('any') || at.some((e) => wanted.includes(e));
}
