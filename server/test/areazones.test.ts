import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fogRows, mergeCatalogs, offsetToAxial, type SpellDef } from '@rpg/shared';
import { createRoom, getCatalog, handleMessage, setAttackRng, setCatalog, type Actor, type Room } from '../src/rooms';
import { buildView } from '../src/roomView';

import { fxForView } from '../src/fx';

const dm: Actor = { role: 'dm', playerId: null };

const GUARDIANS: SpellDef = {
  id: 'guardians',
  name: 'Spirit Guardians',
  source: 'XPHB',
  level: 3,
  school: 'C',
  castingTime: 'action',
  castingText: '1 akció',
  range: 'Önmaga (15 láb)',
  components: 'V, S',
  duration: 'Koncentráció, 10 perc',
  concentration: true,
  ritual: false,
  text: '',
  save: { ability: 'wis', half: true },
  damage: [{ dice: '3d8', flat: 0, type: 'radiant' }],
  area: { shape: 'emanation', size: 15, origin: 'self' },
  persistent: true,
  zoneRounds: 3,
};
const MOONBEAM: SpellDef = {
  id: 'moonbeam',
  name: 'Moonbeam',
  source: 'XPHB',
  level: 2,
  school: 'V',
  castingTime: 'action',
  castingText: '1 akció',
  range: '120 láb',
  components: 'V, S',
  duration: 'Koncentráció, 1 perc',
  concentration: true,
  ritual: false,
  text: '',
  save: { ability: 'con', half: true },
  damage: [{ dice: '2d10', flat: 0, type: 'radiant' }],
  area: { shape: 'cylinder', size: 5, origin: 'point' },
  persistent: true,
  zoneRounds: 10,
};

const DIRGE: SpellDef = {
  ...MOONBEAM,
  id: 'dirge',
  name: 'Dirge',
  text: 'A creature that starts its turn in the area makes a Wisdom saving throw. On a failed save it takes damage and has the Prone condition. The area is Difficult Terrain.',
  save: { ability: 'wis', half: true },
  area: { shape: 'sphere', size: 10, origin: 'point' },
  conditions: ['prone'],
};
const SLOW_GUARDIANS: SpellDef = {
  ...GUARDIANS,
  id: 'slow-guardians',
  text: 'Your speed is halved... An affected creature’s Speed is halved in the Emanation.',
};

/** Gone at once; a successful save takes all of it. */
const BURST: SpellDef = {
  ...MOONBEAM,
  id: 'burst',
  name: 'Burst',
  concentration: false,
  persistent: false,
  duration: 'Azonnali',
  save: { ability: 'dex', half: false },
  damage: [{ dice: '2d6', flat: 0, type: 'Fire' }],
  area: { shape: 'sphere', size: 10, origin: 'point' },
};

/** A caster (a plain token the DM casts for), two heroes (one next to the caster, one far away), 30 x 20 grid, combat not started. */
function setup() {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { spells: [GUARDIANS, MOONBEAM, DIRGE, SLOW_GUARDIANS, BURST] }));
  setAttackRng(() => 0.5); // a d20 -> 11 (fails a DC 13 save), a d8 -> 5, a d10 -> 6
  const room: Room = createRoom('ZON001', 'Teszt', 'dnd5e-wow', 'u-dm');
  room.battle.cols = 30;
  room.battle.rows = 20;
  const add = (name: string, kind: 'pc' | 'npc', col: number, row = 5) =>
    handleMessage(room, dm, { type: 'addToken', token: { name, kind, hp: 100, maxHp: 100, ac: 10, speed: 30, ...offsetToAxial(col, row) } });
  add('Pap', 'npc', 5);
  add('Közeli', 'pc', 6);
  add('Távoli', 'pc', 15);
  const caster = room.battle.tokens.find((t) => t.name === 'Pap')!;
  const near = room.battle.tokens.find((t) => t.name === 'Közeli')!;
  const far = room.battle.tokens.find((t) => t.name === 'Távoli')!;
  caster.initiative = 20;
  near.initiative = 10;
  far.initiative = 5;
  const log = () => room.log.map((l) => l.text);
  return { room, caster, near, far, log, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}

