// The features that offer a choice of options kept on the sheet (Character.options): the Hunter's Hunter's Prey, Defensive Tactics and
// (2014) Superior Hunter's Defense, the Dragonborn's ancestry, the Draconic Sorcerer's Elemental Affinity, the Totem Spirit / Rage of the
// Wilds of a barbarian and the 2024 cleric's Blessed Strikes. The chosen option joins the hero's features under its own name, so the engine's rules (FEATURE_RULES)
// find it like any other feature. The edition is read from the feature's text: the 2024 text names its options, the 2014 text of the
// rulebook only says "one of the following features of your choice".

export interface FeatureOption {
  key: string;
  /** The feature that offers it, by its name (lower case). */
  feature: string;
  /** The name it joins the features with (the rules know it by this). */
  name: string;
  label: string;
  /** In the 2014 book (the 2024 options are the ones the feature's text names). */
  y2014: boolean;
  text: string;
  /** Skills it makes the hero proficient with, the proficiency bonus doubled. */
  skills?: string[];
}

export const FEATURE_OPTIONS: FeatureOption[] = [
  {
    key: 'colossus-slayer',
    feature: "hunter's prey",
    name: 'Colossus Slayer',
    label: 'Colossus Slayer (+1d8 a már sebesült célpontnak, körönként egyszer)',
    y2014: true,
    text: 'Once per turn, a weapon hit on a creature that is missing any of its hit points deals an extra 1d8 damage.',
  },
  {
    key: 'giant-killer',
    feature: "hunter's prey",
    name: 'Giant Killer',
    label: 'Giant Killer (reakció-támadás a melletted álló nagy lényre, ha rád támad)',
    y2014: true,
    text: 'When a Large or larger creature within 5 feet hits or misses you with an attack, you can use your reaction to attack it.',
  },
  {
    key: 'horde-breaker',
    feature: "hunter's prey",
    name: 'Horde Breaker',
    label: 'Horde Breaker (körönként még egy támadás az első célpont melletti lényre)',
    y2014: true,
    text: 'Once on each of your turns when you make a weapon attack, you can make another attack with the same weapon against a different creature within 5 feet of the original target.',
  },
  {
    key: 'escape-the-horde',
    feature: 'defensive tactics',
    name: 'Escape the Horde',
    label: 'Escape the Horde (a lehetőségi támadások ellened hátránnyal)',
    y2014: true,
    text: 'Opportunity attacks against you are made with disadvantage.',
  },
  {
    key: 'multiattack-defense',
    feature: 'defensive tactics',
    name: 'Multiattack Defense',
    label: 'Multiattack Defense (aki eltalált, a kör többi támadása ellened hátránnyal / 2014: +4 AC)',
    y2014: true,
    text: 'When a creature hits you with an attack, its other attacks against you this turn are harder (2014: +4 AC against them; 2024: disadvantage).',
  },
  {
    key: 'steel-will',
    feature: 'defensive tactics',
    name: 'Steel Will',
    label: 'Steel Will (előny a megrémítés elleni mentőkre)',
    y2014: true,
    text: 'You have advantage on saving throws against being frightened.',
  },
  {
    key: 'evasion',
    feature: "superior hunter's defense",
    name: 'Evasion',
    label: 'Evasion (Ügyesség-mentős félsebzésnél siker: semmi, kudarc: fele)',
    y2014: true,
    text: 'When an effect allows a Dexterity saving throw to take only half damage, you take no damage on a success and half on a failure.',
  },
  {
    key: 'stand-against-the-tide',
    feature: "superior hunter's defense",
    name: 'Stand Against the Tide',
    label: 'Stand Against the Tide (a DM vezeti)',
    y2014: true,
    text: 'When a hostile creature misses you with a melee attack, you can use your reaction to force it to repeat the attack against another creature of your choice.',
  },
  {
    key: 'uncanny-dodge',
    feature: "superior hunter's defense",
    name: 'Uncanny Dodge',
    label: 'Uncanny Dodge (reakcióval a sebzés fele)',
    y2014: true,
    text: 'When an attacker that you can see hits you with an attack, you can use your reaction to halve the attack’s damage against you.',
  },
  // the Dragonborn's ancestry (both books: the table of the race is not in the catalog's text)
  {
    key: 'ancestry-black',
    feature: 'draconic ancestry',
    name: 'Black Dragon Ancestry',
    label: 'Black (acid: ellenállás sav-sebzésre)',
    y2014: true,
    text: 'You have resistance to acid damage.',
  },
  {
    key: 'ancestry-blue',
    feature: 'draconic ancestry',
    name: 'Blue Dragon Ancestry',
    label: 'Blue (lightning: ellenállás villám-sebzésre)',
    y2014: true,
    text: 'You have resistance to lightning damage.',
  },
  {
    key: 'ancestry-brass',
    feature: 'draconic ancestry',
    name: 'Brass Dragon Ancestry',
    label: 'Brass (fire: ellenállás tűz-sebzésre)',
    y2014: true,
    text: 'You have resistance to fire damage.',
  },
  {
    key: 'ancestry-bronze',
    feature: 'draconic ancestry',
    name: 'Bronze Dragon Ancestry',
    label: 'Bronze (lightning: ellenállás villám-sebzésre)',
    y2014: true,
    text: 'You have resistance to lightning damage.',
  },
  {
    key: 'ancestry-copper',
    feature: 'draconic ancestry',
    name: 'Copper Dragon Ancestry',
    label: 'Copper (acid: ellenállás sav-sebzésre)',
    y2014: true,
    text: 'You have resistance to acid damage.',
  },
  {
    key: 'ancestry-gold',
    feature: 'draconic ancestry',
    name: 'Gold Dragon Ancestry',
    label: 'Gold (fire: ellenállás tűz-sebzésre)',
    y2014: true,
    text: 'You have resistance to fire damage.',
  },
  {
    key: 'ancestry-green',
    feature: 'draconic ancestry',
    name: 'Green Dragon Ancestry',
    label: 'Green (poison: ellenállás méreg-sebzésre)',
    y2014: true,
    text: 'You have resistance to poison damage.',
  },
  {
    key: 'ancestry-red',
    feature: 'draconic ancestry',
    name: 'Red Dragon Ancestry',
    label: 'Red (fire: ellenállás tűz-sebzésre)',
    y2014: true,
    text: 'You have resistance to fire damage.',
  },
  {
    key: 'ancestry-silver',
    feature: 'draconic ancestry',
    name: 'Silver Dragon Ancestry',
    label: 'Silver (cold: ellenállás hideg-sebzésre)',
    y2014: true,
    text: 'You have resistance to cold damage.',
  },
  {
    key: 'ancestry-white',
    feature: 'draconic ancestry',
    name: 'White Dragon Ancestry',
    label: 'White (cold: ellenállás hideg-sebzésre)',
    y2014: true,
    text: 'You have resistance to cold damage.',
  },
  // the Draconic Sorcerer's Elemental Affinity (2024: the type is chosen here; 2014: the ancestor's type)
  {
    key: 'affinity-acid',
    feature: 'elemental affinity',
    name: 'Acid Affinity',
    label: 'Acid (sav; a 2014-es könyvben az ősöd sárkányának típusa)',
    y2014: true,
    text: 'Your spells that deal acid damage add your Charisma modifier to one damage roll.',
  },
  {
    key: 'affinity-cold',
    feature: 'elemental affinity',
    name: 'Cold Affinity',
    label: 'Cold (hideg; a 2014-es könyvben az ősöd sárkányának típusa)',
    y2014: true,
    text: 'Your spells that deal cold damage add your Charisma modifier to one damage roll.',
  },
  {
    key: 'affinity-fire',
    feature: 'elemental affinity',
    name: 'Fire Affinity',
    label: 'Fire (tűz; a 2014-es könyvben az ősöd sárkányának típusa)',
    y2014: true,
    text: 'Your spells that deal fire damage add your Charisma modifier to one damage roll.',
  },
  {
    key: 'affinity-lightning',
    feature: 'elemental affinity',
    name: 'Lightning Affinity',
    label: 'Lightning (villám; a 2014-es könyvben az ősöd sárkányának típusa)',
    y2014: true,
    text: 'Your spells that deal lightning damage add your Charisma modifier to one damage roll.',
  },
  {
    key: 'affinity-poison',
    feature: 'elemental affinity',
    name: 'Poison Affinity',
    label: 'Poison (méreg; a 2014-es könyvben az ősöd sárkányának típusa)',
    y2014: true,
    text: 'Your spells that deal poison damage add your Charisma modifier to one damage roll.',
  },
  // the Totem Warrior's Totem Spirit (2014) and the Wild Heart's Rage of the Wilds (2024): Bear, Eagle, Wolf
  {
    key: 'totem-bear',
    feature: 'totem spirit',
    name: 'Totem: Bear',
    label: 'Bear (dühöngve ellenállás minden sebzésre, kivéve a pszichikait)',
    y2014: true,
    text: 'While raging, you have resistance to all damage except psychic damage.',
  },
  {
    key: 'totem-eagle',
    feature: 'totem spirit',
    name: 'Totem: Eagle',
    label: 'Eagle (dühöngve a lehetőségi támadások ellened hátránnyal)',
    y2014: true,
    text: 'While raging, other creatures have disadvantage on opportunity attack rolls against you.',
  },
  {
    key: 'totem-wolf',
    feature: 'totem spirit',
    name: 'Totem: Wolf',
    label: 'Wolf (dühöngve a társaid előnnyel támadják a melletted álló ellenséget)',
    y2014: true,
    text: 'While raging, your friends have advantage on melee attack rolls against any creature within 5 feet of you that is hostile to you.',
  },
  {
    key: 'wilds-bear',
    feature: 'rage of the wilds',
    name: 'Bear',
    label: 'Bear (dühöngve ellenállás mindenre, kivéve erő, nekrotikus, pszichikai, sugárzó)',
    y2014: true,
    text: 'While your Rage is active, you have Resistance to every damage type except Force, Necrotic, Psychic, and Radiant.',
  },
  {
    key: 'wilds-eagle',
    feature: 'rage of the wilds',
    name: 'Eagle',
    label: 'Eagle (Disengage és Dash a düh kezdetekor, később bónusz cselekvésként)',
    y2014: true,
    text: 'When you activate your Rage, you can take the Disengage and Dash actions as part of that Bonus Action.',
  },
  {
    key: 'wilds-wolf',
    feature: 'rage of the wilds',
    name: 'Wolf',
    label: 'Wolf (dühöngve a társaid előnnyel támadják a melletted álló ellenséget)',
    y2014: true,
    text: 'While your Rage is active, your allies have Advantage on attack rolls against any enemy of yours within 5 feet of you.',
  },
  {
    key: 'blessed-divine-strike',
    feature: 'blessed strikes',
    name: 'Divine Strike',
    label: 'Divine Strike (fegyveres találat: +1d8 sugárzó, 14. szinttől 2d8, körönként egyszer)',
    y2014: true,
    text: 'Once on each of your turns when you hit a creature with an attack roll using a weapon, you can cause the target to take an extra 1d8 Necrotic or Radiant damage (your choice). This extra damage increases to 2d8 at Cleric level 14.',
  },
  {
    key: 'blessed-potent-spellcasting',
    feature: 'blessed strikes',
    name: 'Potent Spellcasting',
    label: 'Potent Spellcasting (a Wisdom-módosító a pap-cantripek sebzéséhez)',
    y2014: true,
    text: 'Add your Wisdom modifier to the damage you deal with any Cleric cantrip.',
  },
  // Blessings of Knowledge (Knowledge Domain): two skills of the four, as one choice
  ...(
    [
      ['arcana', 'history', 'Arkánum és Történelem'],
      ['arcana', 'nature', 'Arkánum és Természet'],
      ['arcana', 'religion', 'Arkánum és Vallás'],
      ['history', 'nature', 'Történelem és Természet'],
      ['history', 'religion', 'Történelem és Vallás'],
      ['nature', 'religion', 'Természet és Vallás'],
    ] as const
  ).map(([a, b, label]) => ({
    key: `knowledge-${a}-${b}`,
    feature: 'blessings of knowledge',
    name: `Knowledge: ${label}`,
    label: `${label} (jártasság, dupla jártassági bónusszal)`,
    y2014: true,
    text: 'You are proficient in the two chosen skills, and your proficiency bonus is doubled for any ability check you make that uses either of them.',
    skills: [a, b],
  })),
];

