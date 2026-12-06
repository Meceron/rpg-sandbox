// Demo data: accounts, characters, a multi-scene adventure with maps, pins, a battle map and a journal.
// It talks to a RUNNING server over HTTP/WebSocket (like a real DM and real players would), so it is safe to run next to it:
//   docker compose exec server npm run seed:demo -w server
//   BASE=http://localhost:5173 npm run seed:demo -w server        (from the host, through the dev proxy)
//   ... -- --update   rewrites the adventure module (scenes, hints, loot) and the maps from content.ts; everything else is kept
// Maps: the official WoW book maps are used when `npm run import:maps -w server` has downloaded them, otherwise generated stand-ins.
// The demo accounts share ONE well-known password (DEMO_PASSWORD, default User1234): use this on a local/dev server only.
// Running it again is safe: existing accounts, characters and the adventure are reused and not duplicated.
import { existsSync, readFileSync } from 'node:fs';
import WebSocket from 'ws';
import { distance, fractionToCell, inBounds, offsetToAxial, parseTerrainRows, terrainAt, type ItemDef, type MonsterDef } from '@rpg/shared';
import { seedPortraits } from './portraits';
import { ADVENTURE_NAME, BACKSTORY, DEADMINES_ENTRANCE, DEMO_USERS, HANDOUT, LEVEL, MAPS, PARTY, SCENES, XP, type CharacterSpec } from './content';
import { deadminesMap, elwynnMap, kingdomsMap } from './maps';
import { DEADMINES_GRID, DEADMINES_TERRAIN } from './deadmines-terrain';
import { WOW_MAPS, cachedMapPath } from '../import/maps';
import { setRole } from '../roles';
import { seedAtlas } from './atlas';

const BASE = (process.env.BASE ?? 'http://localhost:3001').replace(/\/$/, '');
const PASSWORD = process.env.DEMO_PASSWORD ?? 'User1234';
/** Earlier demo passwords: an account that still has one gets the current password (through the password change API). */
const LEGACY_PASSWORDS = ['Demo-jelszo-2026'];
const RULESET = 'dnd5e-wow';
const UPDATE = process.argv.includes('--update');
const EDITOR = 'Atlasz_Szerkeszto';
const DATA_DIR = process.env.DATA_DIR ?? '/data';
const enc = encodeURIComponent;

async function http<T = any>(
  url: string,
  token: string | null,
  body?: unknown,
  method = body !== undefined ? 'POST' : 'GET',
): Promise<{ status: number; data: T }> {
  const res = await fetch(BASE + url, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as T };
}

const must = async <T = any>(label: string, p: Promise<{ status: number; data: T }>): Promise<T> => {
  const r = await p;
  if (r.status >= 400) throw new Error(`${label}: HTTP ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};

/** One WebSocket session. send() resolves when the server answered with the new state (and throws on a rejected action). */
class Conn {
  view: any;
  private waiter: (() => void) | null = null;
  private error: string | null = null;

  private constructor(private ws: WebSocket) {}

  static async open(code: string, token: string): Promise<Conn> {
    // the WebSocket takes a one-time ticket (the session token never goes into an address)
    const res = await fetch(`${BASE}/api/rooms/${code}/ws-ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const ticket = ((await res.json()) as { ticket?: string }).ticket;
    if (!res.ok || !ticket) throw new Error(`ws-jegy (${code}): ${res.status}`);
    const ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/ws?code=${code}&ticket=${encodeURIComponent(ticket)}`);
    const c = new Conn(ws);
    const first = new Promise<void>((resolve, reject) => {
      c.waiter = resolve;
      ws.on('error', reject);
      setTimeout(() => reject(new Error('WebSocket timeout')), 8000);
    });
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      if (m.type === 'error') c.error = m.message;
      else if (m.type === 'state') {
        c.view = m.view;
        const w = c.waiter;
        c.waiter = null;
        w?.();
      }
    });
    await first;
    return c;
  }

  /** The server limits a connection to ~20 messages a second after a burst of 40: the seed sends slower than that. */
  private lastSent = 0;

  async send(msg: object): Promise<void> {
    const wait = this.lastSent + 60 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastSent = Date.now();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout: ${JSON.stringify(msg).slice(0, 80)}`)), 8000);
      this.error = null;
      this.waiter = () => {
        clearTimeout(timer);
        if (this.error) reject(new Error(`${(msg as { type: string }).type}: ${this.error}`));
        else resolve();
      };
      this.ws.send(JSON.stringify(msg));
    });
  }

  close(): void {
    this.ws.close();
  }
}

