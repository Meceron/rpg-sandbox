// What the features of capstoneRules.ts do: the transformations of the paladins, what comes back with the initiative or a rest, and the
// channel divinities that frighten or turn. (What changes a roll is where the roll is: reactions5e, decisions5e, dnd5e doAttack, spells5e.)
import { CAPSTONE, casterKind, distance, martialDie, usageKey, type SpellHold, type Token } from '@rpg/shared';
import { addLog, feetPerHex, publicName, UserError, type Room } from '../room-core';
import { saveEdge } from './damage5e';
import { saveThen } from './decisions5e';
import { addHold, CANNOT_ACT } from './dnd5e';
import { addCondition } from './dying5e';
import { featureUsedOf, heroOf, spendUses, usesLeft, type Hero } from './features5e';
import { healToken } from './rest5e';
import { deal, inState, poolRule, roll, spellSaveDis, state, type FeatureUse } from './subclass5e';
import { freeSpell } from './surge5e';
import { blessDie, creatureTypeOf, dropRiders, immuneTo, saveBonusOf, saveD20 } from './zones5e';

const MINUTE = 10;
/** The aura of a level 18+ paladin: every transformation is a level 20 one. */
const AURA_FT = 30;
const has = (hero: Hero | null, key: string): boolean => !!hero?.rules.some((r) => r.key === key);
const channelDc = (hero: Hero): number => hero.d.spellSaveDc ?? 8 + hero.d.proficiency + hero.d.mods.cha;
const awake = (t: Token): boolean => !t.dead && t.hp > 0 && !t.conditions.some((c) => CANNOT_ACT.includes(c));

