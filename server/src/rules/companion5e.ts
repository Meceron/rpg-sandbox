// The Beast Master's Primal Companion: the beast is called out of a fight with the ranger's numbers (scaleCompanion), and in the ranger's
// turn it strikes when it is told to: for the bonus action, or in place of one attack of the ranger's Attack action.
import { companionKind, scaleCompanion, type AttackOption, type DamagePart, type Token } from '@rpg/shared';
import { addLog, catalogOf, publicName, UserError, type Room } from '../room-core';
import { CANNOT_ACT } from './dnd5e';
import { attacksPerAction } from './economy5e';
import { heroOf, type Hero } from './features5e';
import { turnOf } from './subclass5e';
import { dismissSummons, placeSummon } from './summons5e';

const SPELL = 'Primal Companion';
export const isCompanion = (t: Token): boolean => t.summon?.spell === SPELL;
export const companionOf = (room: Room, ranger: Token): Token | undefined =>
  room.battle.tokens.find((o) => isCompanion(o) && o.summon!.by === ranger.id && !o.dead);
const rangerOf = (room: Room, beast: Token): Token | undefined => (isCompanion(beast) ? room.battle.tokens.find((o) => o.id === beast.summon!.by) : undefined);

/** Call the beast (land, sea or sky): it stands next to the ranger, the one before it is gone. */
export function callCompanion(room: Room, t: Token, hero: Hero, kind: string): void {
  if (!['land', 'sea', 'sky'].includes(kind)) throw new UserError('Válassz bestiát: szárazföldi, vízi vagy égi.');
  const m = catalogOf(room.rulesetId, room.worldId).monsters.find((x) => companionKind(x) === kind);
  if (!m) throw new UserError(`A bestiáriumban nincs „Beast of the ${kind[0].toUpperCase()}${kind.slice(1)}”: előbb importáld a katalógusba.`);
  if (room.battle.tokens.length >= 200) throw new UserError('Túl sok token.');
  const wis = hero.d.mods.wis;
  const attackBonus = hero.d.proficiency + wis;
  const beast = scaleCompanion(m, hero.ctx.level, attackBonus, wis)!;
  dismissSummons(room, t.id, (s) => s.spell === SPELL);
  if (!placeSummon(room, t, beast, beast.name, { by: t.id, spell: SPELL, level: hero.ctx.level, attackBonus, wis }))
    throw new UserError('Nincs szabad hely melletted.');
  addLog(room, `🐾 ${publicName(t)} megidézi a bestiáját: ${beast.name} (${beast.hp} HP, VÉ ${beast.ac}).`, t.hidden);
}

/** How the strike of a beast is paid in its ranger's turn; null: not such an attack (another creature, a reaction, no fight). */
export function companionStrike(
  room: Room,
  beast: Token,
  how: { command?: boolean; forgo?: boolean; reaction?: boolean },
  dm: boolean,
): { pay: () => void } | null {
  const { combat } = room.battle;
  const ranger = rangerOf(room, beast);
  if (!ranger || !combat.active || how.reaction) return null;
  if (combat.turnTokenId !== ranger.id) {
    if (dm) return null;
    throw new UserError(`Nem a te köröd: a bestia ${ranger.name} körében támad (vagy reakcióval).`);
  }
  const now = turnOf(room);
  const cmd = ranger.command?.turn === now ? ranger.command : undefined;
  if (cmd && cmd.strikes > 0) return { pay: () => void (cmd.strikes -= 1) };
  const has = (key: string) => !!heroOf(room, ranger)?.rules.some((r) => r.key === key);
  const strikes = has('bestial-fury') ? 1 : 0;
  const stuck = ranger.conditions.some((c) => CANNOT_ACT.includes(c));
  if (stuck) return { pay: () => undefined }; // with the ranger incapacitated the beast acts on its own
  if (how.command) {
    if (ranger.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
    return {
      pay: () => {
        ranger.bonusUsed = true;
        ranger.command = { turn: now, strikes, ...(has('exceptional-training') ? { order: true } : {}) };
        addLog(room, `🐾 ${publicName(ranger)} bónusz cselekvésért támadást parancsol a bestiájának.`, ranger.hidden);
      },
    };
  }
  if (how.forgo) {
    if (ranger.actionUsed && !ranger.attacksLeft) throw new UserError(`${ranger.name} akciója már elfogyott.`);
    return {
      pay: () => {
        forgoAttack(room, ranger);
        ranger.command = { ...cmd, turn: now, strikes };
        addLog(room, `🐾 ${publicName(ranger)} egy támadása helyett a bestiája támad.`, ranger.hidden);
      },
    };
  }
  if (dm) return null;
  throw new UserError('A bestia parancsra támad: bónusz cselekvésért, vagy egy támadásod helyett.');
}
/** One attack of the Attack action goes (the first one starts the action). */
export function forgoAttack(room: Room, t: Token): void {
  if (t.attacksLeft) {
    t.attacksLeft -= 1;
    if (t.attacksLeft <= 0) delete t.attacksLeft;
    return;
  }
  t.actionUsed = true;
  const more = attacksPerAction(room, t) - 1;
  if (more > 0) t.attacksLeft = more;
}

/** Exceptional Training: the strike as force damage too (2024), magical (2014). */
export function trainedStrikes(room: Room, beast: Token, options: AttackOption[]): AttackOption[] {
  const ranger = rangerOf(room, beast);
  const training = ranger && heroOf(room, ranger)?.d.features.find((f) => /^exceptional training$/i.test(f.name.trim()));
  if (!training) return options;
  if (!/\bforce damage\b/i.test(training.text ?? '')) return options.map((o) => ({ ...o, magical: true }));
  return options.flatMap((o) => [
    o,
    { ...o, id: `${o.id}f`, name: `${o.name} (force)`, damage: o.damage.map((p, i) => (i === 0 ? { ...p, type: 'force' } : p)) },
  ]);
}

/** Bestial Fury (2024): the first hit of a turn on the creature under the ranger's Hunter's Mark carries the mark's dice as force damage. */
export function beastMark(room: Room, beast: Token, tgt: Token): { part: DamagePart; line: string; spend: () => void }[] {
  const ranger = rangerOf(room, beast);
  if (!ranger?.mark || ranger.mark.targetId !== tgt.id || !/hunter's mark/i.test(ranger.mark.spell)) return [];
  const fury = heroOf(room, ranger)?.d.features.find((f) => /^bestial fury$/i.test(f.name.trim()));
  const now = turnOf(room);
  if (!/hunter's mark/i.test(fury?.text ?? '') || (now && beast.beastMarkOn === now)) return [];
  const dice = ranger.mark.dice;
  return [
    {
      part: { dice, flat: 0, type: 'force' },
      line: `🐾 Bestial Fury: +${dice} erő-sebzés a megjelölt célpontnak.`,
      spend: () => {
        if (now) beast.beastMarkOn = now;
      },
    },
  ];
}
