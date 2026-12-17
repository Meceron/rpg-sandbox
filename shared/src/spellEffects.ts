// The rules of a spell that its description only tells (marks, buffs, darts, target counts ...), as data an editor can read and change.
// Until a spell has a block for the 5e engine the engine reads these from the description's text (spell.ts); `adoptEffects` writes down
// exactly what it reads, so adopting changes nothing in play, and from then on rewording the description cannot change the rule.
import { AREA_SHAPE_NAMES } from './area';
import {
  asCast,
  effects5e,
  isBeamSpell,
  isBlessSpell,
  isSmiteSpell,
  readDarts,
  readDieSteps,
  readMark,
  readRider,
  readRiderSteps,
  readTargets,
  smiteAllowsRanged,
  smitePush,
  smiteWaits,
  spellBeams,
  spellDamage,
  spellDarts,
  spellHealDice,
  spellHeroism,
  spellMark,
  spellRider,
  spellTargetCount,
  type SpellDef,
  type SpellEffects5e,
} from './spell';

/** The 5e block as the description says it now (what the engine reads without a block). */
export function deriveEffects(spell: SpellDef): SpellEffects5e {
  const text = spell.text ?? '';
  const higher = spell.higher ?? '';
  const out: SpellEffects5e = {};
  const mark = readMark(text);
  if (mark) out.mark = mark;
  const rider = readRider(text);
  if (rider) {
    out.rider = rider;
    const steps = readRiderSteps(higher);
    if (steps.length) out.riderSteps = steps;
    const dies = readDieSteps(higher);
    if (rider.weaponDie && dies.length) out.dieSteps = dies;
  }
  if (spell.damage?.length && !spell.attack && !spell.save && !spell.area) {
    const darts = readDarts(text, higher);
    if (darts) out.darts = darts;
  }
  const targets = readTargets(text, higher);
  if (targets) out.targets = targets;
  const heroism = spellHeroism({ text });
  if (heroism) out.heroism = heroism;
  if (isBlessSpell({ text })) out.bless = true;
  if (isSmiteSpell(spell)) {
    const push = smitePush({ text });
    out.smite = { waits: smiteWaits({ text }), ranged: smiteAllowsRanged({ text }), ...(push ? { push } : {}) };
  }
  return out;
}

/**
 * The spell with its rules written down: the 5e block is what the description says now, and a mentő the import made up for a buff is dropped
 * (the engine used to ignore it by reading the text, a block says what the fields say).
 */
export function adoptEffects(spell: SpellDef): SpellDef {
  const out: SpellDef = { ...asCast(spell), effects: { ...spell.effects, '5e': deriveEffects(spell) } };
  if (!out.save) delete out.save;
  return out;
}

/** Back to reading the description: the 5e block is taken off. */
export function releaseEffects(spell: SpellDef): SpellDef {
  const { '5e': _gone, ...rest } = spell.effects ?? {};
  const out: SpellDef = { ...spell };
  if (Object.keys(rest).length) out.effects = rest;
  else delete out.effects;
  return out;
}

const ABILITY_NAMES: Record<string, string> = { str: 'Erő', dex: 'Ügyesség', con: 'Állóképesség', int: 'Intelligencia', wis: 'Bölcsesség', cha: 'Karizma' };

const more = (n: number, what: string): string => (n > 0 ? ` (+${n} ${what} minden magasabb szintért)` : '');