const rid = () => Math.random().toString(36).slice(2, 8);

async function ensureUser(name: string): Promise<string> {
  const login = await http('/api/auth/login', null, { username: name, password: PASSWORD });
  if (login.status === 200) return login.data.token;
  if (login.status === 401) {
    for (const old of LEGACY_PASSWORDS) {
      const was = await http('/api/auth/login', null, { username: name, password: old });
      if (was.status !== 200) continue;
      await must(`${name}: jelszó átállítása`, http('/api/auth/password', was.data.token, { oldPassword: old, newPassword: PASSWORD }));
      console.log(`  ${name}: a jelszó átállítva a mostani demó jelszóra`);
      return was.data.token; // this session stays valid through the change
    }
    const reg = await http('/api/auth/register', null, { username: name, password: PASSWORD });
    if (reg.status === 200) return reg.data.token;
    throw new Error(`${name}: a felhasználó létezik, de a jelszó nem egyezik a DEMO_PASSWORD-del (${reg.data.error ?? reg.status})`);
  }
  throw new Error(`${name}: belépési hiba ${login.status} ${JSON.stringify(login.data)}`);
}

// ---------- catalog helpers ----------

const byName = (items: ItemDef[]) => new Map(items.map((i) => [i.name.toLowerCase(), i]));

function pickItem(names: string[], items: ItemDef[], index: Map<string, ItemDef>): ItemDef | undefined {
  for (const n of names) {
    if (n === '@magic-uncommon' || n === '@magic-rare') {
      const rarity = n === '@magic-rare' ? 'rare' : 'uncommon';
      const ok = ['wondrous', 'ring', 'wand', 'rod', 'staff', 'weapon', 'armor', 'shield'];
      return items.filter((i) => i.source === 'WoW' && i.rarity === rarity && ok.includes(i.category)).sort((a, b) => a.name.localeCompare(b.name))[0];
    }
    const found = index.get(n.toLowerCase());
    if (found) return found;
  }
  return undefined;
}

function equipmentOf(spec: CharacterSpec, items: ItemDef[], index: Map<string, ItemDef>, warnings: string[]) {
  return spec.equipment.map((e) => {
    const item = pickItem(e.names, items, index);
    if (!item) warnings.push(`${spec.name}: nincs "${e.names[0]}" a katalógusban, egyedi tárgyként került a lapra`);
    const kind = item?.kind ?? 'item';
    return {
      id: rid(),
      name: item?.name ?? e.names[0],
      qty: e.qty ?? 1,
      kind,
      equipped: kind !== 'item' && !!e.equipped,
      ac: item?.ac ?? 0,
      dexCap: item?.dexCap ?? null,
      ...(item ? { itemId: item.id } : {}),
    };
  });
}

// ---------- the battle map (a cave arena) ----------

function arenaCells() {
  const cols = 20;
  const rows = 14;
  const cells: { q: number; r: number; terrain: string }[] = [];
  const put = (col: number, row: number, terrain: string) => {
    const { q, r } = offsetToAxial(col, row);
    if (inBounds(cols, rows, q, r)) cells.push({ q, r, terrain });
  };
  for (let col = 0; col < cols; col++) {
    put(col, 0, 'wall');
    put(col, rows - 1, 'wall');
  }
  for (let row = 0; row < rows; row++) {
    put(0, row, 'wall');
    put(cols - 1, row, 'wall');
  }
  for (const [c, r] of [
    [6, 3],
    [13, 3],
    [6, 10],
    [13, 10],
    [9, 6],
    [10, 7],
  ])
    put(c, r, 'wall'); // pillars
  for (let col = 14; col <= 17; col++) for (let row = 8; row <= 11; row++) put(col, row, 'water'); // the flooded corner
  for (let col = 3; col <= 6; col++) for (let row = 5; row <= 8; row++) put(col, row, 'difficult'); // rubble
  return cells;
}