test('a persistent area: casting hurts nobody; the area stays on the map and is in the view', () => {
  const { room, caster, near, done } = setup();
  try {
    handleMessage(room, dm, { type: 'cast', casterId: caster.id, spellId: 'guardians', slot: 3, free: true });
    assert.equal(near.hp, 100, 'nothing at the cast');
    assert.equal(room.battle.zones?.length, 1);
    const view = buildView(room, dm, new Set()).battle.zones;
    assert.equal(view.length, 1);
    assert.equal(view[0].name, 'Spirit Guardians');
    assert.ok(view[0].cells.length >= 30, 'the 15 ft aura around the caster');
    assert.ok(!view[0].cells.some((c) => c.q === caster.q && c.r === caster.r), "not the caster's own cell");
    assert.ok(caster.conditions.includes('concentrating'));
  } finally {
    done();
  }
});

test('the zone strikes at the start of a turn, once a round, with a save: whoever stands outside is not hurt', () => {
  const { room, caster, near, far, log, done } = setup();
  try {
    handleMessage(room, dm, { type: 'cast', casterId: caster.id, spellId: 'guardians', slot: 3, free: true });
    handleMessage(room, dm, { type: 'startCombat' }); // the caster's turn (initiative 20)
    assert.equal(near.hp, 100);
    handleMessage(room, dm, { type: 'nextTurn' }); // the near hero's turn: starts inside the aura
    assert.equal(room.battle.combat.turnTokenId, near.id);
    assert.equal(near.hp, 100 - 15, '3d8 = 15, the save (d20 11 vs DC 13) fails');
    assert.ok(log().some((l) => /Közeli a\(z\) Spirit Guardians területén: 3d8 .* WIS mentő d20 \[11\] \+0 = 11 vs DC 13: sikertelen, 15 sebzés/.test(l)));
    handleMessage(room, dm, { type: 'nextTurn' }); // the far hero: outside
    assert.equal(far.hp, 100);
    // a successful save: half
    setAttackRng(() => 0.99); // d20 20, d8 8
    handleMessage(room, dm, { type: 'nextTurn' }); // round 2, the caster
    handleMessage(room, dm, { type: 'nextTurn' }); // the near hero again
    assert.equal(near.hp, 100 - 15 - 12, '3d8 = 24, the save succeeds (20 >= 13): half');
  } finally {
    done();
  }
});

test('entering the area hurts (once a round); leaving and re-entering in the same round does not hurt again', () => {
  const { room, caster, near, far, done } = setup();
  try {
    handleMessage(room, dm, { type: 'cast', casterId: caster.id, spellId: 'moonbeam', slot: 2, aim: offsetToAxial(15, 5), free: true });
    assert.equal(room.battle.zones?.[0].aim?.q, offsetToAxial(15, 5).q, 'a point area stays where it was put');
    // the far hero stands in it, but combat has not started: nothing
    assert.equal(far.hp, 100);
    handleMessage(room, dm, { type: 'startCombat' });
    // the far hero takes its turn: starts in the beam -> hurt
    while (room.battle.combat.turnTokenId !== far.id) handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(far.hp, 100 - 12, '2d10 = 12 (6 + 6), failed save');
    // moves out and back in during the same round: no second hit
    handleMessage(room, dm, { type: 'moveToken', id: far.id, ...offsetToAxial(18, 5) });
    handleMessage(room, dm, { type: 'moveToken', id: far.id, ...offsetToAxial(15, 5) });
    assert.equal(far.hp, 100 - 12);
    // the near hero walks in on its own turn: hurt on entering
    while (room.battle.combat.turnTokenId !== near.id) handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'moveToken', id: near.id, ...offsetToAxial(14, 5) });
    assert.equal(near.hp, 100 - 12, 'entering the beam');
  } finally {
    done();
  }
});

