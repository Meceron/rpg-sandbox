// The features that offer a choice of options kept on the sheet (Character.options): the Hunter's Hunter's Prey, Defensive Tactics and
// (2014) Superior Hunter's Defense. The chosen option joins the hero's features under its own name, so the engine's rules (FEATURE_RULES)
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
];

const nameOf = (s: string) => s.trim().toLowerCase().replace(/’/g, "'");

/** The options a feature of the hero offers (by its text: the options it names, or the 2014 ones); none for another feature. */
export function optionsFor(feature: { name: string; text?: string }): FeatureOption[] {
  const n = nameOf(feature.name);
  const all = FEATURE_OPTIONS.filter((o) => o.feature === n);
  if (!all.length) return [];
  const text = feature.text ?? '';
  const named = all.filter((o) => new RegExp(`\\b${o.name}\\b`, 'i').test(text));
  if (named.length) return named;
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
