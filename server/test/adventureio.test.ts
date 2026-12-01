import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { defaultRulesetId, mergeCatalogs, modules, sanitizeMonsterDef, validateModule, type AtlasMap } from '@rpg/shared';
import { uploadsDir } from '../src/images';
import { AdventureFileError, exportAdventure, importAdventure, presetFor, readAdventureFile } from '../src/adventure-io';
import { type Actor, addMap, addPlayer, createRoom, getCatalog, handleMessage, leaveRoom, setAtlas, setCatalog } from '../src/rooms';

const dm: Actor = { role: 'dm', playerId: null };
const tmp = () => mkdtempSync(path.join(tmpdir(), 'hexa-adv-'));

function png(w = 64, h = 48): Uint8Array {
  const b = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return new Uint8Array(b);
}
const json = (v: unknown) => strToU8(JSON.stringify(v));
const zip = (files: Record<string, unknown>) => {
  const z: Zippable = {};
  for (const [n, v] of Object.entries(files)) z[n] = v instanceof Uint8Array ? v : json(v);
  return zipSync(z);
};

/** An adventure with two maps (one with a picture), scenes with a saved battle on that map, loot already awarded, pins, a journal, a player and a hero. */
function authored(dir: string) {
  const room = createRoom('EXPORT01', 'A Hollófa-erdő', 'dnd5e-wow', 'u-dm');
  const file = 'aaaaaaaaaaaaaaaa.png';
  writeFileSync(path.join(uploadsDir(dir, room.code), file), png());
  const map = addMap(room, 'Az erdő', file);
  const plain = addMap(room, 'Üres térkép', null);
  handleMessage(room, dm, { type: 'updateMap', id: map.id, patch: { shared: true } });
  handleMessage(room, dm, {
    type: 'saveAdventure',
    adventure: {
      title: 'Hollófa',
      backstory: 'Egy sötét erdő.',
      currentSceneId: 's1',
      scenes: [
        {
          id: 's1',
          title: 'A tisztás',
          story: 'titok',
          readAloud: 'Felolvasható',
          hints: [{ id: 'h1', text: 'Nyom', revealed: true }],
          encounters: [{ monsterId: 'x', count: 2, hidden: false }],
          loot: [{ id: 'l1', name: 'Kard', qty: 1, kind: 'item', ac: 0, dexCap: null, note: '', awardedTo: 'char-1' }],
          done: true,
          at: null,
          battle: {
            mapId: map.id,
            atlas: false,
            opacity: 1,
            cols: 8,
            rows: 6,
            feetPerHex: 5,
            terrain: ['#######', '#'],
            tokens: [{ monsterId: null, name: 'Farkas', hp: 11, maxHp: 11, ac: 13, speed: 40, initBonus: 2, color: '#aa0000', hidden: false, q: 3, r: 2 }],
            party: { q: 1, r: 1 },
          },
        },
        { id: 's2', title: 'A barlang', story: '', readAloud: '', hints: [], encounters: [], loot: [], done: false },
      ],
    } as never,
  });
  handleMessage(room, dm, { type: 'addPin', mapId: map.id, x: 0.25, y: 0.75, kind: 'dungeon' });
  const pin = map.pins[0];
  handleMessage(room, dm, {
    type: 'updatePin',
    mapId: map.id,
    pinId: pin.id,
    patch: { title: 'Barlang', note: 'DM jegyzet', publicNote: 'Nyilvános', revealed: true, sceneId: 's2' },
  });
  handleMessage(room, dm, { type: 'shareJournal', title: 'Üdvözlet', text: 'Jó utat!' });
  room.journal[0].t = 1_700_000_000_000;
  handleMessage(room, dm, { type: 'focusMap', mapId: map.id });
  // the people and the table: they must not travel
  addPlayer(room, 'Játékos', 'u-player');
  room.attached['u-player'] = ['char-1'];
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Hős', kind: 'pc', ownerId: 'u-player', hp: 10, maxHp: 10, ac: 12, speed: 30, q: 1, r: 1 } });
  return { room, map, plain, file };
}

