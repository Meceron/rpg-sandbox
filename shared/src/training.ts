// Weapon and armor training (proficiency). A class of the books says what it is trained with (an import fills ClassDef.armorTraining /
// weaponTraining); a class imported before that, or a built-in one, is looked up by name in the tables of the 2014 and 2024 books. A
// subclass, a race and a feat add what their text grants ("proficiency with medium armor, shields, and martial weapons"). A class the
// tables do not know (a data pack's) is trained with everything: nothing is taken away from it.
import { weaponKind } from './mastery';

export type ArmorKind = 'light' | 'medium' | 'heavy' | 'shield';

export interface Training {
  armor: ArmorKind[];
  /** 'simple', 'martial', 'martial-light' (Light martial weapons), 'martial-finesse-light' (Finesse or Light ones), or a weapon's name. */
  weapons: string[];
}

export const SIMPLE_WEAPONS = [
  'club',
  'dagger',
  'greatclub',
  'handaxe',
  'javelin',
  'light hammer',
  'mace',
  'quarterstaff',
  'sickle',
  'spear',
  'light crossbow',
  'dart',
  'shortbow',
  'sling',
];
export const MARTIAL_WEAPONS = [
  'battleaxe',
  'flail',
  'glaive',
  'greataxe',
  'greatsword',
  'halberd',
  'lance',
  'longsword',
  'maul',
  'morningstar',
  'pike',
  'rapier',
  'scimitar',
  'shortsword',
  'trident',
  'war pick',
  'warhammer',
  'whip',
  'blowgun',
  'hand crossbow',
  'heavy crossbow',
  'longbow',
  'net',
  'musket',
  'pistol',
];

/** The base weapon a name is of ("+1 Longsword" -> "longsword"; "Light Crossbow" is not a "crossbow"), longest name first; null: unknown. */
export function baseWeapon(name: string): string | null {
  const kind = ` ${weaponKind(name)} `;
  const found = [...SIMPLE_WEAPONS, ...MARTIAL_WEAPONS].sort((a, b) => b.length - a.length).find((w) => kind.includes(` ${w} `) || kind.includes(` ${w}s `));
  return found ?? null;
}

/** simple / martial by the books' weapon tables; null for a weapon they do not have (a homebrew one: no training is asked for it). */
export function weaponCategory(name: string): 'simple' | 'martial' | null {
  const base = baseWeapon(name);
  return !base ? null : SIMPLE_WEAPONS.includes(base) ? 'simple' : 'martial';
}

/** The kind of a worn armor or shield (by its Dex cap: none = light, 2 = medium, 0 = heavy). */
export function armorKind(e: { kind: string; dexCap: number | null }): ArmorKind | null {
  if (e.kind === 'shield') return 'shield';
  if (e.kind !== 'armor') return null;
  return e.dexCap === null ? 'light' : e.dexCap === 0 ? 'heavy' : 'medium';
}

const ALL: Training = { armor: ['light', 'medium', 'heavy', 'shield'], weapons: ['simple', 'martial'] };
const LIGHT: ArmorKind[] = ['light'];
const MEDIUM: ArmorKind[] = ['light', 'medium', 'shield'];
const T14: Record<string, Training> = {
  barbarian: { armor: MEDIUM, weapons: ['simple', 'martial'] },
  bard: { armor: LIGHT, weapons: ['simple', 'hand crossbow', 'longsword', 'rapier', 'shortsword'] },
  cleric: { armor: MEDIUM, weapons: ['simple'] },
  druid: {
    armor: MEDIUM,
    weapons: ['club', 'dagger', 'dart', 'javelin', 'mace', 'quarterstaff', 'scimitar', 'sickle', 'sling', 'spear'],
  },
  fighter: ALL,
  monk: { armor: [], weapons: ['simple', 'shortsword'] },
  paladin: ALL,
  ranger: { armor: MEDIUM, weapons: ['simple', 'martial'] },
  rogue: { armor: LIGHT, weapons: ['simple', 'hand crossbow', 'longsword', 'rapier', 'shortsword'] },
  sorcerer: { armor: [], weapons: ['dagger', 'dart', 'sling', 'quarterstaff', 'light crossbow'] },
  warlock: { armor: LIGHT, weapons: ['simple'] },
  wizard: { armor: [], weapons: ['dagger', 'dart', 'sling', 'quarterstaff', 'light crossbow'] },
  artificer: { armor: MEDIUM, weapons: ['simple'] },
};
const T24: Record<string, Training> = {
  ...T14,
  bard: { armor: LIGHT, weapons: ['simple'] },
  // the Divine Order (Protector) and the Primal Order (Warden) may add martial weapons and heavy armor: the choice is not kept, so the
  // more lenient one counts (no hero is punished for what they may be trained with)
  cleric: { armor: ['light', 'medium', 'heavy', 'shield'], weapons: ['simple', 'martial'] },
  druid: { armor: MEDIUM, weapons: ['simple', 'martial'] },
  monk: { armor: [], weapons: ['simple', 'martial-light'] },
  rogue: { armor: LIGHT, weapons: ['simple', 'martial-finesse-light'] },
  sorcerer: { armor: [], weapons: ['simple'] },
  wizard: { armor: [], weapons: ['simple'] },
};
/** The built-in (Hungarian) class names. */
const HU: Record<string, string> = {
  barbár: 'barbarian',
  bárd: 'bard',
  pap: 'cleric',
  druida: 'druid',
  harcos: 'fighter',
  szerzetes: 'monk',
  zsivány: 'rogue',
  varázsló: 'wizard',
  boszorkánymester: 'warlock',
  vadász: 'ranger',
};

