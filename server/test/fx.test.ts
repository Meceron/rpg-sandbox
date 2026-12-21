// The effects of one message: what the clients animate (server/src/fx.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fogRows, hexKey, offsetToAxial } from '@rpg/shared';
import { addPlayer, createRoom, handleMessage, type Actor, type Room } from '../src/rooms';
import { buildView } from '../src/roomView';
import { fxForView, type MapFx } from '../src/fx';

const dm: Actor = { role: 'dm', playerId: null };
const at = (col: number, row = 5) => offsetToAxial(col, row);

function setup(code: string) {
  const room: Room = createRoom(code, 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', `u-${code}`);
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const add = (name: string, kind: 'pc' | 'npc', col: number, row = 5) => {
    handleMessage(room, dm, { type: 'addToken', token: { name, kind, hp: 20, maxHp: 20, ac: 10, speed: 30, ...at(col, row) } });
    const t = room.battle.tokens.find((x) => x.name === name)!;
    if (kind === 'pc') t.ownerId = p.id;
    return t;
  };
  const forPlayer = (fx: MapFx[]) => fxForView(fx, buildView(room, player, new Set()), player);
  const wall = (col: number, row: number) => (room.battle.terrain[hexKey(at(col, row).q, at(col, row).r)] = 'wall');
  return { room, player, add, forPlayer, wall };
}

test('fx: a walk carries every cell on the way, both for a player and for the DM', () => {
  const { room, player, add } = setup('FX0001');
  const hero = add('Hős', 'pc', 2);
  for (const [actor, col] of [
    [player, 5],
    [dm, 8],
  ] as const) {
    const start = { q: hero.q, r: hero.r };
    const fx = handleMessage(room, actor, { type: 'moveToken', id: hero.id, ...at(col) });
    assert.equal(fx.length, 1);
    const move = fx[0].fx;
    assert.ok(move.type === 'move' && move.kind === 'walk');
    assert.equal(move.path.length, 4, 'the start and three steps');
    assert.deepEqual(move.path[0], start);
    assert.deepEqual(move.path[3], at(col));
  }
});

test('fx: the DM putting a token where there is no way on foot is a jump', () => {
  const { room, add, wall } = setup('FX0002');
  const ogre = add('Ogre', 'npc', 2);
  for (let row = 0; row < 20; row++) wall(4, row);
  const [e] = handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...at(8) });
  assert.ok(e.fx.type === 'move' && e.fx.kind === 'teleport');
  assert.deepEqual(e.fx.path, [at(2), at(8)]);
});

test('fx: damage and healing by hand; the players get the damage but not the healing of a creature', () => {
  const { room, add, forPlayer } = setup('FX0003');
  const ogre = add('Ogre', 'npc', 4);
  const hero = add('Hős', 'pc', 2);
  const hit = handleMessage(room, dm, { type: 'updateToken', id: ogre.id, patch: { hp: 12 } });
  assert.deepEqual(forPlayer(hit), [{ type: 'damage', id: ogre.id, amount: 8 }]);
  const healed = handleMessage(room, dm, { type: 'updateToken', id: ogre.id, patch: { hp: 15 } });
  assert.deepEqual(
    healed.map((e) => e.fx),
    [{ type: 'heal', id: ogre.id, amount: 3 }],
  );
  assert.deepEqual(forPlayer(healed), []);
  handleMessage(room, dm, { type: 'updateToken', id: hero.id, patch: { hp: 5 } });
  const up = handleMessage(room, dm, { type: 'updateToken', id: hero.id, patch: { hp: 9 } });
  assert.deepEqual(forPlayer(up), [{ type: 'heal', id: hero.id, amount: 4 }]);
});

test('fx: an attack reports the whole hit, also what temporary hit points soak', () => {
  const { room, add } = setup('FX0004');
  const hero = add('Hős', 'pc', 2);
  const ogre = add('Ogre', 'npc', 3);
  ogre.tempHp = 10;
  const fx = handleMessage(room, dm, {
    type: 'attack',
    attackerId: hero.id,
    targetId: ogre.id,
    custom: { bonus: 5, damage: '1d6', rangeFt: 5 },
    d20: [15],
    dmg: [[4]],
  });
  assert.deepEqual(
    fx.map((e) => e.fx),
    [
      { type: 'strike', id: hero.id, targetId: ogre.id, style: 'melee', result: 'hit' },
      { type: 'damage', id: ogre.id, amount: 4 },
    ],
  );
});

test('fx: a player hears nothing of a hidden creature', () => {
  const { room, add, forPlayer } = setup('FX0005');
  add('Hős', 'pc', 2);
  const lurker = add('Lurker', 'npc', 4);
  lurker.hidden = true;
  const fx = handleMessage(room, dm, { type: 'moveToken', id: lurker.id, ...at(6) });
  assert.equal(fx.length, 1);
  assert.deepEqual(forPlayer(fx), []);
});

test('fx: in the fog a player only gets the part of a walk the party can see', () => {
  const { room, add, forPlayer } = setup('FX0006');
  add('Hős', 'pc', 2);
  const ogre = add('Ogre', 'npc', 20);
  room.battle.fog = { enabled: true, visionFt: 30, explored: fogRows(30, 20, new Set(), new Set()) };
  // out of sight both ways: nothing at all
  assert.deepEqual(forPlayer(handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...at(18) })), []);
  // walking into sight: only the cells within the 6 hexes of the hero
  const [seen] = forPlayer(handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...at(5) }));
  assert.ok(seen.type === 'move');
  assert.deepEqual(seen.path[seen.path.length - 1], at(5));
  assert.equal(seen.path.length, 4, 'from column 8, the farthest one seen, to column 5');
});

test('fx: an attack is a strike of its own, with how it ended; a player only gets it between tokens they see', () => {
  const { room, add, forPlayer } = setup('FX0007');
  const hero = add('Hős', 'pc', 2);
  const ogre = add('Ogre', 'npc', 3);
  const attack = (by: string, at_: string, d20: number, rangeFt = 5) =>
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: by,
      targetId: at_,
      custom: { bonus: 5, damage: '1d6', type: 'fire', rangeFt },
      d20: [d20],
      dmg: [[4]],
    });
  const miss = attack(hero.id, ogre.id, 2);
  assert.deepEqual(
    miss.map((e) => e.fx),
    [{ type: 'strike', id: hero.id, targetId: ogre.id, style: 'melee', result: 'miss', damageType: 'fire' }],
  );
  const [crit] = attack(hero.id, ogre.id, 20);
  assert.ok(crit.fx.type === 'strike' && crit.fx.result === 'crit');
  // the same hand-typed attack from across the room is a shot, whatever its reach says
  const far = add('Far', 'npc', 12);
  const [shotAt] = attack(hero.id, far.id, 2, 600);
  assert.ok(shotAt.fx.type === 'strike' && shotAt.fx.style === 'arrow');
  // a hidden archer: the player learns of the wound, not of where it came from
  ogre.hidden = true;
  const shot = attack(ogre.id, hero.id, 18, 80);
  assert.deepEqual(
    shot.map((e) => e.fx.type),
    ['strike', 'damage'],
  );
  assert.deepEqual(
    forPlayer(shot).map((e) => e.type),
    ['damage'],
  );
});