/** Use a feature of capstoneRules.ts; false: it is not one of them. */
export function capstoneFeature(u: FeatureUse): boolean {
  const { room, t, hero, rule, settle, strict } = u;
  const name = publicName(t);
  const level = hero.ctx.level;
  const feet = (o: Token) => distance(t, o) * feetPerHex(room);
  const say = (text: string) => addLog(room, text, t.hidden);
  /** The points of a pool, and the state they buy. */
  const buys = (cost: number, what: string): void => {
    if ((usesLeft(t, rule, hero.ctx) ?? 0) < cost) throw new UserError(`Ehhez ${cost} ${what} kell.`);
    settle(cost);
  };
  switch (rule.key) {
    case 'empty-body':
      buys(4, 'ki-pont');
      addCondition(room, t, 'invisible');
      (t.conditionTurns ??= {}).invisible = MINUTE;
      state(t, CAPSTONE.empty, MINUTE, 'láthatatlan, és az erő kivételével minden sebzésnek ellenáll');
      say(`🌫 ${name}: Empty Body – 1 percre láthatatlan, és minden sebzés fele (az erőé nem).`);
      return true;
    case 'superior-defense':
      buys(3, 'fókuszpont');
      state(t, CAPSTONE.defense, MINUTE, 'az erő kivételével minden sebzésnek ellenáll');
      say(`🛡 ${name}: Superior Defense – 1 percig minden sebzés fele (az erőé nem).`);
      return true;
    case 'uncanny-metabolism': {
      if (!room.battle.combat.active || room.battle.combat.round > 1) throw new UserError('Ez a harc első körében használható.');
      const focus = poolRule(hero, 'ki');
      const [die] = roll(1, martialDie(level, true));
      settle(1);
      if (focus) giveBack(t, usageKey(focus), Infinity);
      const healed = healToken(room, t, level + die);
      say(`🧘 ${name}: Uncanny Metabolism – minden fókuszpontja visszajött, +${healed} HP (d${martialDie(level, true)} [${die}] + ${level}).`);
      return true;
    }
    case 'nature-magician': {
      const n = Math.round(Number(u.p.mode));
      const shapes = hero.rules.find((r) => r.key === 'wild-shape');
      if (!shapes || !(n >= 1 && n <= 4)) throw new UserError('Válaszd ki, hány alakváltást használsz el.');
      if ((usesLeft(t, shapes, hero.ctx) ?? 0) < n) throw new UserError(`Nincs ${n} alakváltásod.`);
      if (!(t.slotsUsed?.[2 * n - 1] ?? 0)) throw new UserError(`Nincs elhasznált ${2 * n}. szintű varázshelyed, amit visszatölthetnél.`);
      settle(1);
      spendUses(t, shapes, n);
      slotsBack(t, 2 * n, 1);
      say(`🌿 ${name}: Nature Magician – ${n} alakváltásból egy ${2 * n}. szintű varázshely.`);
      return true;
    }
    case 'magical-cunning':
    case 'eldritch-master-2014': {
      const at = pactLevel(hero);
      const used = at ? (t.slotsUsed?.[at - 1] ?? 0) : 0;
      if (!used) throw new UserError('Nincs elhasznált paktum-varázshelyed.');
      const all = rule.key === 'eldritch-master-2014' || has(hero, 'eldritch-master');
      const n = Math.min(used, all ? used : Math.ceil(hero.d.spellSlots[at - 1] / 2));
      settle(1);
      slotsBack(t, at, n);
      say(`🔮 ${name}: ${all ? 'Eldritch Master' : 'Magical Cunning'} – ${n} paktum-varázshely visszajött.`);
      return true;
    }
    case 'holy-nimbus':
    case 'holy-nimbus-2014': {
      const old = rule.key === 'holy-nimbus-2014';
      settle(1);
      state(t, CAPSTONE.nimbus, old ? MINUTE : 10 * MINUTE, `a ${AURA_FT} lábon belül kört kezdő ellenségek sugárzó sebzést kapnak`);
      say(`☀️ ${name}: Holy Nimbus – napfény árad belőle.`);
      return true;
    }
    case 'elder-champion':
    case 'elder-champion-2014':
      settle(1);
      state(t, CAPSTONE.champion, MINUTE, 'köre elején 10 HP; az 1 akciós varázslatai bónusz cselekvésként is mennek');
      say(`🌳 ${name}: Elder Champion – a természet ősi bajnokává válik (1 perc).`);
      return true;
    case 'avenging-angel':
    case 'avenging-angel-2014':
      settle(1);
      state(t, CAPSTONE.angel, rule.key === 'avenging-angel' ? 10 * MINUTE : 60 * MINUTE, `60 láb repülés; ${AURA_FT} lábon belül félelmet kelt`);
      t.riders!.at(-1)!.speed = Math.max(0, 60 - t.speed);
      say(`👼 ${name}: Avenging Angel – szárnyakat növeszt (60 láb repülés), és félelmet kelt.`);
      return true;
    case 'living-legend':
      settle(1);
      state(t, CAPSTONE.legend, 10 * MINUTE, 'előny a Karizma-próbákra; mentő újradobása reakcióval; körönként egy mellé ment ütés talál');
      say(`🏅 ${name}: Living Legend – élő legendává válik (10 perc).`);
      return true;
    case 'innate-sorcery':
      settle(1);
      state(t, CAPSTONE.innate, MINUTE, '+1 a varázslatai mentő-DC-jére, előny a varázstámadásaira');
      say(`✨ ${name}: Innate Sorcery – 1 percig +1 a varázslatai DC-jére, és előnnyel támad velük.`);
      return true;
    case 'war-gods-blessing': {
      const o = u.target();
      if (feet(o) > 60) throw new UserError('A célpont túl messze van (60 láb).');
      const spell = u.p.mode === 'spiritual-weapon' ? 'Spiritual Weapon' : 'Shield of Faith';
      settle(1);
      say(`⚔ ${name}: War God's Blessing (Channel Divinity) – ${spell}, hely és koncentráció nélkül, 1 percre.`);
      if (!freeSpell(room, t, spell, spell === 'Spiritual Weapon' ? 2 : 1, { targetIds: [o.id] })) {
        say(`   ↳ ${spell}: nincs a katalógusban, a DM vezeti.`);
        return true;
      }
      for (const x of room.battle.tokens) for (const r of x.riders ?? []) if (r.spell === spell && r.by === t.id) r.rounds = MINUTE;
      return true;
    }
    case 'blessing-of-the-trickster':
    case 'blessing-of-the-trickster-2014': {
      const old = rule.key === 'blessing-of-the-trickster-2014';
      const o = u.target();
      if (old && o.id === t.id) throw new UserError('Egy másik lényt áldj meg.');
      if (feet(o) > (old ? 5 : 30)) throw new UserError(`A célpont túl messze van (${old ? 5 : 30} láb).`);
      settle(0);
      for (const x of room.battle.tokens) dropRiders(x, (r) => r.spell === CAPSTONE.trickster && r.by === t.id);
      (o.riders ??= []).push({ spell: CAPSTONE.trickster, by: t.id, dice: '', type: '', note: 'előny a Lopakodás-próbákra' });
      addLog(room, `🎭 ${name} megáldja: ${publicName(o)} előnnyel dob a Lopakodásra (Blessing of the Trickster).`, t.hidden || o.hidden);
      return true;
    }
    case 'turn-the-unholy':
      turn(room, t, hero, strict, { name: 'Turn the Unholy', kinds: /\b(?:fiend|undead)\b/i, who: 'ördög vagy élőholt' }, () => settle(1));
      return true;
    case 'turn-the-faithless':
      turn(room, t, hero, strict, { name: 'Turn the Faithless', kinds: /\b(?:fey|fiend)\b/i, who: 'tündér vagy ördög' }, () => settle(1));
      return true;
    case 'abjure-enemy': {
      const o = u.target();
      if (o.id === t.id) throw new UserError('Egy másik lényt válassz.');
      if (feet(o) > 60) throw new UserError('A célpont túl messze van (60 láb).');
      settle(1);
      say(`✝ ${name}: Abjure Enemy (Channel Divinity) – ${publicName(o)}.`);
      if (immuneTo(room, o, 'frightened')) return (say(`   ↳ ${publicName(o)} nem rémíthető meg.`), true);
      const slowed = (times: number, note: string) => {
        dropRiders(o, (r) => r.spell === CAPSTONE.abjured && r.by === t.id);
        (o.riders ??= []).push({ spell: CAPSTONE.abjured, by: t.id, dice: '', type: '', note, rounds: MINUTE, speed: -Math.ceil(o.speed * times) });
      };
      const weak = /\b(?:fiend|undead)\b/i.test(creatureTypeOf(room, o) ?? '');
      dread(room, t, o, { name: 'Abjure Enemy', dc: channelDc(hero), conditions: ['frightened'], dis: weak ? 'ördög / élőholt' : '' }, (ok) =>
        ok ? slowed(0.5, 'a sebessége a fele, amíg nem sebződik') : slowed(1, 'a sebessége 0, amíg nem sebződik'),
      );
      return true;
    }
    default:
      return false;
  }
}

