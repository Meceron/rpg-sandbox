// Class features with a mechanical effect: Second Wind, Action Surge, Rage, Sneak Attack, Lay on Hands, Bardic Inspiration, Cunning Action,
// Arcane Recovery, Divine Smite, Indomitable, Channel Divinity, Fighting Style (attack.ts), Uncanny Dodge, the Ki moves of the monk, Relentless Endurance and Savage Attacks of the half-orc. A class feature of the catalog is only a name and a text; this table says which names the 5e engine knows, what a use costs,
// how many uses there are between rests and when they come back. Pure data and arithmetic: the server applies the effects (server/src/rules/features5e.ts,
// dnd5e.ts), the client lists them (FeaturePanel).
import { proficiencyBonus, type Ability, type Derived } from './character';
import { CAPSTONE_RULES } from './capstoneRules';
import { SUBCLASS_RULES } from './subclassRules';

/** What using the feature costs in a turn. `none` = nothing (it is automatic, or it only ends something). */
export type FeatureCost = 'action' | 'bonus' | 'free' | 'none';

export type Recharge = 'short' | 'long';

/** What the rules table needs to know about a hero. */
export interface FeatureCtx {
  level: number;
  mods: Record<Ability, number>;
}

/** A choice of a feature's button. */
export interface FeatureChoice {
  value: string;
  label: string;
}

export interface FeatureRule {
  key: string;
  /** What the list shows instead of the feature's own name (one catalog feature, like Ki, gives several buttons). */
  label?: string;
  /** Rules with the same pool spend the same uses (the Ki points of the monk's three moves). */
  pool?: string;
  /** Lower case names the feature goes by: the English name of the rulebooks, the Hungarian one of the built-in classes. */
  names: string[];
  cost: FeatureCost;
  /** Who it is used on: the hero alone (default), a creature within touch (5 ft), an ally in sight (60 ft), a creature the hero summoned, any creature in reach. */
  target?: 'touch' | 'ally' | 'summon' | 'creature';
  /** The feature's text must say this too (one name, several effects: a cleric's Channel Divinity has Turn Undead, a paladin's has not). */
  text?: RegExp;
  /** The feature's text must not say this (the other edition's words). */
  not?: RegExp;
  /** With no use left it may still be used for this: a spell slot of this level (or higher). */
  revive?: { slot: number };
  /** A short rest gives back this many uses (the rest come back with a long rest): the 2024 Channel Divinity. */
  shortRegain?: number;
  /** Uses between rests (for a pool, like Lay on Hands, the points). Absent = no limit. */
  uses?: (c: FeatureCtx) => number;
  /** When the uses come back: a short or a long rest. */
  recharge: Recharge | ((c: FeatureCtx) => Recharge);
  /** Only outside combat (Arcane Recovery happens in a rest). */
  restOnly?: boolean;
  /** Nothing to press: the engine applies it by itself (Sneak Attack in an attack, Cunning Action as a way to take an action). */
  auto?: boolean;
  /** It is aimed on the map: used from the Spells panel (see heroAbility.ts), its button here only leads there. */
  aimed?: boolean;
  /** How far the creature picked may be (feet; `target: 'creature'`, 30 when not said). */
  range?: number;
  /** What is chosen with the button (sent as `mode`). */
  choices?: FeatureChoice[];
  /** One line for the button's tooltip / the list. */
  summary: string;
}

const RAGE_USES = (level: number): number => (level >= 20 ? 99 : level >= 17 ? 6 : level >= 12 ? 5 : level >= 6 ? 4 : level >= 3 ? 3 : 2);