/** What the game will do with the spell, in words: from the same functions that run the cast, so it is the rule itself, not a copy of it. */
export function describeEffects(spell: SpellDef, casterLevel = 5): string[] {
  const s = asCast(spell);
  const lines: string[] = [];
  const lvl = s.level;
  if (s.attack) lines.push(`Varázstámadás (${s.attack === 'melee' ? 'közelharci' : 'távolsági'}).`);
  if (s.save) lines.push(`Mentő: ${ABILITY_NAMES[s.save.ability] ?? s.save.ability}${s.save.half ? ', sikernél a sebzés fele' : ''}.`);
  const dmg = spellDamage(s, lvl, casterLevel);
  const darts = spellDarts(s, lvl);
  if (dmg.length && !darts) {
    const rays = lvl > 0 ? spellBeams(s, casterLevel) : null;
    const more = rays ? (spellBeams(s, casterLevel, lvl + 1) ?? rays) - rays : 0;
    const grown = isBeamSpell(s)
      ? ` sugaranként, mindegyik külön támadás (${spellBeams(s, casterLevel)} sugár ezen a szinten; a karakterszinttel több lesz)`
      : rays
        ? ` sugaranként, mindegyik külön támadás (${rays} sugár${more ? `, minden magasabb szintért +${more}` : ''})`
        : lvl === 0
          ? ' (a karakterszinttel nő)'
          : s.higherDice
            ? ` (+${s.higherDice} minden magasabb szintért)`
            : '';
    lines.push(`Sebzés: ${dmg.map((p) => `${p.dice}${p.flat ? `${p.flat > 0 ? '+' : ''}${p.flat}` : ''} ${p.type}`.trim()).join(' + ')}${grown}.`);
  }
  const heal = s.heal ? spellHealDice(s, lvl) : null;
  if (heal) lines.push(`Gyógyítás: ${heal}${s.heal?.addMod ? ' + képesség-módosító' : ''}${s.higherDice ? ` (+${s.higherDice} szintenként)` : ''}.`);
  if (s.conditions?.length) lines.push(`Állapot: ${s.conditions.join(', ')}${s.conditionRounds ? ` (${s.conditionRounds} körig)` : ''}.`);
  if (s.area) {
    lines.push(
      `Terület: ${AREA_SHAPE_NAMES[s.area.shape]} ${s.area.size} láb, ${s.area.origin === 'self' ? 'a kasztolóból indul' : 'a hatótávon belüli pontra'}.`,
    );
    if (s.persistent) lines.push(`Tartós zóna: ${s.zoneRounds ?? 10} körig a pályán marad, a kör elején sebez.`);
  }
  if (darts) lines.push(`Dartok: ${darts}${more(spellDarts(s, lvl + 1)! - darts, 'dart')}, mindegyik külön sebez.`);
  const targets = spellTargetCount(s, lvl);
  if (targets && !darts) lines.push(`Célpontok: legfeljebb ${targets}${more(spellTargetCount(s, lvl + 1)! - targets, 'célpont')}.`);
  const mark = spellMark(s);
  if (mark)
    lines.push(`Jelölés: a kasztoló ${mark.weaponOnly ? 'fegyveres ' : ''}találatai +${mark.dice} ${mark.type || 'sebzést'} okoznak a megjelölt lénynek.`);
  const rider = spellRider(s);
  if (rider) {
    const bits = [
      rider.attackBonus ? `+${rider.attackBonus} a támadásra` : '',
      rider.flat ? `+${rider.flat} a sebzésre` : '',
      rider.dice ? `+${rider.dice} ${rider.types?.join('/') ?? (rider.type || 'sebzés')}` : '',
      rider.weaponDie ? `a fegyver kockája ${rider.weaponDie}` : '',
    ].filter(Boolean);
    lines.push(
      `Buff (${rider.holder === 'self' ? 'a kasztolón' : 'a célpontokon'}): ${bits.join(', ') || 'erősebb találatok'}${rider.within ? `, ${rider.within} lábon belül` : ''}${rider.untilNextTurn ? ', a kasztoló következő köréig' : ''}.`,
    );
  }
  if (isBlessSpell(s)) lines.push('A célpontok +1d4-et adnak a támadásaikhoz és a mentőikhez.');
  const heroism = spellHeroism(s);
  if (heroism) lines.push('Rémület elleni védelem és ideiglenes életerő minden kör elején.');
  if (isSmiteSpell(s)) {
    lines.push(
      `Sújtás: ${smiteWaits(s) ? 'előre elmondandó, a következő' : 'egy'} ${smiteAllowsRanged(s) ? '' : 'közelharci '}fegyveres találattal együtt megy.`,
    );
  }
  const note = effects5e(s)?.note;
  if (note) lines.push(`Megjegyzés (nem automatizált): ${note}`);
  if (!lines.length) lines.push('Nincs automatikus hatás: a játék csak a leírást mutatja, a DM dönt kézzel.');
  return lines;
}