const nameOf = (s: string) => s.trim().toLowerCase().replace(/’/g, "'");
/** A feature's name as the options know it (lower case, straight apostrophe). */
export const normalizeOptionFeature = nameOf;

/** The options a feature of the hero offers (by its text: the options it names, or the 2014 ones); none for another feature. */
export function optionsFor(feature: { name: string; text?: string }): FeatureOption[] {
  const n = nameOf(feature.name);
  const all = FEATURE_OPTIONS.filter((o) => o.feature === n);
  if (!all.length) return [];
  const text = feature.text ?? '';
  const named = all.filter((o) => new RegExp(`\\b${o.name}\\b`, 'i').test(text));
  if (named.length) return named;
  // the 2014 (Tasha's) Blessed Strikes is one feature, not the 2024 cleric's choice of two
  if (n === 'blessed strikes' && !/following options/i.test(text)) return [];
  // the 2024 Superior Hunter's Defense is no choice (it names no option, and says what it does)
  if (n === "superior hunter's defense" && /\bresistance\b/i.test(text)) return [];
  return all.filter((o) => o.y2014);
}

/** The features of a hero that offer options, each with its options. */
export function optionFeaturesOf(features: { name: string; text?: string }[]): { feature: string; label: string; options: FeatureOption[] }[] {
  return features.flatMap((f) => {
    const options = optionsFor(f);
    return options.length ? [{ feature: nameOf(f.name), label: f.name.trim(), options }] : [];
  });
}

/** The chosen options that fit the hero's features (a choice of a feature the hero has not, or not offered there, is left out). */
export function chosenOptions(features: { name: string; text?: string }[], chosen: Record<string, string> | undefined): FeatureOption[] {
  if (!chosen) return [];
  return optionFeaturesOf(features).flatMap((f) => f.options.filter((o) => o.key === chosen[f.feature]));
}

/** Stored choices, cleaned: feature name -> a known option of it. */
export function sanitizeOptions(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, key] of Object.entries(v as Record<string, unknown>))
    if (typeof key === 'string' && FEATURE_OPTIONS.some((o) => o.feature === k && o.key === key)) out[k] = key;
  return out;
}
