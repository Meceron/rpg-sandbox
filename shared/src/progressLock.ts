// Level, XP and subclass are not typed over by a player: XP comes from the DM, a level from the XP (the guided level-up), a subclass is
// chosen once; the spells keep to the class's table (lockSpells). The server applies this to every save that is not the DM's.
import { levelForXp, type Catalog, type Character } from './character';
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
  return lockSpells(before, out, catalog);
}