test('the zone ends with the concentration (taken off by hand too), after its rounds, and with the combat', () => {
  const a = setup();
  try {
    handleMessage(a.room, dm, { type: 'cast', casterId: a.caster.id, spellId: 'guardians', slot: 3, free: true });
    handleMessage(a.room, dm, { type: 'updateToken', id: a.caster.id, patch: { conditions: [] } }); // the DM takes concentrating off
    assert.equal(a.room.battle.zones, undefined);
    assert.ok(a.log().some((l) => /a DM levette/.test(l)));
  } finally {
    a.done();
  }
  const b = setup();
  try {
    handleMessage(b.room, dm, { type: 'cast', casterId: b.caster.id, spellId: 'guardians', slot: 3, free: true }); // 3 rounds
    handleMessage(b.room, dm, { type: 'startCombat' });
    const casterTurnEnd = () => {
      while (b.room.battle.combat.turnTokenId !== b.caster.id) handleMessage(b.room, dm, { type: 'nextTurn' });
      handleMessage(b.room, dm, { type: 'nextTurn' }); // the caster's turn ends
    };
    casterTurnEnd();
    assert.equal(b.room.battle.zones?.[0].rounds, 2);
    casterTurnEnd();
    assert.equal(b.room.battle.zones?.[0].rounds, 1);
    casterTurnEnd();
    assert.equal(b.room.battle.zones, undefined, 'the rounds ran out');
    assert.ok(!b.caster.conditions.includes('concentrating'), 'and so did the concentration');
    assert.ok(b.log().some((l) => /a varázslat lejárt/.test(l)));
  } finally {
    b.done();
  }
  const c = setup();
  try {
    handleMessage(c.room, dm, { type: 'cast', casterId: c.caster.id, spellId: 'moonbeam', slot: 2, aim: offsetToAxial(15, 5), free: true });
    handleMessage(c.room, dm, { type: 'startCombat' });
    handleMessage(c.room, dm, { type: 'endCombat' });
    assert.equal(c.room.battle.zones, undefined, 'the combat is over, the areas are gone');
  } finally {
    c.done();
  }
});

test("a hidden caster's area is not shown to the players; the spared are not hurt", () => {
  const { room, caster, near, done } = setup();
  try {
    handleMessage(room, dm, { type: 'cast', casterId: caster.id, spellId: 'guardians', slot: 3, free: true, aim: offsetToAxial(5, 5), exclude: [near.id] });
    handleMessage(room, dm, { type: 'updateToken', id: caster.id, patch: { hidden: true } });
    const player: Actor = { role: 'player', playerId: 'nobody' };
    assert.equal(buildView(room, player, new Set()).battle.zones.length, 0, 'a hidden caster gives nothing away');
    assert.equal(buildView(room, dm, new Set()).battle.zones.length, 1);
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, near.id);
    assert.equal(near.hp, 100, 'the caster spared it');
  } finally {
    done();
  }
});

test('a spell with two damage kinds ("radiant or necrotic") strikes with the first only, not both at once', () => {
  const prev = getCatalog();
  setCatalog(
    mergeCatalogs(prev, {
      spells: [
        {
          ...GUARDIANS,
          id: 'twin',
          damage: [
            { dice: '3d8', flat: 0, type: 'necrotic' },
            { dice: '3d8', flat: 0, type: 'radiant' },
          ],
        },
      ],
    }),
  );
  setAttackRng(() => 0.5);
  try {
    const room: Room = createRoom('ZON002', 'Teszt', 'dnd5e-wow', 'u-dm');
    room.battle.cols = 30;
    room.battle.rows = 20;
    handleMessage(room, dm, { type: 'addToken', token: { name: 'Pap', kind: 'npc', hp: 100, maxHp: 100, ...offsetToAxial(5, 5) } });
    handleMessage(room, dm, { type: 'addToken', token: { name: 'Hős', kind: 'pc', hp: 100, maxHp: 100, ...offsetToAxial(6, 5) } });
    const [pap, hero] = room.battle.tokens;
    pap.initiative = 20;
    hero.initiative = 10;
    handleMessage(room, dm, { type: 'cast', casterId: pap.id, spellId: 'twin', slot: 3, free: true });
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(hero.hp, 100 - 15, 'one 3d8, not two');
  } finally {
    setCatalog(prev);
    setAttackRng(Math.random);
  }
});

import { addMap, addPlayer } from '../src/rooms';

const DAGGERS: SpellDef = {
  id: 'daggers',
  name: 'Cloud of Daggers',
  source: 'XPHB',
  level: 2,
  school: 'C',
  castingTime: 'action',
  castingText: '1 akció',
  range: '60 láb',
  components: 'V, S',
  duration: 'Koncentráció, 1 perc',
  concentration: true,
  ritual: false,
  text: '',
  damage: [{ dice: '4d4', flat: 0, type: 'slashing' }],
  area: { shape: 'cube', size: 5, origin: 'point' },
  persistent: true,
  zoneRounds: 10,
};

