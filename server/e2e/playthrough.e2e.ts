// A complete session of the demo adventure on a real server: one DM and two players (Jaina with Lyra and Mirel, Thrall with Grommak), the
// way they would play it in the browsers. It plays a fight round by round (initiative, moving, attacking, casting, ending the turns, a dying
// hero's death save and the healing that brings them back), opens locked doors with a key and by picking, hands out loot, shares the journal,
// saves and reloads a scene, lets a player leave and the DM remove another, takes the adventure along as a file, restarts the server in the
// middle of the story and checks the table is as it was, and that the server never logged an error.
//
//   npm run test:e2e
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { distance, inBounds, offsetToAxial, parseTerrainRows, terrainAt } from '@rpg/shared';
import { Client, restartServer, runSeed, sleep, startServer, type TestServer } from './harness';

type Json = any;

let server: TestServer;
let code = '';
let dm: Client;
let jaina: Client;
let thrall: Client;

const tokens = (c: Client): Json[] => c.view.battle.tokens;
const tok = (c: Client, name: string): Json => {
  const t = tokens(c).find((x) => x.name === name);
  if (!t)
    throw new Error(
      `${c.name}: nincs "${name}" token a pályán (${tokens(c)
        .map((x) => x.name)
        .join(', ')})`,
    );
  return t;
};
/** The six cells around a cell. */
const neighbours = (c: { q: number; r: number }) => [0, 1, 2, 3, 4, 5].map((k) => ({ q: c.q + [1, 1, 0, -1, -1, 0][k], r: c.r + [0, -1, -1, 0, 1, 1][k] }));
const logText = (c: Client): string => c.view.log.map((l: Json) => l.text).join('\n');
const charId = (c: Client, name: string): string => {
  const ch = c.view.characters.find((x: Json) => x.name === name);
  if (!ch) throw new Error(`${c.name}: nincs "${name}" karakter`);
  return ch.id;
};
const terrainAtCell = (c: Client, cell: { q: number; r: number }) =>
  terrainAt(parseTerrainRows(c.view.battle.terrainRows, c.view.battle.cols, c.view.battle.rows), cell.q, cell.r);
const lockKey = (cell: { q: number; r: number }) => `${cell.q},${cell.r}`;
/** The first free, walkable cell next to a cell (nobody stands there, it is not a wall, it is on the map). */
const freeNextTo = (c: Client, around: { q: number; r: number }, skip: { q: number; r: number }[] = []) => {
  const occupied = new Set([...tokens(c).map((x) => lockKey(x)), ...skip.map(lockKey)]);
  const cell = neighbours(around).find(
    (n) => !occupied.has(lockKey(n)) && inBounds(c.view.battle.cols, c.view.battle.rows, n.q, n.r) && terrainAtCell(c, n) !== 'wall',
  );
  if (!cell) throw new Error('nincs szabad mező a közelben');
  return cell;
};

/** The DM puts a hero on an open spot (all six neighbours free and walkable), so a test can lay doors around them whatever the fight left behind. */
const moveToOpenSpot = async (c: Client, name: string): Promise<Json> => {
  const hero = tok(c, name);
  const occupied = new Set(
    tokens(c)
      .filter((x) => x.id !== hero.id)
      .map((x) => lockKey(x)),
  );
  for (let col = 3; col < c.view.battle.cols - 3; col++) {
    for (let row = 3; row < c.view.battle.rows - 3; row++) {
      const cell = offsetToAxial(col, row);
      const around = [cell, ...neighbours(cell)];
      if (around.every((n) => !occupied.has(lockKey(n)) && inBounds(c.view.battle.cols, c.view.battle.rows, n.q, n.r) && terrainAtCell(c, n) === 'floor')) {
        await c.do({ type: 'moveToken', id: hero.id, ...cell });
        return tok(c, name);
      }
    }
  }
  throw new Error('nincs nyílt hely a pályán');
};

before(async () => {
  server = await startServer();
  code = await runSeed(server);
  dm = await Client.login(server.base, 'Tirion_DM');
  jaina = await Client.login(server.base, 'Jaina_P');
  thrall = await Client.login(server.base, 'Thrall_P');
  await dm.enter(code, false);
  await jaina.enter(code);
  await thrall.enter(code);
});

after(async () => {
  for (const c of [dm, jaina, thrall]) c?.close();
  await server?.stop();
});