test("export and import: the DM's work travels (scenes, maps, pictures, pins, journal), the table and the people do not", () => {
  const dir = tmp();
  try {
    const { room, map, file } = authored(dir);
    const parsed = readAdventureFile(exportAdventure(room, dir));
    assert.equal(parsed.maps.length, 2);
    assert.deepEqual([...parsed.images.keys()], [`images/${file}`]);

    const { room: copy, notes } = importAdventure(parsed, 'IMPORT01', 'u-new', dir);
    // the scene's encounter names a monster the test catalog does not have: that is told (and nothing else)
    assert.deepEqual(notes, ['Nem találtam meg a bestiaryban: x (a jelenet indításakor hiányozni fog).']);
    assert.equal(copy.ownerUserId, 'u-new', 'the importer is the DM');
    assert.equal(copy.name, 'A Hollófa-erdő');
    assert.equal(copy.rulesetId, room.rulesetId);
    assert.deepEqual(copy.players, {}, 'no players');
    assert.deepEqual(copy.attached, {});
    assert.equal(copy.battle.tokens.length, 0, 'no tokens on the table');
    assert.deepEqual(copy.log, [], 'the replay leaves no log');
    assert.notEqual(copy.code, room.code);

    // the maps: a new id, a new picture file of the server's own naming, the sharing and the focus
    const [m1, m2] = copy.world.maps;
    assert.equal(m1.name, 'Az erdő');
    assert.notEqual(m1.id, map.id);
    assert.match(m1.file!, /^[a-f0-9]{16}\.png$/);
    assert.notEqual(m1.file, file);
    assert.ok(existsSync(path.join(uploadsDir(dir, 'IMPORT01'), m1.file!)));
    assert.equal(m1.shared, true);
    assert.equal(m2.file, null);
    assert.equal(copy.world.focusMapId, m1.id);

    // the pin, with its link to a scene
    assert.deepEqual(
      { ...m1.pins[0], id: '' },
      { id: '', x: 0.25, y: 0.75, kind: 'dungeon', title: 'Barlang', note: 'DM jegyzet', publicNote: 'Nyilvános', revealed: true, sceneId: 's2' },
    );

    // the scenes: the saved battle follows the new map id, the awarded loot is free again, the rest is as written
    assert.equal(copy.adventure.title, 'Hollófa');
    assert.deepEqual(
      copy.adventure.scenes.map((s) => s.id),
      ['s1', 's2'],
    );
    const s1 = copy.adventure.scenes[0];
    assert.equal(s1.battle?.mapId, m1.id);
    assert.equal(s1.battle?.tokens[0].name, 'Farkas');
    assert.equal(s1.loot[0].awardedTo, null);
    assert.equal(s1.hints[0].revealed, true);
    assert.equal(s1.done, true);
    assert.equal(copy.adventure.currentSceneId, 's1');
    assert.equal(room.adventure.scenes[0].loot[0].awardedTo, 'char-1', 'the original is untouched');

    // the journal keeps its time
    assert.deepEqual(
      copy.journal.map((e) => [e.title, e.text, e.t]),
      [['Üdvözlet', 'Jó utat!', 1_700_000_000_000]],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an adventure with an atlas map: linked when the world has it, left out with a note when it does not', () => {
  const dir = tmp();
  try {
    const am = (id: string): AtlasMap => ({
      id,
      name: 'Atlasz-térkép',
      parentId: null,
      kind: 'free',
      description: '',
      file: 'bbbbbbbbbbbbbbbb.png',
      pins: [],
      battle: null,
    });
    setAtlas(() => [am('at1')]);
    const room = createRoom('ATLAS001', 'Atlaszos', 'dnd5e-wow', 'u-dm');
    handleMessage(room, dm, { type: 'importAtlasMaps', atlasIds: ['at1'] });
    handleMessage(room, dm, {
      type: 'saveAdventure',
      adventure: {
        title: 'T',
        backstory: '',
        currentSceneId: null,
        scenes: [
          {
            id: 's1',
            title: 'Pálya',
            story: '',
            readAloud: '',
            hints: [],
            encounters: [],
            loot: [],
            done: false,
            battle: { mapId: 'at1', atlas: true, opacity: 1, cols: 6, rows: 6, feetPerHex: 5, terrain: [], tokens: [], party: null },
          },
        ],
      } as never,
    });
    const parsed = readAdventureFile(exportAdventure(room, dir));
    assert.equal(parsed.maps[0].atlasId, 'at1');
    assert.equal(parsed.images.size, 0, 'the atlas picture is not copied: it belongs to the world');

    const same = importAdventure(parsed, 'ATLAS002', 'u2', dir);
    assert.equal(same.room.world.maps[0].atlasId, 'at1');
    assert.equal(same.room.adventure.scenes[0].battle?.mapId, 'at1');
    assert.deepEqual(same.notes, []);

    setAtlas(() => []); // another server: that world has no such map
    const other = importAdventure(parsed, 'ATLAS003', 'u3', dir);
    assert.equal(other.room.world.maps.length, 0);
    assert.equal(other.room.adventure.scenes[0].battle, undefined);
    assert.equal(other.notes.length, 2, 'both losses are told: the map and the battle');
  } finally {
    setAtlas(() => []);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a ruleset the server does not have is refused; an unknown world falls back with a note', () => {
  const dir = tmp();
  try {
    const { room } = authored(dir);
    const parsed = readAdventureFile(exportAdventure(room, dir));
    assert.throws(
      () => importAdventure({ ...parsed, rulesetId: 'shadowrun-x', rules: 'shadowrun' }, 'RULE0001', 'u', dir),
      (e: AdventureFileError) => e.status === 409 && /shadowrun-x/.test(e.message),
    );
    const r = importAdventure({ ...parsed, worldId: 'nincs-ilyen-vilag' }, 'RULE0002', 'u', dir);
    assert.ok(r.notes.some((n) => /nincs-ilyen-vilag/.test(n)));
    assert.equal(r.room.worldId, 'azeroth');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const adventureDoc = (extra: object = {}) => ({
  format: 1,
  kind: 'adventure',
  name: 'T',
  rulesetId: 'dnd5e-wow',
  adventure: {},
  maps: [],
  journal: [],
  ...extra,
});
const refuses = (files: Record<string, unknown>, match: RegExp, label: string) =>
  assert.throws(
    () => readAdventureFile(zip(files)),
    (e: unknown) => e instanceof AdventureFileError && match.test(e.message),
    label,
  );

test('a malicious or broken adventure file is refused', () => {
  const ok = { 'adventure.json': adventureDoc() };
  assert.doesNotThrow(() => readAdventureFile(zip(ok)));
  refuses({ ...ok, '../evil.json': {} }, /nem engedélyezett/, 'traversal');
  refuses({ ...ok, 'images/x.svg': strToU8('<svg onload="alert(1)"/>') }, /nem engedélyezett/, 'svg');
  refuses({ ...ok, 'images/../a.png': png() }, /nem engedélyezett/, 'traversal in images');
  refuses({ ...ok, 'images/foo.png': png() }, /nem engedélyezett/, 'a picture name that is not one the server made');
  refuses({ ...ok, 'engine.ts': strToU8('process.exit(1)') }, /nem engedélyezett/, 'code');
  refuses({}, /Hiányzik/, 'no adventure.json');
  refuses({ 'adventure.json': strToU8('{ nem json') }, /JSON/, 'broken json');
  refuses({ 'adventure.json': adventureDoc({ kind: 'world' }) }, /nem kaland-fájl/, 'a data pack is not an adventure');
  refuses({ 'adventure.json': adventureDoc({ format: 9 }) }, /formátum/, 'unknown format');
  refuses({ 'adventure.json': adventureDoc({ rulesetId: '' }) }, /szabálykönyv/, 'no ruleset');
  refuses(
    {
      'adventure.json': adventureDoc({
        maps: [
          { id: 'a', name: 'A' },
          { id: 'a', name: 'B' },
        ],
      }),
    },
    /kétszer/,
    'duplicate map id',
  );
  refuses({ 'adventure.json': adventureDoc({ maps: [{ id: 'a/b', name: 'A' }] }) }, /azonosító/, 'bad map id');
  refuses(
    { 'adventure.json': adventureDoc({ maps: [{ id: 'a', name: 'A', image: 'aaaaaaaaaaaaaaaa.png' }] }) },
    /nincs a fájlban/,
    'a picture that is not in the file',
  );
  refuses(
    {
      'adventure.json': adventureDoc({ maps: [{ id: 'a', name: 'A', image: 'aaaaaaaaaaaaaaaa.png' }] }),
      'images/aaaaaaaaaaaaaaaa.png': strToU8('<html>nem kép</html>'),
    },
    /PNG, JPG/,
    'not a picture',
  );
  refuses(
    { 'adventure.json': adventureDoc({ maps: [{ id: 'a', name: 'A', image: 'aaaaaaaaaaaaaaaa.png' }] }), 'images/aaaaaaaaaaaaaaaa.png': png(30000, 30000) },
    /túl nagy/,
    'a picture too big in pixels',
  );
  refuses({ 'adventure.json': adventureDoc({ maps: Array.from({ length: 13 }, (_, i) => ({ id: `m${i}`, name: 'M' })) }) }, /Legfeljebb 12/, 'too many maps');
  assert.throws(
    () => readAdventureFile(new Uint8Array(500)),
    (e: unknown) => e instanceof AdventureFileError && /nem zip/.test(e.message),
  );
  const big = zipSync({ 'adventure.json': json(adventureDoc()), 'images/aaaaaaaaaaaaaaaa.png': [new Uint8Array(17 * 1024 * 1024), { level: 1 }] });
  assert.throws(
    () => readAdventureFile(big),
    (e: unknown) => e instanceof AdventureFileError && /túl nagy/.test(e.message),
    'a bomb',
  );
});

test('an import that fails half way leaves no picture behind', () => {
  const dir = tmp();
  try {
    const { room } = authored(dir);
    const parsed = readAdventureFile(exportAdventure(room, dir));
    // a map with an atlas link that makes the replay throw after the picture of the first map was written
    parsed.maps.push({ id: 'zz', name: 'Rossz', shared: false, image: null, atlasId: null, pins: [{ x: 'nem szám', y: 0.5 }] });
    parsed.maps.push(...Array.from({ length: 11 }, (_, i) => ({ id: `q${i}`, name: 'Q', shared: false, image: null, atlasId: null, pins: [] }))); // more than the 12 an adventure may hold
    assert.throws(() => importAdventure(parsed, 'FAIL0001', 'u', dir), AdventureFileError);
    const left = existsSync(uploadsDir(dir, 'FAIL0001')) ? readdirSync(uploadsDir(dir, 'FAIL0001')) : [];
    assert.deepEqual(left, [], 'the picture that was already written is gone');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("leaving an adventure: the player's characters and tokens go, the DM cannot leave, the invite key lets them back", () => {
  const room = createRoom('LEAVE001', 'Kilépés', 'dnd5e-wow', 'u-dm');
  addPlayer(room, 'Játékos', 'u-p1');
  addPlayer(room, 'Másik', 'u-p2');
  room.attached['u-p1'] = ['c1'];
  for (const [name, owner, characterId] of [
    ['Hős 1', 'u-p1', 'c1'],
    ['Kísérő', 'u-p1', undefined],
    ['Hős 2', 'u-p2', 'c2'],
  ] as const)
    handleMessage(room, dm, {
      type: 'addToken',
      token: { name, kind: 'pc', ownerId: owner, ...(characterId ? { characterId } : {}), hp: 10, maxHp: 10, ac: 10, speed: 30, q: 1, r: 1 },
    });
  assert.equal(room.battle.tokens.length, 3);

  assert.throws(() => leaveRoom(room, 'u-dm'), /gazdája nem léphet ki/);
  assert.throws(() => leaveRoom(room, 'u-idegen'), /Nem vagy tagja/);
  leaveRoom(room, 'u-p1');
  assert.deepEqual(Object.keys(room.players), ['u-p2']);
  assert.equal(room.attached['u-p1'], undefined);
  assert.deepEqual(
    room.battle.tokens.map((t) => t.name),
    ['Hős 2'],
    "only the other player's hero stays",
  );
  assert.match(room.log.at(-1)!.text, /Játékos kilépett/);
  assert.throws(() => leaveRoom(room, 'u-p1'), /Nem vagy tagja/, 'twice is no use');
  addPlayer(room, 'Játékos', 'u-p1'); // the invite key admits again
  assert.ok(room.players['u-p1']);
});

test("leaving during combat on one's own turn passes the turn on", () => {
  const room = createRoom('LEAVE002', 'Harc', 'dnd5e-wow', 'u-dm');
  addPlayer(room, 'Játékos', 'u-p1');
  for (const [name, owner, kind, init] of [
    ['Hős', 'u-p1', 'pc', 15],
    ['Ork', null, 'npc', 5],
  ] as const)
    handleMessage(room, dm, { type: 'addToken', token: { name, kind, ownerId: owner, hp: 10, maxHp: 10, ac: 10, speed: 30, initiative: init, q: 2, r: 2 } });
  handleMessage(room, dm, { type: 'startCombat' });
  const hero = room.battle.tokens.find((t) => t.name === 'Hős')!;
  assert.equal(room.battle.combat.turnTokenId, hero.id, 'the hero is first');
  leaveRoom(room, 'u-p1');
  assert.equal(room.battle.combat.turnTokenId, room.battle.tokens[0].id, 'the turn moved to the ork');
});

// A file made on a server with the imported books, opened on a bare framework server (no "dnd5e-wow" preset, the monsters come from a pack).

test('a file whose rule book this server lacks is played with the rule book of the same system, with a note; a system it has nothing of is refused', () => {
  const dir = tmp();
  try {
    const { room } = authored(dir);
    const parsed = readAdventureFile(exportAdventure(room, dir));
    assert.equal(parsed.rules, 'dnd5e', 'the file names its rule system');
    // the preset is gone, the system is not
    const r = importAdventure({ ...parsed, rulesetId: 'dnd5e-gone' }, 'FALL0001', 'u', dir);
    assert.equal(r.room.rulesetId, defaultRulesetId());
    assert.ok(r.notes.some((n) => /dnd5e-gone/.test(n) && /ugyanaz a szabályrendszer/.test(n)));
    // an older file does not say: the first word of the preset id does
    const old = importAdventure({ ...parsed, rulesetId: 'dnd5e-gone', rules: null }, 'FALL0002', 'u', dir);
    assert.equal(old.room.rulesetId, defaultRulesetId());
    assert.equal(presetFor({ rulesetId: 'dnd5e-wow', rules: null })?.fallback, false, 'a preset the server has is used as it is');
    // a system with no preset here at all
    for (const rules of [null, 'shadowrun']) {
      assert.throws(
        () => importAdventure({ ...parsed, rulesetId: 'shadowrun-x', rules }, 'FALL0003', 'u', dir),
        (e: AdventureFileError) => e.status === 409 && /shadowrun-x/.test(e.message) && /azonos szabályrendszerű/.test(e.message),
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the monsters of a file are found again by name when the bestiary here has them under other ids (a pack)', () => {
  const dir = tmp();
  const prev = getCatalog();
  try {
    const mon = (id: string, name: string) => ({ ...sanitizeMonsterDef({ name, source: 'WoW', cr: '1/4', hp: 9, ac: 11 }, null, () => 'x'), id });
    setCatalog(
      mergeCatalogs(prev, {
        monsters: [mon('pk-wow-fel-imp', 'Fel Imp'), mon('pk-wow-murloc-forager', 'Murloc Forager'), mon('pk-wow-sneed-s-shredder', "Sneed's Shredder")],
      }),
    );
    const room = createRoom('MONS0001', 'T', 'dnd5e-wow', 'u-dm');
    const map = addMap(room, 'Pálya', null);
    handleMessage(room, dm, {
      type: 'saveAdventure',
      adventure: {
        title: 'T',
        backstory: '',
        currentSceneId: null,
        scenes: [
          {
            id: 's1',
            title: 'Harc',
            story: '',
            readAloud: '',
            hints: [],
            encounters: [
              { monsterId: 'fel-imp', count: 1, hidden: false },
              { monsterId: 'wc5e-murloc-forager', count: 2, hidden: false },
              { monsterId: 'sneed-s-shredder|wow', count: 1, hidden: false },
              { monsterId: 'pk-wow-fel-imp', count: 1, hidden: false }, // already right
              { monsterId: 'unknown-thing', count: 1, hidden: false },
            ],
            loot: [],
            done: false,
            battle: {
              mapId: map.id,
              atlas: false,
              opacity: 1,
              cols: 6,
              rows: 6,
              feetPerHex: 5,
              terrain: [],
              tokens: [
                { monsterId: 'fel-imp', name: 'Fel Imp', hp: 21, maxHp: 21, ac: 13, speed: 30, initBonus: 2, color: '#aa0000', hidden: false, q: 2, r: 2 },
                { monsterId: null, name: 'Kézzel rakott', hp: 5, maxHp: 5, ac: 10, speed: 30, initBonus: 0, color: '#aa0000', hidden: false, q: 3, r: 2 },
              ],
              party: null,
            },
          },
        ],
      } as never,
    });
    const parsed = readAdventureFile(exportAdventure(room, dir));
    const { room: made, notes } = importAdventure(parsed, 'MONS0002', 'u', dir);
    const scene = made.adventure.scenes[0];
    assert.deepEqual(
      scene.encounters.map((e) => e.monsterId),
      ['pk-wow-fel-imp', 'pk-wow-murloc-forager', 'pk-wow-sneed-s-shredder', 'pk-wow-fel-imp', 'unknown-thing'],
    );
    assert.deepEqual(
      scene.battle?.tokens.map((t) => t.monsterId),
      ['pk-wow-fel-imp', null],
    );
    assert.ok(
      notes.some((n) => /4 szörny-hivatkozás/.test(n)),
      notes.join(' | '),
    );
    assert.ok(notes.some((n) => /unknown-thing/.test(n) && /Nem találtam meg/.test(n)));
  } finally {
    setCatalog(prev);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the atlas maps of a file are found in an installed world by the key they were packed with, and the adventure is made in that world', () => {
  const dir = tmp();
  try {
    const atlasMap = (id: string, packKey?: string): AtlasMap => ({
      id,
      name: 'Halottbánya',
      parentId: null,
      kind: 'free',
      description: '',
      file: 'bbbbbbbbbbbbbbbb.png',
      pins: [],
      battle: null,
      ...(packKey ? { packKey } : {}),
    });
    setAtlas(() => [atlasMap('old-at1')]);
    const room = createRoom('PACKW001', 'Atlaszos', 'dnd5e-wow', 'u-dm');
    handleMessage(room, dm, { type: 'importAtlasMaps', atlasIds: ['old-at1'] });
    handleMessage(room, dm, {
      type: 'saveAdventure',
      adventure: {
        title: 'T',
        backstory: '',
        currentSceneId: null,
        scenes: [
          {
            id: 's1',
            title: 'Pálya',
            story: '',
            readAloud: '',
            hints: [],
            encounters: [],
            loot: [],
            done: false,
            atlasMapId: 'old-at1',
            battle: { mapId: 'old-at1', atlas: true, opacity: 1, cols: 6, rows: 6, feetPerHex: 5, terrain: [], tokens: [], party: null },
          },
        ],
      } as never,
    });
    const parsed = { ...readAdventureFile(exportAdventure(room, dir)), worldId: 'gone-world' };

    // another server: the world pack made from that atlas holds the same map, with a new id and the old one as its key
    modules.register({ kind: 'world', id: 'pack-world', name: 'A csomag világa', description: '', rules: ['dnd5e'] } as never);
    setAtlas((w) => (w === 'pack-world' ? [atlasMap('new-1', 'old-at1')] : []));
    const r = importAdventure(parsed, 'PACKW002', 'u', dir);
    assert.equal(r.room.worldId, 'pack-world');
    assert.equal(r.room.world.maps[0].atlasId, 'new-1', 'the map of the world, not the old id');
    assert.equal(r.room.adventure.scenes[0].battle?.mapId, 'new-1');
    assert.equal(r.room.adventure.scenes[0].atlasMapId, 'new-1');
    assert.ok(
      r.notes.some((n) => /gone-world/.test(n) && /A csomag világa/.test(n)),
      r.notes.join(' | '),
    );

    // no world has it: the old behaviour (fallback world, the links left out)
    setAtlas(() => []);
    const none = importAdventure(parsed, 'PACKW003', 'u', dir);
    assert.notEqual(none.room.worldId, 'pack-world');
    assert.equal(none.room.world.maps.length, 0);
    assert.equal(none.room.adventure.scenes[0].battle, undefined);
  } finally {
    setAtlas(() => []);
    modules.remove('world', 'pack-world');
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a world pack that stands for the world of another server (its alias) is the world of a file made there; a note says so, and no map link is claimed lost', () => {
  const dir = tmp();
  try {
    const { room } = authored(dir);
    const parsed = { ...readAdventureFile(exportAdventure(room, dir)), worldId: 'azeroth-elsewhere' };
    modules.register({ kind: 'world', id: 'copy-world', name: 'A mása', description: '', rules: ['dnd5e'], aliases: ['azeroth-elsewhere'] } as never);
    const r = importAdventure(parsed, 'ALIAS001', 'u', dir);
    assert.equal(r.room.worldId, 'copy-world');
    assert.ok(r.notes.some((n) => /azeroth-elsewhere/.test(n) && /A mása/.test(n) && /mása/.test(n)));
    // a world that does not play with the file's rule system is not taken for it
    modules.remove('world', 'copy-world');
    modules.register({
      kind: 'world',
      id: 'other-world',
      name: 'Más rendszeré',
      description: '',
      rules: ['dicepool'],
      aliases: ['azeroth-elsewhere'],
    } as never);
    const no = importAdventure(parsed, 'ALIAS002', 'u', dir);
    assert.notEqual(no.room.worldId, 'other-world');
    assert.ok(
      no.notes.some((n) => /azeroth-elsewhere/.test(n) && /alapvilága lett/.test(n) && !/térkép-hivatkozások kimaradtak/.test(n)),
      'no map was linked, so none is said to be lost',
    );
  } finally {
    modules.remove('world', 'copy-world');
    modules.remove('world', 'other-world');
    rmSync(dir, { recursive: true, force: true });
  }
});

test('presetFor: a file of "dnd5e-wow" lands in the open twin "dnd5e-wow-open" when it has packs to play with, else in the default preset', () => {
  modules.register(
    validateModule({ kind: 'preset', id: 'dnd5e-wow-open', name: 'WoW', rules: 'dnd5e', world: null, lexicons: [], packPrefix: 'wow-', sharePacks: true }),
  );
  try {
    assert.equal(presetFor({ rulesetId: 'dnd5e-gone', rules: 'dnd5e' })?.id, defaultRulesetId());
    // the preset the file names is not here (a bare framework) and the twin has no pack yet: the default one
    const ask = { rulesetId: 'dnd5e-wow', rules: 'dnd5e' };
    const before = presetFor(ask);
    assert.equal(before?.fallback, false, 'in the full profile the preset itself is there');
    modules.remove('preset', 'dnd5e-wow'); // the bare framework has no such preset
    assert.equal(presetFor(ask)?.id, defaultRulesetId(), 'no WoW pack installed: nothing to play the WoW tables with');
    modules.registerPack(validateModule({ kind: 'lexicon', id: 'wow-dnd-5e-rules', name: 'w', source: 'WoW5e', provides: ['monsters'], rules: ['dnd5e'] }));
    assert.deepEqual(presetFor(ask), { id: 'dnd5e-wow-open', fallback: true });
  } finally {
    modules.remove('lexicon', 'wow-dnd-5e-rules');
    modules.remove('preset', 'dnd5e-wow-open');
  }
});