test('a persistent spell with no saving throw (Cloud of Daggers) is a zone too: nothing at the cast, the full damage on the turn', () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { spells: [DAGGERS] }));
  setAttackRng(() => 0.5); // a d4 -> 3
  try {
    const room: Room = createRoom('ZON003', 'Teszt', 'dnd5e-wow', 'u-dm');
    room.battle.cols = 30;
    room.battle.rows = 20;
    handleMessage(room, dm, { type: 'addToken', token: { name: 'Mágus', kind: 'npc', hp: 50, maxHp: 50, ...offsetToAxial(3, 5) } });
    handleMessage(room, dm, { type: 'addToken', token: { name: 'Hős', kind: 'pc', hp: 50, maxHp: 50, ...offsetToAxial(8, 5) } });
    const [mage, hero] = room.battle.tokens;
    mage.initiative = 20;
    hero.initiative = 10;
    handleMessage(room, dm, { type: 'cast', casterId: mage.id, spellId: 'daggers', slot: 2, aim: offsetToAxial(8, 5), free: true });
    assert.equal(hero.hp, 50, 'nothing at the cast');
    assert.equal(room.battle.zones?.length, 1);
    assert.equal(room.battle.zones?.[0].save, null);
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(hero.hp, 50 - 12, '4d4 = 12, no save to make');
  } finally {
    setCatalog(prev);
    setAttackRng(Math.random);
  }
});

test('fog of war: a player does not see the area of a caster they cannot see; they do see the aura of a visible friend', () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { spells: [GUARDIANS] }));
  try {
    const room: Room = createRoom('ZON004', 'Teszt', 'dnd5e-wow', 'u-dm');
    const p = addPlayer(room, 'Arthas', 'u-zone-arthas');
    const player: Actor = { role: 'player', playerId: p.id };
    room.battle.cols = 40;
    room.battle.rows = 20;
    handleMessage(room, dm, { type: 'addToken', token: { name: 'Hős', kind: 'pc', ownerId: p.id, hp: 50, maxHp: 50, ...offsetToAxial(3, 5) } });
    handleMessage(room, dm, { type: 'addToken', token: { name: 'Szörny', kind: 'npc', hp: 50, maxHp: 50, ...offsetToAxial(30, 5) } });
    handleMessage(room, dm, { type: 'addToken', token: { name: 'Társ', kind: 'pc', hp: 50, maxHp: 50, ...offsetToAxial(5, 5) } });
    const map = addMap(room, 'Köd', 'fog.webp');
    handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id }); // the fog is on with a picture
    const monster = room.battle.tokens.find((t) => t.name === 'Szörny')!;
    const friend = room.battle.tokens.find((t) => t.name === 'Társ')!;
    handleMessage(room, dm, { type: 'cast', casterId: monster.id, spellId: 'guardians', slot: 3, free: true });
    handleMessage(room, dm, { type: 'cast', casterId: friend.id, spellId: 'guardians', slot: 3, free: true });
    assert.ok(!buildView(room, player, new Set()).battle.tokens.some((t) => t.name === 'Szörny'), 'the monster is out of sight');
    assert.equal(buildView(room, player, new Set()).battle.zones.length, 1, 'only the visible friend has an aura on the player view');
    assert.equal(buildView(room, dm, new Set()).battle.zones.length, 2, 'the DM sees both');
  } finally {
    setCatalog(prev);
  }
});