/** A class's own training: the book's (an import), else the table of its edition by name; null for a class the tables do not know. */
export function classTraining(cls: { name: string; source: string; armorTraining?: string[]; weaponTraining?: string[] } | undefined): Training | null {
  if (!cls) return null;
  if (cls.armorTraining || cls.weaponTraining)
    return {
      armor: (cls.armorTraining ?? []).filter((a): a is ArmorKind => ['light', 'medium', 'heavy', 'shield'].includes(a)),
      weapons: cls.weaponTraining ?? [],
    };
  const name = cls.name.trim().toLowerCase();
  const key = HU[name] ?? name;
  const table = /xphb|2024/i.test(cls.source) ? T24 : T14;
  const t = table[key];
  return t ? { armor: [...t.armor], weapons: [...t.weapons] } : null;
}

/** What a text grants: "proficiency with light and medium armor", "training with Heavy armor", "proficient with martial weapons", weapon names. */
export function trainingFromText(text: string | undefined): Training {
  const out: Training = { armor: [], weapons: [] };
  if (!text) return out;
  // a feat's prerequisite ("Prerequisite: Proficiency with medium armor") asks for training, it does not grant it
  const grants = text.replace(/prerequisites?[^\n]*/gi, '');
  for (const m of grants.matchAll(/\b(?:proficiency|proficient|training) (?:with|in) ([^.;:]{1,160})/gi)) {
    const part = ` ${m[1].toLowerCase()} `;
    const armorWord = /\barmou?r\b/.test(part);
    if (armorWord && /\blight\b/.test(part)) out.armor.push('light');
    if (armorWord && /\bmedium\b/.test(part)) out.armor.push('medium');
    if (armorWord && /\bheavy\b/.test(part)) out.armor.push('heavy');
    if (/\bshields?\b/.test(part)) out.armor.push('shield');
    if (/\bsimple weapons?\b/.test(part)) out.weapons.push('simple');
    if (/\bmartial weapons?\b/.test(part)) out.weapons.push('martial');
    for (const w of [...SIMPLE_WEAPONS, ...MARTIAL_WEAPONS])
      if (part.includes(` ${w} `) || part.includes(` ${w}s `) || part.includes(` ${w},`) || part.includes(` ${w}s,`)) out.weapons.push(w);
  }
  return out;
}

/** The hero's training: the class's, with what the subclass, the race and the feats add; null: anything goes (an unknown class). */
export function heroTraining(cls: Parameters<typeof classTraining>[0], texts: (string | undefined)[]): Training | null {
  const base = classTraining(cls);
  if (!base) return null;
  for (const t of texts) {
    const got = trainingFromText(t);
    base.armor.push(...got.armor);
    base.weapons.push(...got.weapons);
  }
  // medium armor training brings the light one (the books grant them together)
  if (base.armor.includes('heavy') || base.armor.includes('medium')) base.armor.push('light');
  return { armor: [...new Set(base.armor)], weapons: [...new Set(base.weapons)] };
}

/** Whether the training covers a weapon (its catalog name; the properties for the 2024 Monk and Rogue). A weapon the tables lack: yes. */
export function weaponTrained(t: Training | null, name: string, properties: string[] = []): boolean {
  if (!t) return true;
  const cat = weaponCategory(name);
  if (!cat) return true;
  const base = baseWeapon(name)!;
  const has = (p: string) => properties.some((x) => x.toLowerCase().startsWith(p));
  return (
    t.weapons.includes(cat) ||
    t.weapons.includes(base) ||
    (cat === 'martial' && t.weapons.includes('martial-light') && has('light')) ||
    (cat === 'martial' && t.weapons.includes('martial-finesse-light') && (has('light') || has('finesse')))
  );
}

/** The worn armor or shield the hero is not trained with (its name), if any. */
export function untrainedArmor(t: Training | null, equipment: { name: string; kind: string; dexCap: number | null; equipped: boolean }[]): string | undefined {
  if (!t) return undefined;
  return equipment.find((e) => {
    const kind = e.equipped ? armorKind(e) : null;
    return !!kind && !t.armor.includes(kind);
  })?.name;
}