/** The pact slots' level (they are all of one level), 0 for no warlock. */
function pactLevel(hero: Hero): number {
  const cls = hero.d.cls;
  return casterKind(cls?.id ?? '', cls?.spellcasting, cls?.caster) === 'pact' ? hero.d.spellSlots.findIndex((n) => n > 0) + 1 : 0;
}
function slotsBack(t: Token, level: number, n: number): void {
  if (!t.slotsUsed) return;
  t.slotsUsed[level - 1] = Math.max(0, t.slotsUsed[level - 1] - n);
  if (t.slotsUsed.every((x) => x <= 0)) delete t.slotsUsed;
}
/** So many spent uses of a feature come back; says how many did. */
function giveBack(t: Token, key: string, n: number): number {
  const used = t.featureUsed?.[key] ?? 0;
  const back = Math.min(used, n);
  if (back <= 0) return 0;
  t.featureUsed = { ...t.featureUsed, [key]: used - back };
  if (used === back) delete t.featureUsed[key];
  if (!Object.keys(t.featureUsed).length) delete t.featureUsed;
  return back;
}

// ---------- what comes back by itself ----------
/** A fight begins: the features that say "when you roll Initiative". */
export function initiativeRegains(room: Room): void {
  for (const t of room.battle.tokens) {
    const hero = t.kind === 'pc' && !t.dead ? heroOf(room, t) : null;
    if (!hero) continue;
    /** The pool filled up to so many uses. */
    const upTo = (key: string, feature: string, least: number, what: string) => {
      const rule = hero.rules.find((r) => usageKey(r) === key && r.uses);
      if (!rule) return;
      const n = giveBack(t, key, least - (usesLeft(t, rule, hero.ctx) ?? 0));
      if (n) addLog(room, `✨ ${publicName(t)}: ${feature} – ${n} ${what} visszajött.`, t.hidden);
    };
    const none = (key: string) => {
      const rule = hero.rules.find((r) => usageKey(r) === key && r.uses);
      return !!rule && (usesLeft(t, rule, hero.ctx) ?? 0) <= 0;
    };
    if (has(hero, 'superior-inspiration')) upTo('bardic-inspiration', 'Superior Inspiration', 2, 'Bárdi inspiráció');
    if (has(hero, 'superior-inspiration-2014') && none('bardic-inspiration')) upTo('bardic-inspiration', 'Superior Inspiration', 1, 'Bárdi inspiráció');
    if (has(hero, 'perfect-self') && none('ki')) upTo('ki', 'Perfect Self', 4, 'ki-pont');
    if (has(hero, 'perfect-focus')) upTo('ki', 'Perfect Focus', 4, 'fókuszpont');
    if (has(hero, 'archdruid') && none('wild-shape')) upTo('wild-shape', 'Archdruid', 1, 'alakváltás');
    const rage = hero.rules.find((r) => r.key === 'persistent-rage');
    if (rage && featureUsedOf(t, 'rage') && (usesLeft(t, rage, hero.ctx) ?? 0) > 0) {
      spendUses(t, rage, 1);
      upTo('rage', 'Persistent Rage', Infinity, 'düh');
    }
  }
}
/** A short rest: the sorcerer's points (after the other features came back); what came back, for the log. */
export function sorcerousRestoration(t: Token, hero: Hero): string {
  if (has(hero, 'sorcerous-restoration-2014')) return backPoints(giveBack(t, 'sorcery', 4));
  const rule = hero.rules.find((r) => r.key === 'sorcerous-restoration');
  const half = Math.floor(hero.ctx.level / 2);
  if (!rule || (usesLeft(t, rule, hero.ctx) ?? 0) <= 0 || featureUsedOf(t, 'sorcery') < half) return '';
  spendUses(t, rule, 1);
  return backPoints(giveBack(t, 'sorcery', half));
}
const backPoints = (n: number): string => (n ? `Sorcerous Restoration (${n} varázslópont)` : '');