test('zones: a removed caster takes the zone along; a caster without initiative still runs out; the DM dragging a token does not trigger it', () => {
  const { room, caster, far, done } = setup();
  try {
    handleMessage(room, dm, { type: 'cast', casterId: caster.id, spellId: 'guardians', slot: 3, free: true }); // 3 rounds
    caster.initiative = null; // no turn of its own
    handleMessage(room, dm, { type: 'startCombat' });
    // the DM drags the far hero into the aura out of turn: nothing happens
    handleMessage(room, dm, { type: 'moveToken', id: far.id, ...offsetToAxial(6, 6) });
    assert.equal(far.hp, 100, 'a DM drag is no creature walking in');
    // the rounds pass: the zone counts down once a round although the caster never has a turn
    for (let i = 0; i < 12 && room.battle.zones; i++) handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.zones, undefined, 'it ran out');
    assert.ok(!caster.conditions.includes('concentrating'));
  } finally {
    done();
  }
  const b = setup();
  try {
    handleMessage(b.room, dm, { type: 'cast', casterId: b.caster.id, spellId: 'guardians', slot: 3, free: true });
    handleMessage(b.room, dm, { type: 'startCombat' });
    handleMessage(b.room, dm, { type: 'removeToken', id: b.caster.id });
    handleMessage(b.room, dm, { type: 'nextTurn' });
    handleMessage(b.room, dm, { type: 'nextTurn' });
    assert.equal(b.room.battle.zones, undefined, 'the zone of a removed caster is gone');
  } finally {
    b.done();
  }
});

test('a wall between the caster and a hero keeps a persistent area (and the damage) off the hero', () => {
  const { room, caster, near, done } = setup();
  try {
    // a wall column between the caster (col 5) and the hero (col 6): the hero stands right behind it, 1 col away
    const pap = offsetToAxial(5, 5);
    const wallCells = [] as { q: number; r: number; terrain: 'wall' }[];
    for (let row = 0; row < 20; row++) wallCells.push({ ...offsetToAxial(6, row), terrain: 'wall' });
    // move the hero one column further so the wall does not sit on it
    handleMessage(room, dm, { type: 'moveToken', id: near.id, ...offsetToAxial(7, 5) });
    handleMessage(room, dm, { type: 'paint', cells: wallCells });
    handleMessage(room, dm, { type: 'cast', casterId: caster.id, spellId: 'guardians', slot: 3, free: true });
    const cells = buildView(room, dm, new Set()).battle.zones[0].cells;
    assert.ok(cells.length > 0 && cells.every((c) => !wallCells.some((w) => w.q === c.q && w.r === c.r)), 'no wall cell is covered');
    assert.ok(!cells.some((c) => c.q === near.q && c.r === near.r), 'the hero behind the wall is outside the aura');
    assert.ok(
      cells.some((c) => c.q === pap.q - 1 || c.r !== pap.r),
      'while the open side of the caster is covered',
    );
  } finally {
    done();
  }
});

test('an area with a condition (Dirge: Prone) puts it on with a failed save, not with a success; the cast says so', () => {
  const { room, caster, far, log, done } = setup();
  try {
    handleMessage(room, dm, { type: 'cast', casterId: caster.id, spellId: 'dirge', slot: 2, aim: offsetToAxial(15, 5), free: true });
    assert.deepEqual([room.battle.zones?.[0].conditions, room.battle.zones?.[0].difficult], [['prone'], true]);
    assert.ok(log().some((l) => l.includes('sikertelen mentőnél Földön fekvő') && l.includes('nehéz terep az érintetteknek')));
    handleMessage(room, dm, { type: 'startCombat' });
    while (room.battle.combat.turnTokenId !== far.id) handleMessage(room, dm, { type: 'nextTurn' });
    assert.ok(far.conditions.includes('prone'), 'd20 11 vs DC 13: failed');
    assert.ok(log().some((l) => l.includes('Távoli: Földön fekvő (Dirge)')));
    // a success: nothing new
    far.conditions = [];
    setAttackRng(() => 0.99);
    while (room.battle.combat.turnTokenId !== caster.id) handleMessage(room, dm, { type: 'nextTurn' });
    while (room.battle.combat.turnTokenId !== far.id) handleMessage(room, dm, { type: 'nextTurn' });
    assert.ok(!far.conditions.includes('prone'));
  } finally {
    done();
  }
});

test('a slowing area: a step in it costs double for the creatures it affects, not for its caster; the view says who is spared', () => {
  const { room, caster, near, done } = setup();
  try {
    const p = addPlayer(room, 'Jaina', 'u-jaina-zone');
    near.ownerId = p.id;
    const player: Actor = { role: 'player', playerId: p.id };
    handleMessage(room, dm, { type: 'cast', casterId: caster.id, spellId: 'slow-guardians', slot: 3, free: true });
    const view = buildView(room, player, new Set()).battle.zones[0];
    assert.deepEqual([view.difficult, view.spares], [true, [caster.id]]);
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'nextTurn' }); // the near hero's turn, inside the aura (it takes the damage, then walks)
    assert.equal(room.battle.combat.turnTokenId, near.id);
    // one step to a cell still in the aura: 2 (instead of 1)
    handleMessage(room, player, { type: 'moveToken', id: near.id, ...offsetToAxial(7, 5) });
    assert.equal(near.movementUsed, 2);
    // the plain guardians (no slowing text): 1 a step
    room.battle.zones![0].difficult = false;
    handleMessage(room, player, { type: 'moveToken', id: near.id, ...offsetToAxial(8, 5) });
    assert.equal(near.movementUsed, 3);
  } finally {
    done();
  }
});