// ---------- main ----------

async function main() {
  const log = (...a: unknown[]) => console.log(...a);
  log(`Szerver: ${BASE}`);

  // accounts
  const tokens: Record<string, string> = {};
  for (const u of DEMO_USERS) {
    tokens[u.name] = await ensureUser(u.name);
    log(`  fiók kész: ${u.name}`);
  }
  const dmToken = tokens.Tirion_DM;

  // the world editor and the shared atlas (global maps: Azeroth > Kalimdor > ... > the Deadmines)
  const editorToken = await ensureUser(EDITOR);
  try {
    setRole(DATA_DIR, EDITOR, 'worldEditor', true);
    log(`  világszerkesztő: ${EDITOR}`);
  } catch (e) {
    log(`  a szerkesztő jogot add meg kézzel: npm run roles -w server -- grant ${EDITOR} (${(e as Error).message})`);
  }
  await new Promise((r) => setTimeout(r, 300)); // the roles are in the database: a short pause lets the server see the new role
  await seedAtlas({ base: BASE, token: editorToken, dataDir: DATA_DIR, update: UPDATE, log });

  // the adventure
  const mine = await must<any[]>('kalandok', http('/api/me/rooms', dmToken));
  let code: string = mine.find((r) => r.role === 'dm' && r.name === ADVENTURE_NAME)?.code;
  if (!code) {
    code = (await must('kaland létrehozása', http('/api/rooms', dmToken, { name: ADVENTURE_NAME, rulesetId: RULESET }))).code;
    log(`  kaland létrehozva: ${code}`);
  } else log(`  a kaland már létezik: ${code}`);

  const items: ItemDef[] = await must('tárgyak', http(`/api/rooms/${code}/items`, dmToken));
  const monsters: MonsterDef[] = await must('szörnyek', http(`/api/rooms/${code}/monsters`, dmToken));
  const itemIndex = byName(items);
  const monsterIndex = new Map(monsters.map((m) => [m.name.toLowerCase(), m]));
  const catalog = await must('katalógus', http(`/api/catalog?ruleset=${RULESET}`, null));
  const warnings: string[] = [];

  // characters (account level)
  const charIds: Record<string, string> = {};
  for (const spec of PARTY) {
    const token = tokens[spec.owner];
    const existing = (await must<any[]>('karakterek', http('/api/characters', token))).find((c) => c.name === spec.name);
    if (existing) {
      charIds[spec.name] = existing.id;
      continue;
    }
    const cls = catalog.classes.find((k: any) => k.id === spec.cls);
    const race = catalog.races.find((r: any) => r.id === spec.race);
    if (!cls || !race) warnings.push(`${spec.name}: hiányzó faj/osztály a katalógusban (${spec.race}/${spec.cls})`);
    const options: string[] = cls?.skillOptions ?? [];
    const count: number = cls?.skillCount ?? 2;
    const skills = spec.skills.filter((s) => !options.length || options.includes(s));
    for (const o of options) if (skills.length < count && !skills.includes(o)) skills.push(o);
    const created = await must(
      `karakter: ${spec.name}`,
      http('/api/characters', token, {
        rulesetId: RULESET,
        character: {
          name: spec.name,
          raceId: race ? spec.race : '',
          classId: cls ? spec.cls : '',
          abilities: spec.abilities,
          skillProf: skills.slice(0, count),
          equipment: equipmentOf(spec, items, itemIndex, warnings),
          notes: spec.notes,
        },
      }),
    );
    charIds[spec.name] = created.id;
    log(`  karakter kész: ${spec.name} (${spec.owner})`);
  }
  // the spell books of the casters (names -> catalog ids; a hero that has spells already keeps them)
  const spellList =
    ((await (await fetch(`${BASE}/api/spells?ruleset=${RULESET}`)).json().catch(() => [])) as { id: string; name: string; source: string }[]) ?? [];
  for (const spec of PARTY.filter((c) => c.spells?.length)) {
    const ids = (spec.spells ?? []).flatMap((n) => {
      const s = spellList.find((x) => x.name === n && x.source === 'WoW') ?? spellList.find((x) => x.name === n);
      return s ? [s.id] : [];
    });
    const mine = (await must<any[]>('karakterek', http('/api/characters', tokens[spec.owner]))).find((x) => x.name === spec.name);
    if (!mine || mine.spells?.length || !ids.length) continue;
    await must(`varázslatok: ${spec.name}`, http(`/api/characters/${mine.id}`, tokens[spec.owner], { character: { ...mine, spells: ids } }, 'PUT'));
    log(`  varázslatok: ${spec.name} (${ids.length})`);
  }
  // a generated badge for every hero without a picture (the owners replace them with their own)
  for (const owner of new Set(PARTY.map((c) => c.owner))) await seedPortraits(BASE, tokens[owner], log);

  // DM phase: adventure, maps, battle map, journal
  const dm = await Conn.open(code, dmToken);
  if (UPDATE || !dm.view.adventure.scenes.length) {
    const scenes = SCENES.map((s) => ({
      id: s.id,
      title: s.title,
      story: s.story,
      readAloud: s.readAloud,
      done: false,
      at: s.at ?? null,
      hints: s.hints.map((text, i) => ({ id: `${s.id}-h${i + 1}`, text, revealed: false })),
      encounters: s.encounters.flatMap((e) => {
        const m = monsterIndex.get(e.monster.toLowerCase());
        if (!m) {
          warnings.push(`${s.title}: a(z) "${e.monster}" nincs a bestiaryban, kihagyva`);
          return [];
        }
        return [{ monsterId: m.id, count: e.count, hidden: !!e.hidden }];
      }),
      loot: s.loot.map((l, i) => {
        const id = `${s.id}-l${i + 1}`;
        if (l.names[0] === '@gold') return { id, name: 'Arany', qty: l.qty ?? 1, kind: 'item', ac: 0, dexCap: null, note: l.note ?? '', awardedTo: null };
        const item = pickItem(l.names, items, itemIndex);
        if (!item) warnings.push(`${s.title}: nincs "${l.names[0]}" a katalógusban, egyedi tárgyként került a zsákmányba`);
        return {
          id,
          name: item?.name ?? l.names[0].replace(/^@/, ''),
          qty: l.qty ?? 1,
          kind: item?.kind ?? 'item',
          ac: item?.ac ?? 0,
          dexCap: item?.dexCap ?? null,
          ...(item ? { itemId: item.id } : {}),
          note: l.note ?? '',
          awardedTo: null,
        };
      }),
    }));
    await dm.send({ type: 'saveAdventure', adventure: { title: ADVENTURE_NAME, backstory: BACKSTORY, scenes, currentSceneId: SCENES[0].id } });
    log(`  kaland-modul mentve: ${scenes.length} jelenet`);
  }

  if (UPDATE) {
    for (const m of [...dm.view.world.maps]) await dm.send({ type: 'deleteMap', id: m.id }); // replaced below (the files are removed with them)
  }
  if (!dm.view.world.maps.length) {
    const generated = { elwynn: elwynnMap, deadmines: deadminesMap, kingdoms: kingdomsMap };
    for (const spec of MAPS) {
      // official image if it was imported, else the generated stand-in (with the pins that fit it), else skip
      const real = WOW_MAPS.find((w) => w.key === spec.real);
      const realPath = real ? cachedMapPath(DATA_DIR, real) : null;
      let body: Buffer;
      let mime = 'image/png';
      let pins = spec.pins;
      let origin = 'hivatalos WoW térkép';
      if (realPath && existsSync(realPath)) {
        body = readFileSync(realPath);
        mime = 'image/webp';
      } else if (spec.fallback) {
        body = generated[spec.fallback]();
        pins = spec.fallbackPins ?? spec.pins;
        origin = spec.real ? 'generált térkép (a hivatalosért futtasd: npm run import:maps)' : 'generált térkép (ehhez nincs hivatalos kép a WoW könyvben)';
      } else {
        log(`  térkép kihagyva (nincs letöltött kép): ${spec.name}`);
        continue;
      }
      const up = await fetch(`${BASE}/api/rooms/${code}/maps?name=${enc(spec.name)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${dmToken}`, 'Content-Type': mime },
        body,
      });
      const uploaded = (await up.json()) as { id?: string; error?: string };
      if (!up.ok || !uploaded.id) throw new Error(`térkép feltöltés (${spec.name}): ${uploaded.error ?? up.status}`);
      // the upload broadcast a new state; make sure our view has the map before adding pins
      for (let i = 0; i < 20 && !dm.view.world.maps.some((m: any) => m.id === uploaded.id); i++) await new Promise((r) => setTimeout(r, 100));
      for (const p of pins) {
        await dm.send({ type: 'addPin', mapId: uploaded.id, x: p.x, y: p.y, kind: p.kind });
        const mapPins = dm.view.world.maps.find((m: any) => m.id === uploaded.id).pins;
        await dm.send({
          type: 'updatePin',
          mapId: uploaded.id,
          pinId: mapPins[mapPins.length - 1].id,
          patch: { title: p.title, note: p.note, publicNote: p.publicNote, revealed: p.revealed, sceneId: p.scene ?? null },
        });
      }
      if (spec.shared) await dm.send({ type: 'updateMap', id: uploaded.id, patch: { shared: true } });
      log(`  térkép kész: ${spec.name} (${pins.length} pin${spec.shared ? ', megosztva' : ''}) – ${origin}`);
    }
  }

  // The battle map: the real Deadmines picture with its walkable layout (when the official image was imported),
  // otherwise a painted cave arena. The party starts at the mine entrance.
  const deadmines = dm.view.world.maps.find((m: any) => m.name === 'A Halottbánya – játékos térkép');
  if (deadmines) {
    // an atlas battle map (the party travelled there) is left alone: the adventure's own copy is only for a fresh adventure
    if (UPDATE || (dm.view.battle.background?.mapId !== deadmines.id && !dm.view.battle.background?.atlas)) {
      await dm.send({
        type: 'setBattleBackground',
        mapId: deadmines.id,
        cols: DEADMINES_GRID.cols,
        rows: DEADMINES_GRID.rows,
        feetPerHex: DEADMINES_GRID.feetPerHex,
        opacity: 1,
      });
      await dm.send({ type: 'setTerrainRows', rows: DEADMINES_TERRAIN });
      await dm.send({ type: 'gatherParty', ...DEADMINES_ENTRANCE });
      log(
        `  harci térkép: a Halottbánya hivatalos térképe, ${DEADMINES_GRID.cols}x${DEADMINES_GRID.rows} hex, ${DEADMINES_GRID.feetPerHex} láb / mező, a csapat a bejáratnál`,
      );
    }
  } else if (!dm.view.battle.terrainRows.some((l: string) => /[^.]/.test(l))) {
    await dm.send({ type: 'paint', cells: arenaCells() });
    log('  harci térkép: barlang-aréna (falak, oszlopok, víz, törmelék)');
  }

  // the entry point of the Deadmines map (where the party comes in): marked on the battle map, so the DM sees it and "Csapat ide" works
  if (deadmines && !dm.view.battle.entrance) {
    // the nearest walkable cell to the mine entrance of the picture (the picture's entrance point itself may be rock)
    const b = dm.view.battle;
    const want = fractionToCell(b.cols, b.rows, DEADMINES_ENTRANCE.x, DEADMINES_ENTRANCE.y);
    const terrain = parseTerrainRows(b.terrainRows, b.cols, b.rows);
    let best: { q: number; r: number } | null = null;
    for (let row = 0; row < b.rows; row++) {
      for (let col = 0; col < b.cols; col++) {
        const c = offsetToAxial(col, row);
        if (terrainAt(terrain, c.q, c.r) === 'wall') continue;
        if (!best || distance(c, want) < distance(best, want)) best = c;
      }
    }
    if (best) {
      await dm.send({ type: 'setEntrance', cell: best });
      log('  belépési pont a Halottbánya bejáratánál');
    }
  }

  // The first fight is already on the table: the enemies of the mine entrance stand on the battle map (the scene "A bánya bejárata"), and
  // the table is saved into that scene too, so "Pálya betöltése" brings the fight back. The party therefore starts on the battle map
  // (no atlas location is set); the DM travels to the atlas maps from the map window whenever the story calls for it.
  const entrance = dm.view.adventure.scenes.find((s: any) => s.id === 'sc-bejarat');
  if (entrance?.encounters.length && !dm.view.battle.tokens.some((t: any) => t.kind === 'npc')) {
    await dm.send({ type: 'spawnEncounter', sceneId: 'sc-bejarat' });
    if (dm.view.battle.background) await dm.send({ type: 'saveSceneBattle', sceneId: 'sc-bejarat' });
    const enemies = dm.view.battle.tokens.filter((t: any) => t.kind === 'npc').map((t: any) => t.name);
    log(`  ellenfelek a pályán (${enemies.length}): ${enemies.join(', ')}`);
  }

  if (!dm.view.journal.length) {
    await dm.send({ type: 'shareJournal', title: 'Az Elwynn-erdő története', text: BACKSTORY });
    await dm.send({ type: 'shareJournal', title: HANDOUT.title, text: HANDOUT.text });
    log('  útinapló: előtörténet + a Stormwindi Őrség levele');
  }

  // players join, bring their characters, and put the first one on the map
  const owners = [...new Set(PARTY.map((c) => c.owner))];
  for (const owner of owners) {
    const token = tokens[owner];
    await must(`${owner} csatlakozása`, http(`/api/rooms/${code}/join`, token, {}));
    const conn = await Conn.open(code, token);
    const mineSpecs = PARTY.filter((c) => c.owner === owner);
    for (const spec of mineSpecs) {
      if (!conn.view.characters.some((c: any) => c.id === charIds[spec.name])) await conn.send({ type: 'attachCharacter', characterId: charIds[spec.name] });
      // a new hero is level 1; the demo party's level is given by the DM
      const sheet = conn.view.characters.find((c: any) => c.id === charIds[spec.name]);
      if (sheet && sheet.level < LEVEL) await dm.send({ type: 'saveCharacter', character: { ...sheet, level: LEVEL, xp: XP } });
    }
    const first = charIds[mineSpecs[0].name];
    if (!conn.view.battle.tokens.some((t: any) => t.characterId === first)) await conn.send({ type: 'spawnCharacter', id: first });
    conn.close();
    log(`  ${owner}: ${mineSpecs.map((s) => s.name).join(', ')} a kalandban`);
  }
  dm.close();

  log('\nKész.');
  log(`Kaland: "${ADVENTURE_NAME}"  meghívó kulcs: ${code}  (link: ${BASE.replace(':3001', ':5173')}/#${code})`);
  log(`Közös demó jelszó: ${PASSWORD}`);
  for (const u of DEMO_USERS) log(`  ${u.name.padEnd(10)} ${u.note}`);
  log(`  ${EDITOR.padEnd(10)} világszerkesztő (globális térképek, tárgyak, bestiary)`);
  if (warnings.length) {
    log('\nFigyelmeztetések:');
    for (const w of warnings) log('  - ' + w);
  }
}

main().catch((e) => {
  console.error('A demó adatok létrehozása nem sikerült:', e instanceof Error ? e.message : e);
  process.exit(1);
});