// ---------- the transformations ----------
/** A creature starts its turn: the Elder Champion heals, the light of a Holy Nimbus burns, an Avenging Angel frightens. */
export function capstonesAtTurnStart(room: Room, t: Token): void {
  if (t.dead) return;
  if (inState(t, CAPSTONE.champion) && t.hp > 0) addLog(room, `💚 ${publicName(t)}: Elder Champion, +${healToken(room, t, 10)} HP.`, t.hidden);
  for (const by of [...room.battle.tokens]) {
    if (t.dead || !inState(by, CAPSTONE.nimbus) || !shines(room, by, t)) continue;
    const hero = heroOf(room, by);
    if (!hero) continue;
    const old = has(hero, 'holy-nimbus-2014');
    if (!old && !awake(by)) continue;
    deal(room, by, t, 'Holy Nimbus', [{ dice: '', flat: old ? 10 : Math.max(1, hero.d.mods.cha + hero.d.proficiency), type: 'radiant' }]);
  }
  angelMenace(room, t, true);
}
/** An enemy within the paladin's 30 feet. */
const shines = (room: Room, by: Token, o: Token): boolean =>
  by.id !== o.id && by.kind !== o.kind && !by.dead && !o.dead && distance(by, o) * feetPerHex(room) <= AURA_FT;