test('fx: an area spell goes off over its cells; who saves against all of it only gets a ring', () => {
  const { room, caster, near, far, done } = setup();
  try {
    const aim = offsetToAxial(15, 5);
    setAttackRng(() => 0.99); // the save succeeds
    const fx = handleMessage(room, dm, { type: 'cast', casterId: caster.id, spellId: 'burst', slot: 2, aim, free: true }).map((e) => e.fx);
    const area = fx.find((e) => e.type === 'area');
    assert.ok(area?.type === 'area');
    assert.equal(area.id, caster.id);
    assert.equal(area.damageType, 'fire');
    assert.deepEqual(area.origin, aim);
    assert.deepEqual(area.from, { q: caster.q, r: caster.r }, 'a bolt flies there first');
    assert.ok(area.cells.some((c) => c.q === far.q && c.r === far.r));
    assert.deepEqual(
      fx.filter((e) => e.type !== 'area'),
      [{ type: 'pulse', id: far.id, result: 'saved', damageType: 'fire' }],
    );
    assert.equal(near.hp, 100, 'out of the area');
  } finally {
    done();
  }
});

test('fx: a zone strikes with a ring; an aura is drawn in its colour and follows its caster', () => {
  const { room, caster, near, done } = setup();
  try {
    const cast = handleMessage(room, dm, { type: 'cast', casterId: caster.id, spellId: 'guardians', slot: 3, free: true }).map((e) => e.fx);
    const area = cast.find((e) => e.type === 'area');
    assert.ok(area?.type === 'area' && !area.from, 'it starts at the caster: nothing flies');
    const [zone] = buildView(room, dm, new Set()).battle.zones;
    assert.equal(zone.damageType, 'radiant');
    assert.equal(zone.follows, caster.id);
    handleMessage(room, dm, { type: 'startCombat' });
    const turn = handleMessage(room, dm, { type: 'nextTurn' }).map((e) => e.fx);
    assert.deepEqual(turn, [
      { type: 'pulse', id: near.id, result: 'hit', damageType: 'radiant' },
      { type: 'damage', id: near.id, amount: 15 },
    ]);
  } finally {
    done();
  }
});

test('fx: a player sees a burst only on the cells in sight, and nothing of where an unseen caster stands', () => {
  const { room, caster, near, done } = setup();
  try {
    const p = addPlayer(room, 'Lyra', 'u-zone');
    const player: Actor = { role: 'player', playerId: p.id };
    near.ownerId = p.id;
    const cast = (spellId: string) => handleMessage(room, dm, { type: 'cast', casterId: caster.id, spellId, slot: 3, aim: offsetToAxial(10, 5), free: true });
    const areaFor = (fx: ReturnType<typeof cast>) => fxForView(fx, buildView(room, player, new Set()), player).find((e) => e.type === 'area');
    caster.hidden = true;
    const burst = areaFor(cast('burst'));
    assert.ok(burst?.type === 'area' && burst.cells.length);
    assert.equal(burst.id, '');
    assert.equal(burst.from, undefined);
    assert.equal(areaFor(cast('guardians')), undefined, 'an aura would give the caster away');
    caster.hidden = false;
    // in the fog: the party sees 10 ft, the burst aimed far away is not seen at all
    near.hidden = false;
    room.battle.fog = { enabled: true, visionFt: 10, explored: fogRows(30, 20, new Set(), new Set()) };
    const far = handleMessage(room, dm, { type: 'cast', casterId: caster.id, spellId: 'burst', slot: 2, aim: offsetToAxial(25, 5), free: true });
    assert.equal(areaFor(far), undefined);
  } finally {
    done();
  }
});
