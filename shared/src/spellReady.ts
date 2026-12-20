// Which spells a hero has ready (5e), by the class's spell table (spellPrep): the ones always ready (race, subclass, feats), the class's
// cantrips, and the spells prepared. A change of the prepared ones a player makes waits for the next long rest (or the DM's yes).
import { chosenOrder } from './classOrder';
import { deriveStats, type Catalog, type Character } from './character';
import { coinValue } from './money';
import { spellGrants } from './spellGrants';
import { bookSize, prepLimits, type SpellPrep } from './spellPrep';
import { withSubclass } from './subclass';

/** Copying a spell into a spellbook: 50 GP a spell level (in copper). */
export const BOOK_COPY_CP_PER_LEVEL = 5000;

export interface SpellReadiness {
  prep: SpellPrep;
  /** Always ready, counted in no limit: given or picked by the race, the subclass, a feat (id -> where from). */
  always: Map<string, string>;
  /** The class's own cantrips and level 1+ spells on the sheet (for a spellbook: the book). */
  cantrips: string[];
  leveled: string[];
  /** Cantrips, prepared (known) spells and the book's free size at the hero's level; undefined: no limit. */
  limits: { cantrips?: number; spells?: number; book?: number };
  /** The level 1+ spells ready now (a 'known' caster: all of them; no prepared list kept yet: all of them). */
  prepared: Set<string>;
  /** The prepared list asked for, waiting for a long rest. */
  pending?: Set<string>;
  /** A spellbook's spells copied in for gold: over the book's free size. */
  copies: string[];
  /** The highest spell level the class's slots reach at the hero's level (pact slots too); 0: cantrips only. */
  maxLevel: number;
}

/** The readiness of a hero's spells; null when the class keeps no spell table (no limit, every spell on the sheet is ready). Needs the spells in the catalog. */
export function spellReadiness(c: Character, catalog: Catalog): SpellReadiness | null {
  const plain = catalog.classes.find((k) => k.id === c.classId);
  const prep = plain && withSubclass(plain, c.subclassId).spellPrep;
  if (!prep) return null;
  const always = new Map<string, string>();
  for (const g of spellGrants(c, catalog)) {
    for (const id of g.spells) always.set(id, g.label);
    for (const [key, ids] of Object.entries(c.spellPicks ?? {})) if (key.startsWith(`${g.key}|`)) for (const id of ids) always.set(id, g.label);
  }
  const levelOf = new Map((catalog.spells ?? []).map((s) => [s.id, s.level]));
  const own = (c.spells ?? []).filter((id) => !always.has(id));
  const cantrips = own.filter((id) => levelOf.get(id) === 0);
  const leveled = own.filter((id) => levelOf.get(id) !== 0);
  const stats = deriveStats(c, catalog);
  const limits = { ...prepLimits(prep, c.level, stats.mods), ...(prep.book ? { book: bookSize(prep, c.level) } : {}) };
  // the 2024 Thaumaturge / Magician knows one more cantrip
  if (limits.cantrips !== undefined && chosenOrder(stats.features, c.order)?.cantrip) limits.cantrips += 1;
  const maxLevel = stats.spellSlots.reduce((max, n, i) => (n > 0 ? i + 1 : max), 0);
  const keeps = prep.mode !== 'known';
  const prepared = new Set(keeps && c.prepared ? leveled.filter((id) => c.prepared!.includes(id)) : leveled);
  const pending = keeps && c.pendingPrepared ? new Set(leveled.filter((id) => c.pendingPrepared!.includes(id))) : undefined;
  const copies = prep.mode === 'book' ? leveled.filter((id) => c.bookCopies?.includes(id)) : [];
  return { prep, always, cantrips, leveled, limits, prepared, ...(pending ? { pending } : {}), copies, maxLevel };
}

/** The spells a hero may cast now; null: any spell of the sheet (no spell table). */
export function castableSpells(c: Character, catalog: Catalog): Set<string> | null {
  const r = spellReadiness(c, catalog);
  return r && new Set([...r.always.keys(), ...r.cantrips, ...r.prepared]);
}

