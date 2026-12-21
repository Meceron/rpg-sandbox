import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offsetToAxial } from '@rpg/shared';
import { type Actor, UserError, addPlayer, createRoom, handleMessage } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };

/** Two players, a hero each (initiative 18 and 12), an ork (15) and a goblin (5); combat started: Arthas is first. */
function fight() {
  const room = createRoom('TURN0001', 'Kör', 'dnd5e-wow', 'u-dm');
  const arthas = addPlayer(room, 'Arthas', 'u-arthas');
  const jaina = addPlayer(room, 'Jaina', 'u-jaina');
  const add = (name: string, kind: 'pc' | 'npc', ownerId: string | null, initiative: number, col: number) =>
    handleMessage(room, dm, { type: 'addToken', token: { name, kind, ownerId, initiative, hp: 20, maxHp: 20, ac: 12, speed: 30, ...offsetToAxial(col, 3) } });
  add('Arthas', 'pc', arthas.id, 18, 2);
  add('Ork', 'npc', null, 15, 6);
  add('Jaina', 'pc', jaina.id, 12, 3);
  add('Goblin', 'npc', null, 5, 7);
  handleMessage(room, dm, { type: 'startCombat' });
  const by = (n: string) => room.battle.tokens.find((t) => t.name === n)!;
  const a: Actor = { role: 'player', playerId: arthas.id };
  const j: Actor = { role: 'player', playerId: jaina.id };
  return { room, a, j, by };
}

test('a player ends their own turn: the turn goes on to the next in the order, and the table is told', () => {
  const { room, a, by } = fight();
  assert.equal(room.battle.combat.turnTokenId, by('Arthas').id, 'Arthas is first');
  handleMessage(room, a, { type: 'nextTurn' });
  assert.equal(room.battle.combat.turnTokenId, by('Ork').id);
  assert.ok(
    room.log.slice(-3).some((l) => /Arthas befejezte a körét/.test(l.text)),
    'the log says who ended the turn',
  );
  assert.match(room.log.at(-1)!.text, /Ork jön/, 'and who is next');
});

test("a player cannot end a turn that is not theirs: another hero's, an enemy's, or when there is no combat", () => {
  const { room, a, j, by } = fight();
  assert.throws(
    () => handleMessage(room, j, { type: 'nextTurn' }),
    (e: unknown) => e instanceof UserError && /saját körödet/.test(e.message),
    "it is Arthas's turn, not Jaina's",
  );
  assert.equal(room.battle.combat.turnTokenId, by('Arthas').id, 'nothing moved');
  handleMessage(room, a, { type: 'nextTurn' }); // now the ork's
  assert.throws(() => handleMessage(room, a, { type: 'nextTurn' }), /saját körödet/, "an enemy's turn is not theirs to end");
  assert.throws(() => handleMessage(room, j, { type: 'nextTurn' }), /saját körödet/);
  assert.equal(room.battle.combat.turnTokenId, by('Ork').id);
  handleMessage(room, dm, { type: 'endCombat' });
  assert.throws(() => handleMessage(room, a, { type: 'nextTurn' }), /Nincs aktív harc/);
});

test('the DM can still pass the turn on at any time, and a round of ends goes through the whole order', () => {
  const { room, a, j, by } = fight();
  handleMessage(room, dm, { type: 'nextTurn' }); // Ork
  handleMessage(room, dm, { type: 'nextTurn' }); // Jaina
  assert.equal(room.battle.combat.turnTokenId, by('Jaina').id);
  handleMessage(room, j, { type: 'nextTurn' }); // Goblin
  assert.equal(room.battle.combat.turnTokenId, by('Goblin').id);
  assert.equal(room.battle.combat.round, 1);
  handleMessage(room, dm, { type: 'nextTurn' }); // back to Arthas: round 2
  assert.equal(room.battle.combat.turnTokenId, by('Arthas').id);
  assert.equal(room.battle.combat.round, 2);
  handleMessage(room, a, { type: 'nextTurn' });
  assert.equal(room.battle.combat.turnTokenId, by('Ork').id);
});

test('a second click right after ending the turn does nothing to the next one (it is no longer theirs)', () => {
  const { room, a, by } = fight();
  handleMessage(room, a, { type: 'nextTurn' });
  assert.throws(() => handleMessage(room, a, { type: 'nextTurn' }), UserError);
  assert.equal(room.battle.combat.turnTokenId, by('Ork').id, 'the double click did not skip the ork');
});

test('the players see the turn order in their view (the tokens with their initiative), the current turn marked', () => {
  const { room, a, by } = fight();
  const view = buildView(room, a, new Set());
  assert.equal(view.battle.combat.active, true);
  assert.equal(view.battle.combat.turnTokenId, by('Arthas').id);
  const order = view.battle.tokens
    .filter((t) => t.initiative !== null)
    .sort((x, y) => (y.initiative ?? 0) - (x.initiative ?? 0))
    .map((t) => t.name);
  assert.deepEqual(order, ['Arthas', 'Ork', 'Jaina', 'Goblin']);
});