// One key may stand in the table twice, once for each edition's text: the first whose `text` fits counts, so the pickier one comes first.
export const FEATURE_RULES: FeatureRule[] = [
  {
    key: 'second-wind',
    names: ['second wind'],
    text: /\buse this feature twice\b/i, // 2024
    cost: 'bonus',
    uses: (c) => (c.level >= 10 ? 4 : c.level >= 4 ? 3 : 2),
    recharge: 'long',
    shortRegain: 1,
    summary: 'Bónusz cselekvés: 1d10 + a szinted életerőt kapsz vissza. Rövid pihenővel egy használat jön vissza.',
  },
  {
    key: 'second-wind',
    names: ['second wind', 'második szél'],
    cost: 'bonus',
    uses: () => 1,
    recharge: 'short',
    summary: 'Bónusz cselekvés: 1d10 + a szinted életerőt kapsz vissza.',
  },
  {
    key: 'action-surge',
    names: ['action surge', 'akciólöket'],
    cost: 'free',
    uses: (c) => (c.level >= 17 ? 2 : 1),
    recharge: 'short',
    summary: 'Még egy akciót kapsz ebben a körben (előbb használd el az elsőt).',
  },
  {
    key: 'rage',
    names: ['rage'],
    text: /\bregain one expended use when you finish a short rest\b/i, // 2024
    cost: 'bonus',
    uses: (c) => Math.min(6, RAGE_USES(c.level)),
    recharge: 'long',
    shortRegain: 1,
    summary:
      'Bónusz cselekvés: a közelharci sebzésed nő, és fele sebzést kapsz a fizikai (zúzó, szúró, vágó) sebzésből. Harc végén véget ér. Rövid pihenővel egy használat jön vissza.',
  },
  {
    key: 'rage',
    names: ['rage', 'dühöngés'],
    cost: 'bonus',
    uses: (c) => RAGE_USES(c.level),
    recharge: 'long',
    summary: 'Bónusz cselekvés: közelharci sebzésed nő, és fele sebzést kapsz a fizikai (zúzó, szúró, vágó) sebzésből. Harc végén véget ér.',
  },
  {
    key: 'lay-on-hands',
    names: ['lay on hands'],
    text: /\bas a bonus action\b/i, // 2024
    cost: 'bonus',
    target: 'touch',
    uses: (c) => 5 * c.level,
    recharge: 'long',
    summary: 'Bónusz cselekvés: egy érintett lény életerejét állítod helyre a pontkészletedből (szint × 5 pont).',
  },
  {
    key: 'lay-on-hands',
    names: ['lay on hands', 'gyógyító érintés'],
    cost: 'action',
    target: 'touch',
    uses: (c) => 5 * c.level,
    recharge: 'long',
    summary: 'Akció: egy érintett lény életerejét állítod helyre a pontkészletedből (szint × 5 pont).',
  },
  // the Lucky feat (heroOf lists the hero's feats too): its luck points come back with a long rest
  {
    key: 'lucky',
    label: 'Lucky',
    names: ['lucky'],
    cost: 'none',
    uses: (c) => proficiencyBonus(c.level),
    recharge: 'long',
    summary: 'Szerencsepont: előny egy d20-próbára, vagy hátrány az ellened dobott támadásra.',
  },
  {
    key: 'lucky-2014',
    label: 'Lucky',
    names: ['lucky 2014'],
    cost: 'none',
    uses: () => 3,
    recharge: 'long',
    summary: 'Szerencsepont: dobj még egy d20-at (támadás, próba, mentő, vagy az ellened dobott támadás), és válaszd, melyik számít.',
  },
  // the combat feats (heroOf lists them by edition): nothing to press, the attack applies them
  {
    key: 'gwm-power',
    label: 'Great Weapon Master',
    names: ['great weapon master 2014'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Nehéz közelharci fegyverrel −5 a találatra, +10 a sebzésre (a támadásnál jelölöd); kritikus találat vagy kiütés után bónusz cselekvéses támadás.',
  },
  {
    key: 'gwm-heavy',
    label: 'Great Weapon Master',
    names: ['great weapon master'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary:
      'Nehéz fegyveres találat a saját körödben az Attack akcióval: + jártassági bónusz sebzés; kritikus találat vagy kiütés után bónusz cselekvéses támadás.',
  },
  {
    key: 'sharpshooter-power',
    label: 'Sharpshooter',
    names: ['sharpshooter 2014'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Távolsági fegyverrel −5 a találatra, +10 a sebzésre (a támadásnál jelölöd); a nagy távolság nem ad hátrányt.',
  },
  {
    key: 'sharpshooter',
    label: 'Sharpshooter',
    names: ['sharpshooter'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'A nagy távolság nem ad hátrányt a távolsági támadásodra.',
  },
  {
    key: 'sentinel-2014',
    label: 'Sentinel',
    names: ['sentinel 2014'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'A lehetőségi támadásod találata megállítja a lényt; a Disengage sem véd tőled; ha egy melletted álló lény mást támad, reakcióként megtámadhatod.',
  },
  {
    key: 'sentinel',
    label: 'Sentinel',
    names: ['sentinel'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Ha egy melletted álló lény Disengage-et használ vagy mást eltalál, lehetőségi támadást kapsz ellene; a lehetőségi támadásod találata megállítja.',
  },
  {
    key: 'polearm-master',
    label: 'Polearm Master',
    names: ['polearm master'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary:
      'Rúdfegyverrel (glaive, halberd, pike, quarterstaff, spear, nehéz és hosszú fegyver) lehetőségi támadás jár arra, aki a hatókörödbe lép; az Attack akció után bónusz ütés a nyél végével (1d4).',
  },
  // no opportunity attack from the creature it struck at (Mobile, the Swashbuckler), or one with disadvantage (Speedy)
  {
    key: 'mobile',
    label: 'Mobile',
    names: ['mobile'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: '+10 láb sebesség; akire a körödben közelharci támadást tettél (akár mellé is), attól a kör végéig nem vonsz lehetőségi támadást.',
  },
  {
    key: 'speedy',
    label: 'Speedy',
    names: ['speedy'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: '+10 láb sebesség; a lehetőségi támadások ellened hátránnyal mennek.',
  },
  {
    key: 'fancy-footwork',
    names: ['fancy footwork'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Akire a körödben közelharci támadást tettél, az a kör végéig nem tehet ellened lehetőségi támadást.',
  },
  {
    key: 'crossbow-expert-2014',
    label: 'Crossbow Expert',
    names: ['crossbow expert 2014'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary:
      'A Loading tulajdonság nem köt; az ellenfél közelsége nem ad hátrányt a távolsági támadásodra; az Attack akció után bónusz cselekvésként lőhetsz a kézi számszeríjjal.',
  },
  {
    key: 'crossbow-expert',
    label: 'Crossbow Expert',
    names: ['crossbow expert'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary:
      'A Loading tulajdonság nem köt; az ellenfél közelsége nem ad hátrányt a távolsági támadásodra; a könnyű számszeríj plusz támadásához is jár a képességmódosító.',
  },
  {
    key: 'mage-slayer-2014',
    label: 'Mage Slayer',
    names: ['mage slayer 2014'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary:
      'Ha egy melletted álló lény varázsol, reakcióval megtámadhatod; akit megsebzel, hátránnyal dob koncentrációs mentőt; előny a melletted álló lény varázslata elleni mentőkre.',
  },
  {
    key: 'mage-slayer',
    label: 'Mage Slayer',
    names: ['mage slayer'],
    cost: 'none',
    uses: () => 1,
    recharge: 'short',
    auto: true,
    summary:
      'Akit megsebzel, hátránnyal dob koncentrációs mentőt; Guarded Mind: egy sikertelen Intelligencia-, Bölcsesség- vagy Karizma-mentő sikeres lehet (rövid pihenőnként egyszer, a gép megkérdez).',
  },
  {
    key: 'spell-sniper',
    label: 'Spell Sniper',
    names: ['spell sniper'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'A varázslattámadásodat a fél- és a háromnegyed fedezék nem zavarja.',
  },
  {
    key: 'savage-attacker',
    label: 'Savage Attacker',
    names: ['savage attacker'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Körönként egyszer fegyveres találatnál a fegyver kockái kétszer gurulnak, a jobbik számít (2014: csak közelharcban).',
  },
  {
    key: 'bardic-inspiration',
    names: ['bardic inspiration', 'bárdi inspiráció'],
    cost: 'bonus',
    target: 'ally',
    uses: (c) => Math.max(1, c.mods.cha),
    recharge: (c) => (c.level >= 5 ? 'short' : 'long'),
    summary: 'Bónusz cselekvés: egy szövetséges egy kockát kap, amit a mellé ment támadásához adhat hozzá.',
  },
  // the warlock's (WoW) invocation: hit dice spent as temporary hit points for its familiar or a fiend it commands
  {
    key: 'health-funnel',
    label: 'Health Funnel',
    names: ['health funnel'],
    cost: 'bonus',
    target: 'summon',
    recharge: 'long',
    summary: 'Bónusz cselekvés: életerő-kockákat költesz, mindegyikhez + Karizma-módosító; az összeget az idézett lényed ideiglenes HP-ként kapja.',
  },
  // Pact of the Chain / the Legion (WoW): the familiar attacks with its reaction in place of one of the warlock's attacks
  {
    key: 'familiar-attack',
    label: 'Familiáris támadása',
    names: ['pact of the chain', 'pact of the legion'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary:
      'A köröd Attack akciójában egy támadásod helyett a familiárisod támad, a reakciójával: a familiáris Támadás paneljén jelöld a „gazdám támadása helyett” dobozt.',
  },
  // Channel Divinity (2024 cleric, the WoW priest): two uses (three from level 6, four from 18), one back with a short rest
  {
    key: 'turn-undead',
    label: 'Channel Divinity: Turn Undead',
    pool: 'channel-divinity',
    names: ['channel divinity'],
    text: /\bDivine Spark\b[\s\S]*\bTurn Undead\b|\bTurn Undead\b[\s\S]*\bDivine Spark\b/,
    cost: 'action',
    uses: (c) => (c.level >= 18 ? 4 : c.level >= 6 ? 3 : 2),
    recharge: 'long',
    shortRegain: 1,
    summary:
      'Akció: a 30 lábon belüli ellenséges élőholtak Bölcsesség-mentőt dobnak a varázsló DC-d ellen; akinek nem sikerül, 1 percig Megrémült és Cselekvésképtelen (a sérülés nem szünteti meg: a DM leveheti).',
  },
  {
    key: 'divine-spark',
    label: 'Channel Divinity: Divine Spark',
    pool: 'channel-divinity',
    names: ['channel divinity'],
    text: /\bDivine Spark\b/,
    cost: 'action',
    target: 'creature',
    uses: (c) => (c.level >= 18 ? 4 : c.level >= 6 ? 3 : 2),
    recharge: 'long',
    shortRegain: 1,
    summary:
      'Akció: egy lény 30 lábon belül. Gyógyít 1d8 + Bölcsesség-módosítót (7. szinttől 2d8, 13.-tól 3d8, 18.-tól 4d8), vagy ugyanennyi radiant / necrotic sebzést okoz, Con-mentővel a feléért.',
  },
  // the 2014 cleric: one use (two from level 6, three from 18), all back with a short rest
  {
    key: 'turn-undead-2014',
    label: 'Channel Divinity: Turn Undead',
    pool: 'channel-divinity',
    names: ['channel divinity'],
    text: /^(?![\s\S]*\bDivine Spark\b)[\s\S]*\bTurn Undead\b/,
    cost: 'action',
    uses: (c) => (c.level >= 18 ? 3 : c.level >= 6 ? 2 : 1),
    recharge: 'short',
    summary:
      'Akció: a 30 lábon belüli ellenséges élőholtak Bölcsesség-mentőt dobnak a varázsló DC-d ellen; akinek nem sikerül, 1 percig elűzöd (Megrémült és Cselekvésképtelen; a sérülés nem szünteti meg: a DM leveheti).',
  },
  // the Battle Master's superiority dice: spent on the maneuvers of an attack (the Attack panel), all back with a short rest
  {
    key: 'superiority',
    label: 'Combat Superiority',
    names: ['combat superiority'],
    cost: 'none',
    uses: (c) => (c.level >= 15 ? 6 : c.level >= 7 ? 5 : 4),
    recharge: 'short',
    auto: true,
    summary: 'Fölénykockák (d8, 10. szinttől d10, 18.-tól d12) a manőverekhez: a Támadás panelen választod a támadáshoz.',
  },
  // the paladin's oaths: Channel Divinity (2014: the subclass's "Channel Divinity" names them, or a feature of their own; 2024: always the latter)
  {
    key: 'sacred-weapon',
    label: 'Channel Divinity: Sacred Weapon',
    pool: 'channel-divinity',
    names: ['sacred weapon'],
    text: /^(?!as an action\b)/i,
    cost: 'free',
    uses: (c) => (c.level >= 11 ? 3 : 2),
    recharge: 'long',
    shortRegain: 1,
    summary: 'Az Attack akcióval: 10 percig a fegyveres támadásaid + Karizma-módosítót kapnak a találatra (legalább +1).',
  },
  {
    key: 'sacred-weapon-2014',
    label: 'Channel Divinity: Sacred Weapon',
    pool: 'channel-divinity',
    names: ['channel divinity', 'sacred weapon'],
    text: /\bSacred Weapon\b|^As an action, you can imbue\b/,
    cost: 'action',
    uses: () => 1,
    recharge: 'short',
    summary: 'Akció: 1 percig a fegyveres támadásaid + Karizma-módosítót kapnak a találatra (legalább +1).',
  },
  {
    key: 'vow-of-enmity',
    label: 'Channel Divinity: Vow of Enmity',
    pool: 'channel-divinity',
    names: ['vow of enmity'],
    text: /^(?!as a bonus action\b)/i,
    cost: 'free',
    target: 'creature',
    uses: (c) => (c.level >= 11 ? 3 : 2),
    recharge: 'long',
    shortRegain: 1,
    summary: 'Az Attack akcióval: egy lény 30 lábon belül; 1 percig előnnyel támadod.',
  },
  {
    key: 'vow-of-enmity-2014',
    label: 'Channel Divinity: Vow of Enmity',
    pool: 'channel-divinity',
    names: ['channel divinity', 'vow of enmity'],
    text: /\bVow of Enmity\b|^As a bonus action, you can utter\b/,
    cost: 'bonus',
    target: 'creature',
    uses: () => 1,
    recharge: 'short',
    summary: 'Bónusz cselekvés: egy lény 10 lábon belül; 1 percig előnnyel támadod.',
  },
  {
    key: 'natures-wrath',
    label: "Channel Divinity: Nature's Wrath",
    pool: 'channel-divinity',
    names: ["nature's wrath", 'nature’s wrath'],
    text: /^(?![\s\S]*\ba creature within 10 feet\b)/i,
    cost: 'action',
    uses: (c) => (c.level >= 11 ? 3 : 2),
    recharge: 'long',
    shortRegain: 1,
    summary: 'Akció: a 15 lábon belüli ellenségek Erő-mentőt dobnak; akinek nem sikerül, 1 percig Lefogott (a köre végén újra ment).',
  },
  {
    key: 'natures-wrath-2014',
    label: "Channel Divinity: Nature's Wrath",
    pool: 'channel-divinity',
    names: ['channel divinity', "nature's wrath", 'nature’s wrath'],
    text: /\bNature['’]s Wrath\b|\ba creature within 10 feet\b/,
    cost: 'action',
    target: 'creature',
    uses: () => 1,
    recharge: 'short',
    summary: 'Akció: egy lény 10 lábon belül Erő- vagy Ügyesség-mentőt dob (a jobbikat); ha nem sikerül, Lefogott (a köre végén újra ment).',
  },
  // the Life Domain: Preserve Life (2014: the subclass's "Channel Divinity: Preserve Life"; 2024: a feature of its own name)
  {
    key: 'preserve-life',
    label: 'Channel Divinity: Preserve Life',
    pool: 'channel-divinity',
    names: ['preserve life'],
    cost: 'action',
    uses: (c) => (c.level >= 18 ? 4 : c.level >= 6 ? 3 : 2),
    recharge: 'long',
    shortRegain: 1,
    summary:
      'Akció: 5 × szint HP gyógyítás a 30 lábon belüli szövetségeseid (és magad) közt elosztva, a legsúlyosabban sérülttel kezdve; senki sem kerül a maximuma fele fölé.',
  },
  {
    key: 'preserve-life-2014',
    label: 'Channel Divinity: Preserve Life',
    pool: 'channel-divinity',
    names: ['channel divinity: preserve life', 'channel divinity'],
    text: /\bPreserve Life\b|restore a number of hit points equal to five times/i,
    cost: 'action',
    uses: (c) => (c.level >= 18 ? 3 : c.level >= 6 ? 2 : 1),
    recharge: 'short',
    summary:
      'Akció: 5 × szint HP gyógyítás a 30 lábon belüli szövetségeseid (és magad) közt elosztva, a legsúlyosabban sérülttel kezdve; senki sem kerül a maximuma fele fölé.',
  },
  {
    key: 'disciple-of-life',
    names: ['disciple of life'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'A varázshellyel elmondott gyógyító varázslataid 2 + a hely szintje HP-val többet gyógyítanak.',
  },
  {
    key: 'blessed-healer',
    names: ['blessed healer'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Ha varázshellyel mást gyógyítasz, te is visszanyersz 2 + a hely szintje HP-t.',
  },
  // the School of Evocation
  {
    key: 'potent-cantrip',
    names: ['potent cantrip'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'A sebző cantripjeid sikeres mentőnél is a sebzés felét okozzák (2024: mellé ment támadásnál is), más hatás nélkül.',
  },
  {
    key: 'empowered-evocation',
    names: ['empowered evocation'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'A varázsló evokációs varázslatai sebzéséhez hozzáadódik az Intelligencia-módosító (egy dobásnál).',
  },
  // the Champion
  {
    key: 'remarkable-athlete',
    names: ['remarkable athlete'],
    text: /advantage on initiative/i,
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Előnnyel dobsz kezdeményezést (és Erő (Atlétika) próbát).',
  },
  {
    key: 'survivor',
    names: ['survivor'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary:
      'A köröd elején, ha legfeljebb a HP-d felén (de legalább 1 HP-n) vagy, visszanyersz 5 + Állóképesség-módosító HP-t. 2024: a halálmentőt előnnyel dobod, és 18–20 már 20-nak számít.',
  },
  // the Fiend patron
  {
    key: 'dark-ones-blessing',
    names: ["dark one's blessing", 'dark one’s blessing'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Ha egy ellenséges lényt 0 HP-ra juttatsz, Karizma-módosító + warlock-szint (legalább 1) ideiglenes HP-t kapsz.',
  },
  // the Assassin
  {
    key: 'assassinate',
    names: ['assassinate'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary:
      'Előnnyel támadod azt, aki ebben a harcban még nem került sorra. 2024: a kezdeményezést is előnnyel dobod, és az első körben a Settenkedő támadás + zsiványszintnyi sebzést ad.',
  },
  // the Barbarian: Reckless Attack, and the Path of the Berserker
  {
    key: 'reckless-attack',
    names: ['reckless attack'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary:
      'A köröd első támadásánál vakmerően támadhatsz: ebben a körben előnnyel támadsz Erővel (2014: közelharci fegyverrel), de a következő körödig ellened is előnnyel támadnak.',
  },
  {
    key: 'frenzy',
    names: ['frenzy'],
    text: /\bReckless Attack\b/i,
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Dühöngés közben vakmerő támadással a körödben az első Erő-alapú találat dühsebzésnyi d6-tal többet sebez.',
  },
  {
    key: 'frenzy-2014',
    names: ['frenzy'],
    text: /\bbonus action\b/i,
    cost: 'none',
    recharge: 'long',
    summary:
      'A dühöngés kezdetekor (ugyanabban a körben) választod: a düh további köreiben bónusz cselekvésként egy közelharci fegyveres támadás jár; a düh végén egy kimerültségi szint.',
  },
  {
    key: 'mindless-rage',
    names: ['mindless rage'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Dühöngés közben nem lehetsz elbűvölt vagy megrémített; a düh kezdetekor ezek az állapotok lekerülnek rólad.',
  },
  {
    key: 'retaliation',
    names: ['retaliation'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Ha egy melletted (5 láb) álló lény megsebez, reakcióval közelharci támadást tehetsz ellene (a felajánlás megjelenik).',
  },
  {
    key: 'intimidating-presence',
    names: ['intimidating presence'],
    text: /\bEmanation\b/i,
    cost: 'bonus',
    uses: () => 1,
    recharge: 'long',
    summary:
      'Bónusz cselekvés: a 30 lábon belüli ellenfeleid Bölcsesség-mentőt dobnak (DC 8 + Erő + jártasság), sikertelennél 1 percig megrémülnek (a köreik végén újra menthetnek). Hosszú pihenőnként egyszer.',
  },
  {
    key: 'intimidating-presence-2014',
    names: ['intimidating presence'],
    text: /\bchoose one creature\b|\byour action to frighten\b/i,
    cost: 'action',
    target: 'creature',
    recharge: 'long',
    summary:
      'Akció: egy lény 30 lábon belül Bölcsesség-mentőt dob (DC 8 + jártasság + Karizma), sikertelennél a következő köröd végéig megrémül (akcióval meghosszabbíthatod); ha sikerül, 24 óráig nem próbálhatod rajta újra.',
  },
  // the Hunter (the options of Hunter's Prey, Defensive Tactics and the 2014 Superior Hunter's Defense come from the sheet's choice)
  {
    key: 'hunters-lore',
    names: ["hunter's lore", 'hunter’s lore'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: "Amíg egy lényen a Hunter's Markod van, látod az immunitásait, ellenállásait és sebezhetőségeit (a jel mellett).",
  },
  {
    key: 'superior-hunters-prey',
    names: ["superior hunter's prey", 'superior hunter’s prey'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary:
      "Körönként egyszer, ha sebzed a Hunter's Markkal jelölt lényt, a jel többletsebzése egy másik, tőle 30 lábon belüli lényt is ér (a Támadás panelen választod).",
  },
  {
    key: 'superior-hunters-defense',
    names: ["superior hunter's defense", 'superior hunter’s defense'],
    text: /\bResistance\b/,
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Ha sebzés ér, reakcióval ellenállást kapsz rá és az azonos típusú sebzésre a kör végéig (a játék a találatnál megkérdez).',
  },
  {
    key: 'colossus-slayer',
    names: ['colossus slayer'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Körönként egyszer a fegyveres találat +1d8 sebzést ad, ha a célpont már nincs teljes életerőn.',
  },
  {
    key: 'giant-killer',
    names: ['giant killer'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Ha egy melletted álló Nagy vagy nagyobb lény rád támad (talál vagy nem), reakcióval visszatámadhatsz.',
  },
  {
    key: 'horde-breaker',
    names: ['horde breaker'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Körönként egyszer egy fegyveres támadás után ugyanazzal a fegyverrel még egyet támadhatsz egy másik lényre, amely az első célpont mellett áll.',
  },
  {
    key: 'escape-the-horde',
    names: ['escape the horde'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'A lehetőségi támadások ellened hátránnyal mennek.',
  },
  {
    key: 'multiattack-defense',
    names: ['multiattack defense'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Aki eltalált, annak a kör további támadásai ellened nehezebbek (2024: hátrány, 2014: +4 AC ellene).',
  },
  {
    key: 'steel-will',
    names: ['steel will'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Előnnyel mentesz a megrémítés ellen.',
  },
  {
    key: 'evasion',
    names: ['evasion'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Ügyesség-mentőnél, amely sikerre fél sebzést ad: siker esetén semmi, kudarc esetén a fele.',
  },
  // the subclasses' extra damage and defenses that the engine applies by itself
  {
    key: 'divine-fury',
    names: ['divine fury'],
    text: /half your Barbarian level/i,
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Dühöngve a köröd első fegyveres (pusztakezes) találata +1d6 + a barbárszinted fele sugárzó sebzést okoz.',
  },
  {
    key: 'divine-strike',
    names: ['divine strike'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Körönként egyszer a fegyveres találatod +1d8 (14. szinttől 2d8) sebzést okoz (a típust a képesség szövege adja).',
  },
  {
    key: 'potent-spellcasting',
    names: ['potent spellcasting'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'A pap-cantripjeid sebzéséhez hozzáadod a Bölcsesség-módosítódat.',
  },
  {
    key: 'elemental-affinity',
    names: ['acid affinity', 'cold affinity', 'fire affinity', 'lightning affinity', 'poison affinity'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'A választott típusú sebzést okozó varázslataid egy sebzésdobásához hozzáadod a Karizma-módosítódat.',
  },
  {
    key: 'radiant-soul',
    names: ['radiant soul'],
    text: /Charisma modifier/i,
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Körönként egyszer a sugárzó vagy tűz sebzést okozó varázslatod sebzéséhez hozzáadod a Karizma-módosítódat (egy célpontnál).',
  },
  {
    key: 'dreadful-strikes',
    names: ['dreadful strikes'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'A fegyveres találatod +1d4 (11. szinttől 1d6) pszichikai sebzést okoz; egy lényt körönként egyszer.',
  },
  {
    key: 'dreadful-strike',
    label: 'Dreadful Strike',
    names: ['dread ambusher'],
    text: /Dreadful Strike/i,
    cost: 'none',
    uses: (c) => Math.max(1, c.mods.wis),
    recharge: 'long',
    auto: true,
    summary:
      'Körönként egyszer a fegyveres találatod +2d6 pszichikai sebzést okoz (Bölcsesség-módosítónyiszor hosszú pihenőnként); a kezdeményezéshez hozzáadod a Bölcsességed.',
  },
  {
    key: 'arcane-ward',
    names: ['arcane ward'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary:
      'Egy legalább 1. szintű abjurációs varázslat (hellyel) védőburkot sző: 2 × varázslószint + Int-módosító HP, ami a sebzést előbb viseli; újabb abjurációs varázslat 2 × szint HP-t tölt vissza.',
  },
  // the Thief
  {
    key: 'fast-hands',
    names: ['fast hands'],
    cost: 'bonus',
    recharge: 'long',
    summary: 'Bónusz cselekvés: Sleight of Hand, zár vagy csapda tolvajszerszámmal, tárgyhasználat (2024: varázstárgy Magic akciója is).',
  },
  {
    key: 'thiefs-reflexes',
    names: ["thief's reflexes", 'thief’s reflexes'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'A harc első körében két köröd van: a második a kezdeményezésed − 10-nél.',
  },
  {
    key: 'supreme-sneak',
    names: ['supreme sneak'],
    text: /half your speed/i,
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Előnnyel lopakodsz (Stealth), ha a körben legfeljebb fél sebességgel mozogsz.',
  },
  // Indomitable (a fighter, from level 9): armed in advance, it rolls the next failed saving throw again (the save happens in another's turn)
  {
    key: 'indomitable',
    label: 'Indomitable',
    names: ['indomitable'],
    text: /Fighter level/i,
    cost: 'none',
    uses: (c) => (c.level >= 17 ? 3 : c.level >= 13 ? 2 : 1),
    recharge: 'long',
    summary:
      'Sikertelen mentő után a játék megkérdezi, újradobod-e; élesítve kérdés nélkül: a következő sikertelen mentődet újradobod, a szinteddel mint bónusszal, és az új dobás számít. Ekkor fogy el egy használat; a gomb újra megnyomva leveszi az élesítést.',
  },
  {
    key: 'indomitable-2014',
    label: 'Indomitable',
    names: ['indomitable'],
    text: /^(?![\s\S]*Fighter level)/i,
    cost: 'none',
    uses: (c) => (c.level >= 17 ? 3 : c.level >= 13 ? 2 : 1),
    recharge: 'long',
    summary:
      'Sikertelen mentő után a játék megkérdezi, újradobod-e; élesítve kérdés nélkül: a következő sikertelen mentődet újradobod, és az új dobás számít. Ekkor fogy el egy használat; a gomb újra megnyomva leveszi az élesítést.',
  },
  // Font of Magic (a sorcerer, the WoW evoker, from level 2): sorcery points, as many as the level, for Metamagic; a spell slot is turned
  // into points (its level), points into a slot (5th level at most)
  {
    key: 'font-of-magic',
    label: 'Font of Magic (varázslópontok)',
    pool: 'sorcery',
    names: ['font of magic'],
    cost: 'none',
    uses: (c) => (c.level >= 2 ? c.level : 0),
    recharge: 'long',
    summary:
      'Varázslópontok (annyi, amennyi a szinted) a Metamágiához. Egy varázshelyet pontokká alakíthatsz (a hely szintjét kapod; 2014-ben bónusz cselekvés, 2024-ben ingyen), vagy pontokból egy elhasznált helyet töltesz vissza, bónusz cselekvéssel (1.: 2, 2.: 3, 3.: 5, 4.: 6, 5.: 7 pont).',
  },
  // Wild Shape (a druid, from level 2). 2024: a bonus action, two uses (three from level 6, four from 17), one back with a short rest
  {
    key: 'wild-shape',
    pool: 'wild-shape',
    names: ['wild shape'],
    text: /\bKnown Forms\b/i,
    cost: 'bonus',
    uses: (c) => (c.level >= 17 ? 4 : c.level >= 6 ? 3 : 2),
    recharge: 'long',
    shortRegain: 1,
    summary:
      'Bónusz cselekvés: egy vadállat alakját veszed fel. A HP-d marad, a szinteddel egyenlő ideiglenes HP-t kapsz; a VÉ, a sebesség és a támadások a lényéi, az Int, Bölcs, Kar a tiéd. Varázsolni nem tudsz. Visszaalakulás: bónusz cselekvés.',
  },
  // 2014: an action (Circle of the Moon: a bonus action), two uses back with a short rest, no limit at level 20
  {
    key: 'wild-shape-2014',
    pool: 'wild-shape',
    names: ['wild shape'],
    text: /^(?![\s\S]*\bKnown Forms\b)/i,
    cost: 'action',
    uses: (c) => (c.level >= 20 ? 99 : 2),
    recharge: 'short',
    summary:
      'Akció (Circle of the Moon: bónusz cselekvés): egy vadállat alakját veszed fel, az ő HP-jával. Ha az elfogy, visszaalakulsz, és a maradék sebzés a sajátodat éri. Varázsolni nem tudsz. Visszaalakulás: bónusz cselekvés.',
  },
  {
    key: 'arcane-recovery',
    names: ['arcane recovery', 'arkánus helyreállítás'],
    cost: 'none',
    uses: () => 1,
    recharge: 'long',
    restOnly: true,
    summary: 'Pihenőben visszanyersz elhasznált varázshelyeket (összesen legfeljebb a szinted fele, 6. szint alattiakat).',
  },
  {
    key: 'sneak-attack',
    names: ['sneak attack', 'settenkedő támadás'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Körönként egyszer extra sebzés, ha a támadásod előnnyel megy, vagy a célpont mellett egy szövetséged áll (finesse vagy távolsági fegyverrel).',
  },
  {
    key: 'divine-smite',
    names: ['divine smite'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary:
      'Közelharci találatnál egy varázshely elköltésével sugárzó extra sebzés (2d8, szintenként +1d8, legfeljebb 5d8): a támadásnál jelöld a hely szintjét.',
  },
  {
    key: 'uncanny-dodge',
    names: ['uncanny dodge'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Ha egy látott támadó eltalál, és a reakciód megvan, a reakciód elhasználásával a sebzés fele.',
  },
  {
    key: 'flurry-of-blows',
    label: 'Ütéssorozat (Flurry of Blows)',
    names: ['ki', "monk's focus"],
    pool: 'ki',
    cost: 'bonus',
    uses: (c) => c.level,
    recharge: 'short',
    summary: '1 ki pont, bónusz cselekvés: két fegyvertelen ütés (a támadás panelen; Heightened Focus: három), az akciód nélkül.',
  },
  // the 2024 monk disengages or dashes as a bonus action for nothing; a point brings both halves at once
  {
    key: 'monk-disengage',
    label: 'Türelmes védekezés: kitérés (Patient Defense)',
    names: ["monk's focus"],
    cost: 'bonus',
    recharge: 'short',
    summary: 'Bónusz cselekvés, pont nélkül: Kitérés (Disengage).',
  },
  {
    key: 'patient-defense',
    label: 'Türelmes védekezés (Patient Defense)',
    names: ["monk's focus"],
    pool: 'ki',
    cost: 'bonus',
    uses: (c) => c.level,
    recharge: 'short',
    summary: '1 fókuszpont, bónusz cselekvés: Kitérés (Disengage) és Védekezés (Dodge) együtt.',
  },
  {
    key: 'monk-dash',
    label: 'Szél lépte: rohanás (Step of the Wind)',
    names: ["monk's focus"],
    cost: 'bonus',
    recharge: 'short',
    summary: 'Bónusz cselekvés, pont nélkül: Rohanás.',
  },
  {
    key: 'step-dash',
    label: 'Szél lépte: rohanás és kitérés (Step of the Wind)',
    names: ["monk's focus"],
    pool: 'ki',
    cost: 'bonus',
    uses: (c) => c.level,
    recharge: 'short',
    summary: '1 fókuszpont, bónusz cselekvés: Rohanás és Kitérés (Disengage) együtt.',
  },
  {
    key: 'patient-defense',
    label: 'Türelmes védekezés (Patient Defense)',
    names: ['ki'],
    pool: 'ki',
    cost: 'bonus',
    uses: (c) => c.level,
    recharge: 'short',
    summary: '1 ki pont, bónusz cselekvés: Védekezés (Dodge).',
  },
  {
    key: 'step-dash',
    label: 'Szél lépte: rohanás (Step of the Wind)',
    names: ['ki'],
    pool: 'ki',
    cost: 'bonus',
    uses: (c) => c.level,
    recharge: 'short',
    summary: '1 ki pont, bónusz cselekvés: Rohanás.',
  },
  {
    key: 'step-disengage',
    label: 'Szél lépte: kitérés (Step of the Wind)',
    names: ['ki'],
    pool: 'ki',
    cost: 'bonus',
    uses: (c) => c.level,
    recharge: 'short',
    summary: '1 ki pont, bónusz cselekvés: Kitérés (Disengage).',
  },
  {
    key: 'relentless-endurance',
    names: ['relentless endurance'],
    cost: 'none',
    uses: () => 1,
    recharge: 'long',
    auto: true,
    summary: 'Ha 0 HP-ra esnél (és nem öl meg azonnal a sebzés), 1 HP-val állsz talpon; hosszú pihenőnként egyszer.',
  },
  {
    key: 'savage-attacks',
    names: ['savage attacks'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'Közelharci fegyverrel kritikus találatnál még egy fegyver-sebzéskocka.',
  },
  {
    key: 'cunning-action',
    names: ['cunning action', 'ravasz akció'],
    cost: 'none',
    recharge: 'long',
    auto: true,
    summary: 'A Rohanást, Kitérést és Elbújást bónusz cselekvésként is megteheted.',
  },
  ...SUBCLASS_RULES,
  ...CAPSTONE_RULES,
];

/** "Action Surge (one use)" -> "action surge". */
export const normalizeFeatureName = (name: string): string =>
  name
    .replace(/\([^()]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** The rules of the features a hero has (the derived feature list of the sheet), each once. */
export function featureRulesFor(features: Derived['features']): FeatureRule[] {
  const found = new Map<string, FeatureRule>();
  for (const f of features) {
    const n = normalizeFeatureName(f.name);
    for (const rule of FEATURE_RULES)
      if (rule.names.includes(n) && (!rule.text || rule.text.test(f.text ?? '')) && !rule.not?.test(f.text ?? '') && !found.has(rule.key))
        found.set(rule.key, rule);
  }
  return [...found.values()];
}

/** The key the uses of a rule are counted under (`featureUsed`): the rule's own, or its pool's. */
export const usageKey = (rule: FeatureRule): string => rule.pool ?? rule.key;

export const featureMax = (rule: FeatureRule, ctx: FeatureCtx): number | null => (rule.uses ? Math.max(0, Math.round(rule.uses(ctx))) : null);
export const featureRecharge = (rule: FeatureRule, ctx: FeatureCtx): Recharge => (typeof rule.recharge === 'function' ? rule.recharge(ctx) : rule.recharge);

/** What a spell slot of a level costs in sorcery points (Font of Magic: 1st to 5th level; 0 = it cannot be made). */
export const slotPointCost = (level: number): number => [0, 2, 3, 5, 6, 7][level] ?? 0;

/** The Rage damage bonus of a level (melee attacks). */
export const rageDamage = (level: number): number => (level >= 16 ? 4 : level >= 9 ? 3 : 2);
/** The Sneak Attack dice of a level: half the level rounded up, d6s. */
export const sneakDice = (level: number): string => `${Math.max(1, Math.ceil(level / 2))}d6`;
/** The Martial Arts die of a monk; the 2024 one is a size bigger. */
export const martialDie = (level: number, modern: boolean): number => (level >= 17 ? 10 : level >= 11 ? 8 : level >= 5 ? 6 : 4) + (modern ? 2 : 0);
/** Is it the 2024 monk? By its focus points (2nd level), or by the weapons its Martial Arts names. */
export const modernMonk = (features: readonly { name: string; text?: string }[]): boolean =>
  features.some((f) => {
    const n = normalizeFeatureName(f.name);
    return n === "monk's focus" || (n === 'martial arts' && /\bLight property\b/i.test(f.text ?? ''));
  });
/** The Bardic Inspiration die of a level. */
export const inspirationDie = (level: number): number => (level >= 15 ? 12 : level >= 10 ? 10 : level >= 5 ? 8 : 6);

/** The damage kinds Rage halves. */
export const RAGE_RESISTED = ['bludgeoning', 'piercing', 'slashing'];

/**
 * What an Arcane Recovery gives back: which slots (by spell level, index 0 = 1st) are recovered, highest first, from what is `used`
 * (a slot per level), within half the wizard's level in slot levels and none of 6th level or higher.
 */
export function arcaneRecovery(used: number[], level: number): number[] {
  const back = Array<number>(9).fill(0);
  let budget = Math.ceil(level / 2);
  for (let lv = 5; lv >= 1; lv--) {
    while ((used[lv - 1] ?? 0) - back[lv - 1] > 0 && budget >= lv) {
      back[lv - 1] += 1;
      budget -= lv;
    }
  }
  return back;
}

/** A feature as the client sees it (a hero token in the view): the uses left, what it costs, when it comes back. */
export interface FeatureView {
  key: string;
  name: string;
  summary: string;
  cost: FeatureCost;
  target?: 'touch' | 'ally' | 'summon' | 'creature';
  recharge: Recharge;
  /** Uses (points) between rests, null = no limit. */
  max: number | null;
  left: number | null;
  restOnly?: boolean;
  auto?: boolean;
  aimed?: boolean;
  range?: number;
  choices?: FeatureChoice[];
  /** With no use left something else pays for it now (a spell slot, sorcery points). */
  revive?: string;
  /** Rage is on / a die of inspiration is held ... for the features that have a state. */
  active?: boolean;
}

/** The hit dice of a hero (as many as the level): the die, how many are left. */
export interface HitDiceView {
  die: number;
  left: number;
  max: number;
}