/** Keep the ones the sheet had, then the new ones up to the limit. */
function capped(now: string[], had: readonly string[], limit: number | undefined): string[] {
  if (limit === undefined || now.length <= limit) return now;
  const kept = now.filter((id) => had.includes(id));
  return [...kept, ...now.filter((id) => !had.includes(id)).slice(0, Math.max(0, limit - kept.length))];
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * A player's save, by the spell table: no more cantrips and spells (the book) than the level allows (what the sheet had is kept), and the
 * prepared list is not changed at once: the new one waits in pendingPrepared for a long rest or the DM. The first prepared list of a sheet is
 * taken at once (a sheet that sends none: its spells, up to the limit). The DM's saves do not come here.
 */
export function lockSpells(before: Character, after: Character, catalog: Catalog, opts: { creating?: boolean } = {}): Character {
  const r = spellReadiness(after, catalog);
  const had = before.spells ?? [];
  if (!r) {
    // a class with no spellcasting learns no spell of its own: what stays is what the sheet had (the DM's gift, an old sheet) and what the race,
    // the subclass and the feats give or let it pick. A class with spellcasting but no table is not narrowed here (its class list is, in the sanitizer).
    const plain = catalog.classes.find((k) => k.id === after.classId);
    if (!plain || withSubclass(plain, after.subclassId).spellcasting) return after;
    const given = new Set([...spellGrants(after, catalog).flatMap((g) => g.spells), ...Object.values(after.spellPicks ?? {}).flat()]);
    return { ...after, spells: (after.spells ?? []).filter((id) => given.has(id) || had.includes(id)) };
  }
  // the spells a hero learns are chosen when it is made and when it levels up: a save without either keeps what the sheet learned
  // (cantrips, a known caster's spells, the spellbook, the race's and feats' picks); a list caster's pool and the prepared lists stay free,
  // and a wizard still copies spells into the book for gold
  const learning = !!opts.creating || (after.level ?? 1) > (before.level ?? 1);
  const was = learning ? null : spellReadiness(before, catalog);
  if (!learning) {
    after = { ...after, spellPicks: before.spellPicks };
    if (!after.spellPicks) delete after.spellPicks;
  }
  const cantrips = was ? was.cantrips : capped(r.cantrips, had, r.limits.cantrips);
  // a spellbook: the copies are paid for (the purse is lighter by their price than it was), the other spells fit its free size
  const levelOf = new Map((catalog.spells ?? []).map((s) => [s.id, s.level]));
  const fresh = r.copies.filter((id) => !before.bookCopies?.includes(id));
  const price = fresh.reduce((sum, id) => sum + (levelOf.get(id) ?? 1) * BOOK_COPY_CP_PER_LEVEL, 0);
  const paid = coinValue(before.coins) - coinValue(after.coins) >= price;
  // a new copy needs the gold, and a spell the hero's slots reach (a scroll of a higher level is not copied yet)
  const copies = r.copies.filter((id) => !fresh.includes(id) || (paid && (levelOf.get(id) ?? 1) <= r.maxLevel));
  // a new spell above the level the hero's slots reach is not taken (one the sheet had stays: an old sheet, the DM's gift)
  let free = r.leveled.filter((id) => !copies.includes(id) && (had.includes(id) || (levelOf.get(id) ?? 1) <= r.maxLevel));
  // the spellbook without a level up: what it had (the new copies are added below)
  if (was && r.prep.mode === 'book') free = was.leveled.filter((id) => !was.copies.includes(id));
  // a known caster (Bard, Sorcerer, Warlock, 2014 Ranger) learns and swaps only on a level up (or in the wizard): without one, what it knew
  if (was && r.prep.mode === 'known') free = was.leveled;
  const leveled = [...capped(free, had, r.prep.mode === 'known' ? r.limits.spells : r.prep.mode === 'book' ? r.limits.book : undefined), ...copies];
  // the race's / feats' picks back as they were (a save without learning): their spells are the before's always-ready ones
  const always = was ? was.always : r.always;
  const kept = (after.spells ?? []).filter((id) => always.has(id) || cantrips.includes(id) || leveled.includes(id));
  // a learned spell the sheet dropped without a level up comes back
  const back = [...cantrips, ...leveled, ...(was ? [...was.always.keys()].filter((id) => had.includes(id)) : [])];
  const out: Character = { ...after, spells: [...kept, ...back.filter((id) => !kept.includes(id))] };
  delete out.prepared;
  delete out.pendingPrepared;
  delete out.bookCopies;
  if (copies.length) out.bookCopies = copies;
  if (r.prep.mode === 'known') return out;
  const mine = (list: string[] | undefined) => list?.filter((id) => leveled.includes(id));
  if (!before.prepared) {
    // the sheet's first list (an old sheet that kept none: its spells, up to the limit), so no more is ready than the table allows
    out.prepared = capped(mine(after.pendingPrepared ?? after.prepared) ?? leveled, [], r.limits.spells);
    return out;
  }
  const prepared = mine(before.prepared)!;
  out.prepared = prepared;
  const wish = mine(after.pendingPrepared);
  if (wish && !same(wish, prepared)) out.pendingPrepared = capped(wish, prepared, r.limits.spells);
  return out;
}

/** The long rest: the prepared list asked for takes effect. Returns whether the sheet changed. */
export function applyPendingPrepared(c: Character): boolean {
  if (!c.pendingPrepared) return false;
  c.prepared = c.pendingPrepared;
  delete c.pendingPrepared;
  return true;
}
