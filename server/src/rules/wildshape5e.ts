// Wild Shape at the table: taking a beast's shape and leaving it. The token keeps being the hero (name, owner, sheet, conditions); only
// the numbers of the form are laid over it, and the hero's own are put back when the form ends.
import {
  abilityMod,
  normalizeFeatureName,
  wildEdition,
  wildForms,
  wildLimits,
  wildTempHp,
  type Ability,
  type MonsterDef,
  type Token,
  type WildForm,
} from '@rpg/shared';
import { catalogOf, type Room } from '../room-core';
import { heroOf, type Hero } from './features5e';

export const isWildRule = (key: string): boolean => key === 'wild-shape' || key === 'wild-shape-2014';

const hasFeature = (hero: Hero, name: string): boolean => hero.d.features.some((f) => normalizeFeatureName(f.name) === name);

export const isMoon = (hero: Hero): boolean => hasFeature(hero, 'circle forms');

/** The beast a shaped hero is (undefined: not shaped, or the bestiary no longer has it). */
export const formOf = (room: Room, t: Token): MonsterDef | undefined =>
  t.wild ? catalogOf(room.rulesetId, room.worldId).monsters.find((m) => m.id === t.wild!.monsterId) : undefined;

/** The beasts this hero may turn into now (none for one without Wild Shape). */
export function wildChoices(room: Room, hero: Hero): { monster: MonsterDef; cost: number }[] {
  const feature = hero.d.features.find((f) => normalizeFeatureName(f.name) === 'wild shape');
  if (!feature) return [];
  const limits = wildLimits(wildEdition(feature.text ?? ''), hero.ctx.level, isMoon(hero));
  return wildForms(catalogOf(room.rulesetId, room.worldId).monsters, limits);
}

/** The list a client picks from. */
export function wildFormList(room: Room, t: Token): WildForm[] {
  const hero = heroOf(room, t);
  if (!hero) return [];
  return wildChoices(room, hero).map(({ monster: m, cost }) => ({
    id: m.id,
    name: m.name,
    cr: m.cr,
    size: m.size,
    hp: m.hp,
    ac: m.ac,
    speedText: m.speedText,
    cost,
  }));
}

/** The form's numbers over the hero's (whose are kept in `own`). The 2014 hit points are set when the form is taken, not here. */
function dress(t: Token, m: MonsterDef, hero: Hero): void {
  // the 2024 Circle of the Moon: 13 + Wisdom, when the beast's own is lower
  t.ac = t.wild!.moon && t.wild!.edition === '2024' ? Math.max(m.ac, 13 + hero.d.mods.wis) : m.ac;
  t.speed = m.speed;
  t.initBonus = m.initBonus;
}

/** Turn into a beast (the hero leaves an earlier form first). Returns what the log says about hit points and AC. */
export function takeForm(t: Token, m: MonsterDef, hero: Hero): string {
  shedForm(t);
  const feature = hero.d.features.find((f) => normalizeFeatureName(f.name) === 'wild shape');
  const edition = wildEdition(feature?.text ?? '');
  const moon = isMoon(hero);
  t.wild = { monsterId: m.id, name: m.name, edition, ...(moon ? { moon: true } : {}), own: { ac: t.ac, speed: t.speed, initBonus: t.initBonus } };
  dress(t, m, hero);
  if (edition === '2014') {
    t.wild.own.hp = t.hp;
    t.wild.own.maxHp = t.maxHp;
    t.hp = t.maxHp = m.hp;
    return `${m.hp} HP, VÉ ${t.ac}`;
  }
  const temp = wildTempHp(hero.ctx.level, moon);
  t.tempHp = Math.max(t.tempHp ?? 0, temp); // temporary hit points do not add up
  return `${temp} ideiglenes HP, VÉ ${t.ac}`;
}

/** Back to the hero's own shape; the name of the form it left, or null when it was in none. */
export function shedForm(t: Token): string | null {
  const w = t.wild;
  if (!w) return null;
  t.ac = w.own.ac;
  t.speed = w.own.speed;
  t.initBonus = w.own.initBonus;
  if (w.own.maxHp !== undefined) {
    t.maxHp = w.own.maxHp;
    t.hp = w.own.hp ?? w.own.maxHp;
  }
  delete t.wild;
  return w.name;
}

/** The sheet writes the hero's numbers on the token: under a form they go to `own`, and the form stays on top. */
export function syncUnderForm(room: Room, t: Token, sync: () => void): void {
  const w = t.wild;
  if (!w) return sync();
  const shaped = { hp: t.hp, maxHp: t.maxHp };
  shedForm(t);
  sync();
  const m = catalogOf(room.rulesetId, room.worldId).monsters.find((x) => x.id === w.monsterId);
  const hero = heroOf(room, t);
  if (!m || !hero) return;
  t.wild = { ...w, own: { ac: t.ac, speed: t.speed, initBonus: t.initBonus } };
  dress(t, m, hero);
  if (w.own.maxHp !== undefined) {
    t.wild.own.hp = t.hp;
    t.wild.own.maxHp = t.maxHp;
    t.hp = shaped.hp;
    t.maxHp = shaped.maxHp;
  }
}

/** A shaped hero's saving throw: the beast's Strength, Dexterity and Constitution, the hero's mind and proficiencies, the better bonus. */
export function formSave(t: Token, m: MonsterDef, hero: Hero, ability: Ability): number {
  const physical = ability === 'str' || ability === 'dex' || ability === 'con';
  const own = physical ? abilityMod(m, ability) + (hero.d.saves[ability].prof ? hero.d.proficiency : 0) : hero.d.saves[ability].total;
  const named = m.saves.map((s) => /^(\w+)\s*([+-]\d+)/.exec(s)).find((x) => x && x[1].toLowerCase().startsWith(ability));
  const best = named ? Math.max(own, Number(named[2])) : own;
  // the 2024 Circle of the Moon from level 6: the Wisdom modifier on Constitution saves
  return best + (ability === 'con' && t.wild?.moon && t.wild.edition === '2024' && hero.ctx.level >= 6 ? hero.d.mods.wis : 0);
}

/** May a shaped hero still cast this? Beast Spells (level 18), and the Circle of the Moon's own spells (2024). */
export function castsInForm(t: Token, hero: Hero, spell: string): boolean {
  if (hasFeature(hero, 'beast spells')) return true;
  if (!t.wild?.moon || t.wild.edition !== '2024') return false;
  const list = hero.d.features.find((f) => normalizeFeatureName(f.name) === 'circle of the moon spells')?.text ?? '';
  const name = spell.replace(/\s*\(.*\)\s*$/, '').trim();
  return list.toLowerCase().includes(name.toLowerCase());
}
