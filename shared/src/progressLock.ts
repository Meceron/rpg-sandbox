// Level, XP and subclass are not typed over by a player: XP comes from the DM, a level from the XP (the guided level-up), a subclass is
// chosen once; the spells keep to the class's table (lockSpells). The server applies this to every save that is not the DM's.
// A lineage and the picks of a Skilled feat are chosen once too (keepChoices, applied to what the save brings before it is checked).
import { levelForXp, type Catalog, type Character } from './character';
import { featSkillCount, heroFeats } from './featRules';
import { subclassDue } from './subclass';
import { lockSpells } from './spellReady';

export function lockProgress(before: Character, after: Character, catalog: Catalog): Character {
  const level = Math.min(Math.max(before.level, after.level), Math.max(before.level, levelForXp(before.xp)));
  const out: Character = { ...after, xp: before.xp, level };
  if (before.subclassId) {
    // a swap of the class would be a way to choose again
    out.classId = before.classId;
    out.subclassId = before.subclassId;
  } else if (
    out.subclassId &&
    !subclassDue(
      catalog.classes.find((k) => k.id === out.classId),
      level,
    )
  )
    delete out.subclassId;
  // the Divine / Primal Order is chosen once (the DM may change it)
  if (before.order && before.classId === out.classId) out.order = before.order;
  return lockSpells(before, out, catalog);
}

/** What of a saved sheet is chosen for good. */
export interface KeptChoices {
  /** The subrace or lineage is chosen (and with it the race). */
  lineage: boolean;
  /** The saved picks of the Skilled feat, by feat id: those feats stay on the sheet too. */
  skills: Record<string, string[]>;
  /** The background gives one of those feats, so it stays. */
  background: boolean;
}

export function keptChoices(c: Character, catalog: Catalog): KeptChoices {
  const skills: KeptChoices['skills'] = {};
  let background = false;
  for (const feat of heroFeats(c, catalog)) {
    const picked = featSkillCount(feat) ? (c.featChoices?.[feat.id]?.skills ?? []) : [];
    if (!picked.length) continue; // taken, nothing picked yet: still open
    skills[feat.id] = picked;
    if (!c.feats?.includes(feat.id)) background = true;
  }
  // a lineage the books of the world no longer have can be chosen again
  const lineage = !!catalog.races.find((r) => r.id === c.raceId)?.subraces?.some((s) => s.id === c.subraceId);
  return { lineage, skills, background };
}

/** A player's save with what was chosen for good put back: the rest of the sheet is checked against that. */
export function keepChoices(before: Character, input: Partial<Character>, catalog: Catalog): Partial<Character> {
  const kept = keptChoices(before, catalog);
  const out = { ...input };
  if (kept.lineage) {
    out.raceId = before.raceId;
    out.subraceId = before.subraceId;
  }
  if (kept.background && out.backgroundId !== before.backgroundId) {
    out.backgroundId = before.backgroundId;
    out.backgroundBonus = before.backgroundBonus;
    out.backgroundTool = before.backgroundTool;
  }
  for (const [id, picked] of Object.entries(kept.skills)) {
    const feats = Array.isArray(out.feats) ? out.feats : [];
    if (before.feats?.includes(id) && !feats.includes(id)) out.feats = [...feats, id];
    const now = out.featChoices?.[id];
    const more = (Array.isArray(now?.skills) ? now.skills : []).filter((s) => !picked.includes(s));
    out.featChoices = { ...out.featChoices, [id]: { ...now, skills: [...picked, ...more] } };
  }
  return out;
}