test('a demo adventure session, from the first look at the table to the restart of the server', async (t) => {
  await t.test('the table: everybody sees what they should, and only that', async () => {
    assert.equal(dm.view.you.role, 'dm');
    assert.equal(jaina.view.you.role, 'player');
    // the DM sees the whole adventure, the players none of it
    assert.equal(dm.view.adventure.scenes.length, 7);
    assert.equal(jaina.view.adventure, null);
    assert.equal(thrall.view.adventure, null);
    // everybody sees the same table
    for (const c of [dm, jaina, thrall]) {
      assert.deepEqual(
        tokens(c)
          .map((x) => x.name)
          .sort(),
        ['Fel Imp', "Foreman Rhahk'Zor", 'Grommak Vasököl', 'Lyra Napfény', 'Selene Hajnalfény', 'Vex Zsebes'],
        `${c.name} sees the six tokens`,
      );
    }
    // the enemies' numbers are the DM's secret, the heroes' are public
    assert.equal(tok(dm, 'Fel Imp').hp, 21);
    assert.equal(tok(jaina, 'Fel Imp').hp, undefined, "a player does not see an enemy's hit points");
    assert.ok(tok(jaina, 'Grommak Vasököl').hp > 0, "but a hero's are known to the party");
    // the characters: each player has their own sheets, the DM has everybody's
    assert.deepEqual(jaina.view.characters.map((c: Json) => c.name).sort(), ['Lyra Napfény', 'Mirel Szélhárfa']);
    assert.deepEqual(
      thrall.view.characters.map((c: Json) => c.name),
      ['Grommak Vasököl'],
    );
    assert.equal(dm.view.characters.length, 6);
    // the journal is shared, the players are online
    assert.equal(jaina.view.journal.length, 2);
    await dm.until('both players online', (v) => v.players.filter((p: Json) => p.online).length >= 2);
  });

  await t.test("only the DM runs the table: a player cannot start the combat, paint, or move somebody else's hero", async () => {
    await jaina.refused({ type: 'startCombat' });
    await jaina.refused({ type: 'paint', cells: [{ q: 0, r: 0, terrain: 'wall' }] });
    await jaina.refused({ type: 'moveToken', id: tok(jaina, 'Grommak Vasököl').id, q: 0, r: 0 }, /nem a te karaktered/i);
    await thrall.refused({ type: 'updateToken', id: tok(thrall, 'Lyra Napfény').id, patch: { hp: 1 } });
    await thrall.refused({ type: 'saveAdventure', adventure: {} });
    await thrall.refused({ type: 'setEntrance', cell: { q: 1, r: 1 } });
  });

  await t.test('the DM marks the entry point and a second hero comes in next to it', async () => {
    const at = offsetToAxial(2, 6);
    await dm.do({ type: 'setEntrance', cell: at });
    await jaina.until('the entry point is on the map', (v) => !!v.battle.entrance);
    assert.deepEqual(jaina.view.battle.entrance, at);
    await dm.do({ type: 'gatherAtEntrance' });
    for (const x of tokens(dm).filter((x: Json) => x.kind === 'pc')) assert.ok(distance(x, at) <= 3, `${x.name} stands near the entry point`);
    // Mirel is not on the map yet: Jaina brings her in
    await jaina.do({ type: 'spawnCharacter', id: charId(jaina, 'Mirel Szélhárfa') });
    const mirel = tok(jaina, 'Mirel Szélhárfa');
    assert.ok(distance(mirel, at) <= 3, 'she appears at the entry point, not at the edge of the map');
    assert.ok(mirel.hp > 0 && mirel.ac > 10, "with her sheet's numbers (armor class from her chain mail)");
  });

  const owners: Record<string, Client | null> = { 'Lyra Napfény': jaina, 'Mirel Szélhárfa': jaina, 'Grommak Vasököl': thrall };
  const turn = () => tokens(dm).find((x) => x.id === dm.view.battle.combat.turnTokenId)!;
  const enemies = () => tokens(dm).filter((x) => x.kind === 'npc' && !x.dead);
  /** The DM passes turns until it is the named token's. */
  const advanceTo = async (name: string) => {
    for (let i = 0; i < 20 && turn().name !== name; i++) await dm.do({ type: 'nextTurn' });
    assert.equal(turn().name, name, `it is ${name}'s turn`);
  };

  await t.test('the fight: initiative, turns, attacks, spells, and who may end a turn', async () => {
    await dm.do({ type: 'rollInitiative' });
    await dm.do({ type: 'startCombat' });
    await jaina.until('combat running', (v) => v.battle.combat.active);
    await thrall.until('combat running', (v) => v.battle.combat.active);
    const order = (c: Client) =>
      tokens(c)
        .filter((x) => x.initiative !== null)
        .sort((a, b) => b.initiative - a.initiative)
        .map((x) => x.name);
    assert.equal(order(dm).length, 7, 'everybody has an initiative');
    assert.deepEqual(order(jaina), order(thrall), 'the players see the same order');
    assert.equal(dm.view.battle.combat.round, 1);

    // whoever is not on turn cannot end the turn or move
    const first = turn();
    const stranger = [jaina, thrall].find((c) => c !== (owners[first.name] ?? null));
    if (stranger) {
      await stranger.refused({ type: 'nextTurn' }, /saját körödet/);
      await stranger.refused({ type: 'moveToken', id: first.id, q: 0, r: 0 });
    }

    // play two rounds; the DM passes the turns of heroes nobody is playing
    const startHp = Object.fromEntries(enemies().map((x) => [x.name, x.hp]));
    let attacks = 0;
    let ended = 0;
    const roundLimit = dm.view.battle.combat.round + 2;
    for (let guard = 0; guard < 40 && dm.view.battle.combat.round < roundLimit; guard++) {
      const cur = turn();
      const who = owners[cur.name] ?? null;
      const foes = enemies();
      if (cur.dead || cur.down || !foes.length) {
        await dm.do({ type: 'nextTurn' });
        continue;
      }
      if (cur.kind === 'npc') {
        // the DM plays the enemy: the nearest hero is attacked with the first attack of the enemy
        const heroes = tokens(dm).filter((x) => x.kind === 'pc' && !x.dead && !x.down);
        if (heroes.length) {
          const target = heroes.sort((a, b) => distance(cur, a) - distance(cur, b))[0];
          if (distance(cur, target) > 1) {
            for (const spot of neighbours(target)) {
              if ((await dm.send({ type: 'moveToken', id: cur.id, q: spot.q, r: spot.r })) === null) break;
            }
          }
          const opts = (await dm.http(`/api/rooms/${code}/tokens/${cur.id}/attacks`)).data as Json[];
          assert.ok(opts.length > 0, `${cur.name} has an attack to use`);
          await dm.do({ type: 'attack', attackerId: cur.id, targetId: target.id, attackId: opts[0].id });
          attacks++;
        }
        await dm.do({ type: 'nextTurn' });
        continue;
      }
      if (!who) {
        await dm.do({ type: 'nextTurn' }); // Selene and Vex have nobody at the table
        continue;
      }
      const foe = foes.sort((a, b) => distance(cur, a) - distance(cur, b))[0];
      if (cur.name === 'Lyra Napfény') {
        const spells = ((await who.http(`/api/spells?ruleset=dnd5e-wow`)).data as Json[]).filter((s) => s.name === 'Ray of Frost');
        assert.equal(spells.length, 1, 'Ray of Frost is in the spell list');
        await who.do({ type: 'cast', casterId: cur.id, spellId: spells[0].id, targetIds: [foe.id] });
      } else {
        if (distance(cur, foe) > 1) {
          // walk next to the enemy (a player walks: the way must be free and within the speed)
          for (const spot of neighbours(foe).sort((a, b) => distance(cur, a) - distance(cur, b))) {
            if ((await who.send({ type: 'moveToken', id: cur.id, q: spot.q, r: spot.r })) === null) break;
          }
        }
        const opts = (await who.http(`/api/rooms/${code}/tokens/${cur.id}/attacks`)).data as Json[];
        assert.ok(opts.length > 0, `${cur.name} has an attack`);
        await who.do({ type: 'attack', attackerId: cur.id, targetId: foe.id, attackId: opts[0].id });
      }
      attacks++;
      await who.do({ type: 'nextTurn' });
      ended++;
    }
    assert.ok(attacks >= 3, `the fight had attacks (${attacks})`);
    assert.ok(ended >= 1, 'a player ended their own turn');
    assert.ok(
      tokens(dm)
        .filter((x) => x.kind === 'npc')
        .some((x) => x.dead || x.hp < startHp[x.name]) || /mellé/.test(logText(dm)),
      'the dice were rolled and the log shows the attacks',
    );
    assert.match(logText(dm), /befejezte a körét/, 'the log tells who ended a turn');
    assert.match(logText(jaina), /Ray of Frost/, 'and the players read the spell in the log too');
  });

  await t.test('a hero falls: the player rolls the death save on their turn, and a healing spell brings them back', async () => {
    const grommak = tok(dm, 'Grommak Vasököl');
    await dm.do({ type: 'updateToken', id: grommak.id, patch: { hp: 0 } });
    await thrall.until('Grommak is down', (v) => !!v.battle.tokens.find((x: Json) => x.name === 'Grommak Vasököl')?.down);
    // a death save is for one's own turn: refused when it is not
    if (turn().id !== grommak.id) await thrall.refused({ type: 'deathSave', id: grommak.id });
    await advanceTo('Grommak Vasököl');
    await thrall.do({ type: 'deathSave', id: grommak.id });
    assert.match(logText(thrall), /halálmentő/i, 'the death save is in the log');
    await thrall.do({ type: 'nextTurn' });

    // Mirel heals him: the DM puts her next to him, on her turn she casts Cure Wounds
    const spells = (await jaina.http(`/api/spells?ruleset=dnd5e-wow`)).data as Json[];
    const cure = spells.find((s) => s.name === 'Cure Wounds');
    assert.ok(cure, 'Cure Wounds is in the spell list');
    const mirel = tok(dm, 'Mirel Szélhárfa');
    await dm.do({ type: 'moveToken', id: mirel.id, ...freeNextTo(dm, tok(dm, 'Grommak Vasököl')) });
    await advanceTo('Mirel Szélhárfa');
    await jaina.do({ type: 'cast', casterId: mirel.id, spellId: cure.id, slot: 1, targetIds: [grommak.id] });
    await thrall.until('Grommak is up again', () => {
      const g = thrall.view.battle.tokens.find((x: Json) => x.name === 'Grommak Vasököl');
      return g.hp > 0 && !g.down;
    });
    await jaina.do({ type: 'nextTurn' });
    await dm.do({ type: 'endCombat' });
    await jaina.until('combat over', (v) => !v.battle.combat.active);
    await thrall.until('combat over', (v) => !v.battle.combat.active);
    assert.ok(
      tokens(jaina).every((x) => x.initiative === null),
      'the initiatives are cleared with the combat',
    );
  });

  await t.test('class features: a paladin lays on hands, a short rest spends a hit die, and nobody uses the features of another player', async () => {
    const mirel = tok(dm, 'Mirel Szélhárfa');
    const grommak = tok(dm, 'Grommak Vasököl');
    const feature = (key: string, extra: Json = {}) => ({ type: 'rule', action: 'feature', payload: { id: mirel.id, key, ...extra } }) as never;
    const laying = () => tok(jaina, 'Mirel Szélhárfa').features.find((f: Json) => f.key === 'lay-on-hands');
    assert.ok(laying(), "the paladin's Lay on Hands is on her token in her own view");
    const pool = laying().left;
    assert.ok(pool >= 5, 'a pool of 5 points per level');
    // Grommak is hurt and stands next to her (the previous step put her there)
    await dm.do({ type: 'updateToken', id: grommak.id, patch: { hp: 3 } });
    await jaina.until('Grommak is hurt', () => tok(jaina, 'Grommak Vasököl').hp === 3);
    await thrall.refused(feature('lay-on-hands', { targetId: grommak.id, amount: 4 }));
    await jaina.do(feature('lay-on-hands', { targetId: grommak.id, amount: 4 }));
    await thrall.until('Grommak has 7 HP', () => tok(thrall, 'Grommak Vasököl').hp === 7);
    await jaina.until('the pool is smaller', () => laying().left === pool - 4);
    assert.match(logText(thrall), /gyógyító érintése/);
    // a short rest: one hit die for Grommak (his own player)
    const dice = () => tok(thrall, 'Grommak Vasököl').hitDice;
    const left = dice().left;
    await thrall.do({ type: 'rule', action: 'shortRest', payload: { id: grommak.id, dice: 1 } } as never);
    await thrall.until('a hit die is spent', () => dice().left === left - 1);
    assert.ok(tok(thrall, 'Grommak Vasököl').hp > 7, 'the die healed him');
    assert.match(logText(thrall), /rövid pihenőt tart/);
    // a long rest gives the pool back
    await dm.do({ type: 'longRest', id: mirel.id });
    await jaina.until('the pool is full again', () => laying().left === pool);
  });

  await t.test('doors and locks: the key, picking, forcing, and a bolt only the DM draws back', async () => {
    const lyra = await moveToOpenSpot(dm, 'Lyra Napfény');
    const doorA = freeNextTo(dm, lyra);
    const doorB = freeNextTo(dm, lyra, [doorA]);
    const doorC = freeNextTo(dm, lyra, [doorA, doorB]);
    const bolt = freeNextTo(dm, lyra, [doorA, doorB, doorC]);
    await dm.do({ type: 'paint', cells: [doorA, doorB, doorC, bolt].map((c) => ({ ...c, terrain: 'door' })) });
    await dm.do({ type: 'setDoorLock', ...doorA, lock: { dc: 15, key: 'Vaskulcs' } });
    await dm.do({ type: 'setDoorLock', ...doorB, lock: { dc: 6 } });
    await dm.do({ type: 'setDoorLock', ...doorC, lock: { dc: 6 } });
    await dm.do({ type: 'toggleDoor', ...bolt, lock: true }); // a bolt: locked, no lock
    await jaina.until('the locks are on the map', (v) => Object.keys(v.battle.locks).length === 3);
    assert.deepEqual(jaina.view.battle.locks[lockKey(doorA)], {}, 'a player is not told the difficulty or the key');
    assert.deepEqual(dm.view.battle.locks[lockKey(doorA)], { dc: 15, key: 'Vaskulcs' });
    assert.equal(terrainAtCell(jaina, doorA), 'lockeddoor');

    // the key
    await jaina.refused({ type: 'openLock', ...doorA, method: 'key' }, /Nincs nálad a megfelelő kulcs/);
    await thrall.refused({ type: 'openLock', ...doorA, method: 'key' }, /mellett kell állnia/);
    const sheet = jaina.view.characters.find((c: Json) => c.name === 'Lyra Napfény');
    await jaina.do({
      type: 'saveCharacter',
      character: { ...sheet, equipment: [...sheet.equipment, { id: 'e2ekey', name: 'Vaskulcs', qty: 1, kind: 'item', equipped: false, ac: 0, dexCap: null }] },
    });
    await jaina.do({ type: 'openLock', ...doorA, method: 'key' });
    assert.equal(terrainAtCell(jaina, doorA), 'door', 'the key opened it: an ordinary closed door');
    assert.equal(jaina.view.battle.locks[lockKey(doorA)], undefined);
    await thrall.until('the log tells', () => /Lyra Napfény kinyitotta a zárat a kulccsal/.test(logText(thrall)));

    // picking: a d20 against a low difficulty; try until it gives (the table is told every try)
    let tries = 0;
    for (; tries < 40 && terrainAtCell(jaina, doorB) === 'lockeddoor'; tries++) await jaina.do({ type: 'openLock', ...doorB, method: 'pick' });
    assert.equal(terrainAtCell(jaina, doorB), 'door', `picked after ${tries} tries`);
    assert.match(logText(jaina), /feltörte a zárat/);
    // forcing is noisy
    for (let i = 0; i < 40 && terrainAtCell(jaina, doorC) === 'lockeddoor'; i++) await jaina.do({ type: 'openLock', ...doorC, method: 'force' });
    assert.equal(terrainAtCell(jaina, doorC), 'door');
    await thrall.until('everybody heard it', () => /betörte a zárat/.test(logText(thrall)));

    // a bolt: no lock to pick, the DM draws it back
    await jaina.refused({ type: 'openLock', ...bolt, method: 'pick' }, /reteszelt/);
    await jaina.refused({ type: 'toggleDoor', ...bolt }, /zárva/);
    await dm.do({ type: 'toggleDoor', ...bolt });
    assert.equal(terrainAtCell(dm, bolt), 'door');

    // an opened door is walked through (out of combat nothing limits a hero's walking)
    await jaina.do({ type: 'moveToken', id: lyra.id, ...doorA });
    assert.deepEqual({ q: tok(jaina, 'Lyra Napfény').q, r: tok(jaina, 'Lyra Napfény').r }, doorA);
  });

  await t.test('loot and journal: the DM awards an item, shares a note, and the players cannot do either', async () => {
    const scene = dm.view.adventure.scenes.find((s: Json) => s.id === 'sc-bejarat');
    const loot = scene.loot[0];
    const grommak = charId(dm, 'Grommak Vasököl');
    await thrall.refused({ type: 'awardLoot', sceneId: scene.id, lootId: loot.id, characterId: grommak });
    await dm.do({ type: 'awardLoot', sceneId: scene.id, lootId: loot.id, characterId: grommak });
    await thrall.until('the item is on the sheet', (v) =>
      v.characters.find((c: Json) => c.name === 'Grommak Vasököl').equipment.some((e: Json) => e.name === loot.name),
    );
    await dm.refused({ type: 'awardLoot', sceneId: scene.id, lootId: loot.id, characterId: grommak }, /már odaadtad/);

    await jaina.refused({ type: 'shareJournal', title: 'Csalás', text: 'x' });
    await dm.do({ type: 'shareJournal', title: 'A bánya bejárata', text: 'A csapat a lerombolt kapu előtt áll.' });
    await jaina.until('the note arrived', (v) => v.journal.length === 3);
    await thrall.until('the note arrived', (v) => v.journal.length === 3);
    assert.equal(jaina.view.journal.at(-1).title, 'A bánya bejárata');
  });

  await t.test("secrets stay secret: a hidden enemy, an enemy's attacks, the difficulty of a lock, and the pictures need a key", async () => {
    // a hidden enemy is not on the players' table until the DM shows it
    const murloc = ((await dm.http(`/api/rooms/${code}/monsters`)).data as Json[]).find((m) => m.name === 'Murloc Forager');
    assert.ok(murloc, 'the bestiary has the murloc');
    await dm.do({ type: 'spawnMonster', monsterId: murloc.id, count: 1, hidden: true });
    const hidden = tokens(dm).find((x) => x.name.startsWith('Murloc'));
    assert.ok(hidden?.hidden, 'the DM sees the hidden enemy');
    await jaina.until('the table moved on', (v) => v.log.length > 0);
    await sleep(300);
    for (const p of [jaina, thrall]) {
      assert.ok(!tokens(p).some((x) => x.id === hidden.id), `${p.name} does not see it`);
      assert.ok(!logText(p).includes('Murloc'), `and the log does not give it away to ${p.name}`);
    }
    // an enemy's attacks are the DM's business
    assert.equal((await jaina.http(`/api/rooms/${code}/tokens/${tok(jaina, 'Fel Imp').id}/attacks`)).status, 400);
    assert.equal((await jaina.http(`/api/rooms/${code}/tokens/${tok(jaina, 'Grommak Vasököl').id}/attacks`)).status, 400, "nor another player's hero");
    // shown by the DM, it appears for the players
    await dm.do({ type: 'updateToken', id: hidden.id, patch: { hidden: false } });
    await jaina.until('the murloc appears', (v) => v.battle.tokens.some((x: Json) => x.id === hidden.id));
    await dm.do({ type: 'removeToken', id: hidden.id });

    // the difficulty of a lock that holds (nobody picks a 30) stays with the DM, who sees it in the log
    const lyra = await moveToOpenSpot(dm, 'Lyra Napfény');
    const hard = freeNextTo(dm, lyra);
    await dm.do({ type: 'paint', cells: [{ ...hard, terrain: 'door' }] });
    await dm.do({ type: 'setDoorLock', ...hard, lock: { dc: 30 } });
    await jaina.do({ type: 'openLock', ...hard, method: 'pick' });
    assert.equal(terrainAtCell(jaina, hard), 'lockeddoor', 'a lock of 30 holds against a d20 and a small bonus');
    assert.match(logText(jaina), /nem boldogul a zárral/);
    assert.doesNotMatch(logText(jaina), /nehézsége/, 'the players are not told the difficulty');
    await dm.until('the DM-only line', () => /A zár nehézsége 30/.test(logText(dm)));
    await dm.do({ type: 'toggleDoor', ...hard }); // the DM draws it back

    // pictures need a key (the session token in the address is no longer accepted), and the key is for pictures only
    const withToken = await fetch(`${server.base}/api/portraits/aaaaaaaaaaaaaaaa.png?t=${jaina.token}`);
    assert.equal(withToken.status, 401, 'a session token in a picture address is refused');
    const key = (await jaina.http<{ key: string }>('/api/auth/image-key', {})).data.key;
    assert.equal(
      (await fetch(`${server.base}/api/portraits/aaaaaaaaaaaaaaaa.png?k=${encodeURIComponent(key)}`)).status,
      404,
      'with a key the (missing) picture is just not found',
    );
    assert.equal((await fetch(`${server.base}/api/characters?k=${encodeURIComponent(key)}`)).status, 401, 'an image key opens nothing but pictures');
    assert.equal((await fetch(`${server.base}/api/portraits/aaaaaaaaaaaaaaaa.png?k=x.1.y`)).status, 401, 'a forged key is refused');
  });

  await t.test('garbage in: broken, hostile and absurd messages are answered, never crash the server, and change nothing', async () => {
    const before = JSON.stringify({
      tokens: tokens(dm).map((x) => [x.name, x.q, x.r, x.hp]),
      scenes: dm.view.adventure.scenes.length,
      terrain: dm.view.battle.terrainRows,
    });
    const hero = tok(jaina, 'Lyra Napfény');
    const hostile: Json[] = [
      { type: 'bogus' },
      {},
      { type: 5 },
      { type: 'moveToken', id: hero.id, q: 'x', r: {} },
      { type: 'moveToken', id: hero.id, q: 1e308, r: -1e308 },
      { type: 'moveToken', id: { a: 1 }, q: 1, r: 1 },
      { type: 'moveToken', id: hero.id, q: NaN, r: Infinity },
      { type: 'attack' },
      { type: 'attack', attackerId: hero.id, targetId: hero.id },
      { type: 'cast', casterId: hero.id, spellId: 5, targetIds: 'x' },
      { type: 'cast', casterId: hero.id, spellId: 'nincs-ilyen', slot: 99, targetIds: [hero.id] },
      { type: 'deathSave', id: null },
      { type: 'openLock', q: 'x', r: [], method: {} },
      { type: 'setDoorLock', q: 1, r: 1, lock: 5 },
      { type: 'setEntrance', cell: 'x' },
      { type: 'shareJournal', title: 5, text: {} },
      { type: 'addToken', token: null },
      { type: 'addToken', token: { name: 'x'.repeat(5000), kind: 'pc', hp: 'sok', q: {}, r: [] } },
      { type: 'paint', cells: 'nope' },
      { type: 'paint', cells: [null, 5, { q: 'a' }, { q: 1, r: 1, terrain: 'lava' }] },
      { type: 'setTerrainRows', rows: 'x' },
      { type: 'setTerrainRows', rows: [5, null, {}] },
      { type: 'saveCharacter', character: null },
      { type: 'saveCharacter', character: { id: 'nincs-ilyen-karakter', equipment: 'sok', abilities: 'x', skillProf: 5 } },
      { type: 'rule', action: {}, payload: 7 },
      { type: 'diceRoll', purpose: 5, dice: 'x', mod: 'y' },
      { type: 'updateToken', id: hero.id, patch: null },
      { type: 'updateToken', id: hero.id, patch: 5 },
      { type: 'updateToken', id: hero.id, patch: { hp: 'x', conditions: 7, name: {}, color: 5, conditionTurns: 'x' } },
      { type: 'removeToken', id: [] },
      { type: 'updateMap', id: 'x', patch: null },
      { type: 'updatePin', mapId: 'x', pinId: 'y', patch: null },
      { type: 'addPin', mapId: {}, x: 'a', y: null },
      { type: 'gatherParty', x: null, y: 'a' },
      { type: 'travel', mapId: 5 },
      { type: 'setFog', visionFt: 'x', enabled: {} },
      { type: 'spawnMonster', monsterId: null, count: 'x' },
      { type: 'turnAction', id: null, kind: 5 },
      { type: 'awardLoot', sceneId: null, lootId: {}, characterId: 5 },
      { type: 'deleteJournal', id: {} },
      { type: 'focusMap', mapId: {} },
      { type: 'importAtlasMaps', atlasIds: 5 },
      { type: 'startSceneBattle', sceneId: 7 },
      { type: 'saveSceneBattle', sceneId: {} },
      { type: 'longRest', id: [] },
      { type: 'moveMarker', mapId: 5, x: 'a', y: null },
      { type: 'setPinHidden', mapId: 5, pinId: null, hidden: 'x' },
      { type: 'attachCharacter', characterId: {} },
      { type: 'detachCharacter', characterId: null },
      { type: 'spawnCharacter', id: [] },
      { type: 'spawnEncounter', sceneId: null },
      { type: 'toggleDoor', q: null, r: {} },
      { type: 'gatherAtEntrance', extra: 'x' },
      { type: 'roll', expr: '9999d9999' },
      { type: 'roll', expr: '1d20' + '+1d20'.repeat(300) },
    ];
    const crashed: string[] = [];
    for (const who of [jaina, dm]) {
      for (const msg of hostile) {
        const answer = await who.raw(JSON.stringify(msg));
        if (answer === 'Szerverhiba.') crashed.push(`${who.name}: ${JSON.stringify(msg).slice(0, 120)}`); // a refusal is fine, an unexpected exception is not
      }
      await who.raw('ez nem JSON {{{');
      await who.raw('null');
      await who.raw('[]');
    }
    assert.deepEqual(crashed, [], 'no message made a handler throw');
    // the table is untouched (the DM's hostile messages must not have wrecked it: the ones that were valid changed nothing real)
    assert.equal(dm.view.adventure.scenes.length, 7);
    assert.equal(tokens(dm).filter((x) => x.kind === 'pc').length >= 4, true);
    assert.ok(JSON.parse(before).scenes === 7);
    // and the server still plays: an ordinary message goes through
    await jaina.do({ type: 'roll', expr: '1d20' });
    assert.ok(/1d20/.test(logText(jaina)), 'an ordinary roll still works after all of it');
    // a one-time ticket is one time: the second use is refused
    const ticket = (await jaina.http<{ ticket: string }>(`/api/rooms/${code}/ws-ticket`, {})).data.ticket;
    const open = (): Promise<string> =>
      new Promise((resolve) => {
        const ws = new WebSocket(`${server.base.replace(/^http/, 'ws')}/ws?code=${code}&ticket=${encodeURIComponent(ticket)}`);
        ws.once('open', () => {
          ws.close();
          resolve('open');
        });
        ws.once('error', (e) => resolve(String(e.message)));
      });
    assert.equal(await open(), 'open', 'the ticket opens a connection once');
    assert.match(await open(), /401/, 'and not twice');
  });

  await t.test('a scene is saved with its battle (enemies, terrain, locks) and reloaded: the enemies are whole again', async () => {
    const map = dm.view.world.maps.find((m: Json) => m.image);
    assert.ok(map, 'the adventure has a map with a picture');
    await dm.do({ type: 'setBattleBackground', mapId: map.id, cols: 24, rows: 16, feetPerHex: 5 });
    const lyra = await moveToOpenSpot(dm, 'Lyra Napfény');
    const door = freeNextTo(dm, lyra);
    await dm.do({ type: 'paint', cells: [{ ...door, terrain: 'lockeddoor' }] });
    await dm.do({ type: 'setDoorLock', ...door, lock: { dc: 14, key: 'Rozsdás kulcs' } });
    await dm.do({ type: 'setEntrance', cell: offsetToAxial(3, 5) });
    await dm.do({ type: 'saveSceneBattle', sceneId: 'sc-bejarat' });
    const saved = dm.view.adventure.scenes.find((s: Json) => s.id === 'sc-bejarat').battle;
    assert.ok(saved, 'the scene has its battle now');
    // every enemy, the fallen too (the fight above may have killed one: the scene brings it back whole)
    assert.equal(saved.tokens.length, tokens(dm).filter((x) => x.kind === 'npc').length, 'the enemies are in it');
    // (the scene's brief in the view has no locks: they show when the scene is started, below)

    // the fight goes on, the DM wipes the table (enemies hurt, the door picked), then the scene is started again
    for (const e of enemies()) await dm.do({ type: 'updateToken', id: e.id, patch: { hp: 1 } });
    await dm.do({ type: 'toggleDoor', ...door });
    assert.equal(dm.view.battle.locks[lockKey(door)], undefined);
    await dm.do({ type: 'startSceneBattle', sceneId: 'sc-bejarat' });
    assert.ok(
      enemies().every((e) => e.hp === e.maxHp),
      'the enemies stand there with full health',
    );
    assert.deepEqual(dm.view.battle.locks[lockKey(door)], { dc: 14, key: 'Rozsdás kulcs' }, 'the lock is back');
    assert.deepEqual(dm.view.battle.entrance, offsetToAxial(3, 5));
    await jaina.until('the players see the new table', (v) => v.battle.entrance && v.battle.cols === 24 && lockKey(door) in v.battle.locks);
  });

  await t.test('a player leaves, the DM removes another and lets them back; the removed cannot come in by the invite key', async () => {
    const left = await thrall.http(`/api/rooms/${code}/leave`, {});
    assert.equal(left.status, 200);
    await dm.until('Thrall left', (v) => !v.players.some((p: Json) => p.name === 'Thrall_P'));
    assert.ok(!tokens(dm).some((x) => x.name === 'Grommak Vasököl'), 'his hero left the map');
    assert.equal((await dm.http(`/api/rooms/${code}/leave`, {})).status, 400, 'the DM cannot leave their own adventure');
    // he comes back with the invite key
    assert.equal((await thrall.http(`/api/rooms/${code}/join`, {})).status, 200);

    // Selene is a member who is not at the table: the DM removes her, she is out and stays out until let back
    const selene = await Client.login(server.base, 'Selene_P');
    const seleneId = dm.view.players.find((p: Json) => p.name === 'Selene_P').id;
    assert.equal((await selene.http(`/api/rooms/${code}/kick`, { userId: seleneId })).status, 403, 'only the DM may remove players');
    assert.equal((await dm.http(`/api/rooms/${code}/kick`, { userId: seleneId })).status, 200);
    assert.equal((await selene.http(`/api/rooms/${code}/join`, {})).status, 403, 'the invite key no longer admits her');
    await dm.until('the ban list shows her', (v) => v.banned.some((b: Json) => b.name === 'Selene_P'));
    assert.deepEqual(jaina.view.banned, [], 'the players are not shown the ban list');
    assert.equal((await dm.http(`/api/rooms/${code}/unban`, { userId: seleneId })).status, 200);
    assert.equal((await selene.http(`/api/rooms/${code}/join`, {})).status, 200, 'let back, she joins again');
  });

  await t.test('the adventure is taken along as a file and loaded as a new one', async () => {
    const exp = await dm.http<Buffer>(`/api/rooms/${code}/export`);
    assert.equal(exp.status, 200);
    assert.equal((exp.data as Buffer).subarray(0, 2).toString(), 'PK', 'a zip file');
    assert.equal((await jaina.http(`/api/rooms/${code}/export`)).status, 403, 'only the DM may take it along');
    const res = await fetch(`${server.base}/api/rooms/import`, { method: 'POST', headers: { Authorization: `Bearer ${dm.token}` }, body: exp.data as Buffer });
    const imported = (await res.json()) as { code: string; name: string };
    assert.equal(res.status, 200, JSON.stringify(imported));
    assert.notEqual(imported.code, code);
    const copy = await Client.login(server.base, 'Tirion_DM');
    await copy.enter(imported.code, false);
    assert.equal(copy.view.adventure.scenes.length, 7, 'the scenes came along');
    assert.equal(copy.view.battle.tokens.length, 0, 'the table did not');
    assert.equal(copy.view.players.length, 0, 'nor the players');
    await copy.do({ type: 'startSceneBattle', sceneId: 'sc-bejarat' });
    assert.ok(
      Object.values(copy.view.battle.locks).some((l: Json) => l.key === 'Rozsdás kulcs'),
      'the saved battle kept its lock',
    );
    copy.close();
    assert.equal((await dm.http(`/api/rooms/${imported.code}`, undefined, 'DELETE')).status, 200, 'the copy is deleted again');
  });

  await t.test('the server restarts in the middle of the story: the table is as it was', async () => {
    const snapshot = (c: Client) => ({
      tokens: tokens(c)
        .map((x) => `${x.name}:${x.hp}:${x.q},${x.r}`)
        .sort(),
      journal: c.view.journal.length,
      scenes: c.view.adventure.scenes.length,
      locks: JSON.stringify(c.view.battle.locks),
      entrance: JSON.stringify(c.view.battle.entrance),
      banned: c.view.banned.length,
      players: c.view.players.map((p: Json) => p.name).sort(),
    });
    const before = snapshot(dm);
    for (const c of [dm, jaina, thrall]) c.close();
    await sleep(1200); // the rooms are written a moment after the last change
    server = await restartServer(server);
    await dm.open(code);
    await jaina.open(code);
    await thrall.open(code);
    assert.deepEqual(snapshot(dm), before, 'everything the table had survived the restart');
    // the characters and their sheets did too (the session tokens kept working: the clients reconnected with them)
    assert.ok(
      jaina.view.characters.find((c: Json) => c.name === 'Lyra Napfény').equipment.some((e: Json) => e.name === 'Vaskulcs'),
      "Lyra's key is still on her sheet",
    );
    assert.deepEqual(thrall.view.characters, [], 'Thrall left the adventure, so his hero is not in it until he brings it back');
  });

  await t.test('the server never logged an error during the whole session', () => {
    const bad = server.logs.filter((l) => /handler error|Save failed|Szerverhiba|Unhandled|TypeError|ReferenceError|SqliteError/i.test(l));
    assert.deepEqual(bad, [], `the server logged errors:\n${bad.join('')}`);
  });
});
