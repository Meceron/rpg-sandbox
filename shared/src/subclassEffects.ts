// What a chosen subclass changes in the numbers, read from the names of its features (the catalog holds only a name and a text for them):
// Draconic Resilience (hit points, natural armor), the Dance bard's Unarmored Defense, the Champion's wider critical range; and of the class
// itself the Barbarian's and the Monk's Unarmored Defense.
import type { Ability, ClassDef } from './character';

export interface SubclassEffects {
  /** Hit points added per character level. */
  hpPerLevel: number;
  /** The base armor class with no armor on: 13 + Dex, or 10 + Dex + another ability. */
  naturalAc?: { base: number; plus: Ability[]; noShield?: boolean };
  /** The lowest d20 that is a critical hit with a weapon (20 when nothing widens it). */
  critFrom: number;
  /** Abilities whose modifier is added to the initiative (Gloom Stalker's Dread Ambusher: Wisdom). */
  initiative: Ability[];
}

export function subclassEffects(plain: ClassDef | undefined, subclassId: string | undefined, level: number): SubclassEffects {
  const out: SubclassEffects = { hpPerLevel: 0, critFrom: 20, initiative: [] };
  const sub = plain?.subclasses?.find((s) => s.id === subclassId);
  // the class's own Unarmored Defense: Barbarian 10 + Dex + Con (a shield still counts), Monk 10 + Dex + Wis (no armor and no shield)
  for (const f of (plain?.features ?? []).filter((x) => x.level <= level && x.name.trim().toLowerCase() === 'unarmored defense')) {
    const text = f.text ?? '';
    if (/Dexterity modifier \+ your Constitution|Dexterity and Constitution/i.test(text)) out.naturalAc = { base: 10, plus: ['con'] };
    else if (/Dexterity modifier \+ your Wisdom|Dexterity and Wisdom/i.test(text)) out.naturalAc = { base: 10, plus: ['wis'], noShield: true };
  }
  for (const f of (sub?.features ?? []).filter((x) => x.level <= level)) {
    const name = f.name.trim().toLowerCase();
    const text = f.text ?? '';
    if (name === 'draconic resilience') {
      out.hpPerLevel += 1; // +1 at the first level and +1 for each more (3 at the third level, then +1 each, in the 2024 book): the level in all
      if (/13 \+ your Dexterity/i.test(text)) out.naturalAc = { base: 13, plus: [] };
      else if (/Dexterity and Charisma/i.test(text)) out.naturalAc = { base: 10, plus: ['cha'] };
    } else if (name === 'unarmored defense' && /Dexterity and Charisma/i.test(text)) out.naturalAc = { base: 10, plus: ['cha'], noShield: true };
    else if (name === 'improved critical') out.critFrom = Math.min(out.critFrom, 19);
    else if (name === 'superior critical') out.critFrom = Math.min(out.critFrom, 18);
    else if (name === 'dread ambusher' && /initiative/i.test(text) && /Wisdom modifier/i.test(text)) out.initiative.push('wis');
  }
  return out;
}