/** The Avenging Angel's aura: 2024 each turn that starts in it; 2014 the first time in the fight, on walking in too. */
export function angelMenace(room: Room, o: Token, turnStarts: boolean): void {
  if (!room.battle.combat.active || o.dead || o.hp <= 0) return;
  for (const by of room.battle.tokens) {
    if (!inState(by, CAPSTONE.angel) || !shines(room, by, o)) continue;
    const hero = heroOf(room, by);
    if (!hero) continue;
    const old = has(hero, 'avenging-angel-2014');
    if (old ? o.menaced?.includes(by.id) : !turnStarts || !awake(by)) continue;
    if (old) o.menaced = [...(o.menaced ?? []), by.id];
    if (immuneTo(room, o, 'frightened')) continue;
    dread(room, by, o, { name: CAPSTONE.angel, dc: channelDc(hero), conditions: ['frightened'] });
  }
}
/** The creature frightened by an Avenging Angel is attacked with advantage. */
export const menacedByAngel = (t: Token): boolean =>
  !!t.spellHolds?.some((h) => h.spell === CAPSTONE.angel && h.conditions.includes('frightened')) && t.conditions.includes('frightened');

// ---------- fear until it is hurt ----------
/** A Wisdom save against a divine fright: a failure holds the creature for a minute, or until it takes damage. */
export function dread(
  room: Room,
  by: Token,
  o: Token,
  e: { name: string; dc: number; conditions: string[]; dis?: string; turning?: boolean },
  then?: (ok: boolean) => void,
): void {
  const secret = by.hidden || o.hidden;
  const blessed = blessDie(o);
  const dis = e.dis || spellSaveDis(room, by, o, [], false, false);
  if (dis) addLog(room, `   ↳ ${publicName(o)}: ${dis} – hátrány a mentőre.`, secret);
  const { d20, note } = saveD20(o, 'wis', !!dis, saveEdge(room, o, 'wis', { magic: true, conditions: e.conditions, turning: e.turning }));
  saveThen(room, o, 'wis', e.dc, d20 + saveBonusOf(room, o, 'wis') + blessed.add, (total) => {
    const ok = total >= e.dc;
    const held = ok ? [] : e.conditions.filter((c) => !immuneTo(room, o, c));
    for (const c of held) {
      addCondition(room, o, c);
      (o.conditionTurns ??= {})[c] = MINUTE;
    }
    if (held.length) addHold(o, { by: by.id, spell: e.name, conditions: held, fragile: true } satisfies SpellHold);
    const what = ok ? 'ellenáll' : e.turning ? 'elűzve (Megrémült, Cselekvésképtelen, 10 kör vagy sebzésig)' : 'megrémült (1 perc vagy sebzésig)';
    addLog(room, `   ↳ ${publicName(o)}: ${e.name}, WIS-mentő ${d20}${note} → ${total}${blessed.note} (DC ${e.dc}) – ${what}.`, secret);
    then?.(ok);
  });
}
/** Turn Undead and its kin: every enemy of these kinds within 30 feet saves, or flees. */
export function turn(room: Room, t: Token, hero: Hero, strict: boolean, e: { name: string; kinds: RegExp; who: string }, settle: () => void): void {
  const who = room.battle.tokens.filter(
    (o) =>
      !o.dead &&
      o.hp > 0 &&
      o.kind !== t.kind &&
      !(strict && o.hidden) &&
      distance(t, o) * feetPerHex(room) <= 30 &&
      e.kinds.test(creatureTypeOf(room, o) ?? ''),
  );
  if (!who.length) throw new UserError(`Nincs ellenséges ${e.who} 30 lábon belül.`);
  settle();
  const dc = channelDc(hero);
  addLog(room, `☀️ ${publicName(t)}: ${e.name} (Channel Divinity, Bölcsesség-mentő, DC ${dc}):`, t.hidden);
  for (const o of who) dread(room, t, o, { name: e.name, dc, conditions: ['frightened', 'incapacitated'], turning: true });
}
