// Shapechangers (a werewolf, a vampire, an imp, a doppelganger): the DM changes the form (2014 an action, a 2024 Shape-Shift a bonus action,
// in the monster's own turn in a fight); the attacks marked "(Wolf or Hybrid Form Only)" go only in those forms. Dead, it is its true form.
import { monsterShapes, type MonsterShapes, type Token } from '@rpg/shared';
import { UserError, addLog, findToken, publicName, type Actor, type Room } from '../room-core';
import { monsterOf } from './dnd5e';

const record = (payload: unknown): Record<string, unknown> =>
  payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};

/** What the token's statblock says about changing shape (null: it does not). */
export function shapesOf(room: Room, t: Token): MonsterShapes | null {
  const m = t.monsterId && !t.wild ? monsterOf(room, t) : undefined;
  return m ? monsterShapes(m) : null;
}

/** The DM changes a shapechanger's form (`form`: one of its forms; its true form ends the change). */
export function doShape(room: Room, actor: Actor, payload: unknown): void {
  if (actor.role !== 'dm') throw new UserError('Ezt a DM teszi.');
  const p = record(payload);
  const t = findToken(room, String(p.id ?? ''));
  const shapes = shapesOf(room, t);
  if (!shapes) throw new UserError(`${t.name} nem alakváltó.`);
  if (t.dead || t.hp <= 0) throw new UserError(`${t.name} nem változtathat alakot.`);
  const form = String(p.form ?? '').toLowerCase();
  if (!shapes.forms.includes(form)) throw new UserError(`Nincs ilyen alakja: ${form}.`);
  const now = t.form ?? shapes.trueForm;
  if (form === now) return;
  // in a fight: its own turn, and the action (2024 Shape-Shift: the bonus action) it costs
  const combat = room.battle.combat;
  const cost = shapes.cost === 'bonus' ? 'bonus akció' : 'akció';
  if (combat.active) {
    if (combat.turnTokenId !== t.id) throw new UserError(`${t.name} a saját körében változtat alakot.`);
    if (shapes.cost === 'bonus' ? t.bonusUsed : t.actionUsed) throw new UserError(`${t.name} már elhasználta: ${cost}.`);
    if (shapes.cost === 'bonus') t.bonusUsed = true;
    else t.actionUsed = true;
  }
  if (form === shapes.trueForm) delete t.form;
  else t.form = form;
  addLog(room, `🐺 ${publicName(t)} alakot vált (${shapes.name}${combat.active ? `, ${cost}` : ''}): ${now} → ${form}.`, t.hidden);
}

/** A dead shapechanger reverts to its true form. */
export function shapeSettle(room: Room): void {
  for (const t of room.battle.tokens) {
    if (!t.form || !t.dead) continue;
    delete t.form;
    addLog(room, `🐺 ${publicName(t)} halálában visszaváltozik eredeti alakjába.`, t.hidden);
  }
}
