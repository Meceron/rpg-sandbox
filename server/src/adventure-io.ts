// Taking an adventure along: export to a .zip and import as a NEW adventure (also on another server).
//
// What travels is what the DM made, not who played it: the title and backstory, the scenes (hints, encounters, loot, saved battles),
// the maps the DM uploaded (with their pictures and pins), the links to maps of the world's atlas and the journal the players read.
// What stays behind: the players and their characters (they belong to accounts), the tokens on the table, combat, the log and the
// dice. The state of a battle in progress is not exported either: "📋 Mentés jelenetként" saves it into a scene first.
//
// Importing is replaying the file as the DM's own commands on a new, empty adventure, so every value goes through the same cleaning
// as when the DM types it (sanitizeAdventure, the pin limits ...). Pictures are checked by their bytes and stored again.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { strFromU8, strToU8, zipSync, type Zippable } from 'fflate';
import { ADVENTURE_LIMITS, PIN_KINDS, WORLD_LIMITS, getRuleset, hasRuleset, modules, type Adventure } from '@rpg/shared';
import { MAX_IMAGE_BYTES, detectImage, imageProblem, isSafeImageName, uploadsDir } from './images';
import { type Actor, type Room, UserError, addMap, atlasHasMap, createRoom, handleMessage, newId } from './rooms';
import { readZip, type ZipLimits } from './zipread';

export const ADVENTURE_FORMAT = 1;
export const ADVENTURE_FILE_LIMITS: ZipLimits = { zipBytes: 100 * 1024 * 1024, entries: 40, fileBytes: 16 * 1024 * 1024, totalBytes: 128 * 1024 * 1024 };

export class AdventureFileError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const IMAGE_ENTRY = /^images\/([a-f0-9]{16}\.(?:png|jpg|gif|webp))$/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

// ---------- export ----------

/** The adventure as a zip: adventure.json and the pictures of its own maps. Players and the table are not part of it. */
export function exportAdventure(room: Room, dataDir: string): Buffer {
  const zip: Zippable = {};
  let bytes = 0;
  const maps = room.world.maps.map((m) => {
    let image: string | undefined;
    if (!m.atlasId && m.file && isSafeImageName(m.file)) {
      const from = path.join(uploadsDir(dataDir, room.code), m.file);
      if (existsSync(from)) {
        image = m.file;
        if (!(`images/${m.file}` in zip)) {
          const data = readFileSync(from);
          bytes += data.length;
          if (bytes > ADVENTURE_FILE_LIMITS.totalBytes - 1024 * 1024) throw new AdventureFileError('A kaland képei együtt túl nagyok egy fájlhoz.', 413);
          zip[`images/${m.file}`] = [new Uint8Array(data), { level: 0 }]; // already compressed
        }
      }
    }
    return {
      id: m.id,
      name: m.name,
      shared: m.shared,
      ...(image ? { image } : {}),
      ...(m.atlasId ? { atlasId: m.atlasId } : {}),
      pins: m.atlasId
        ? []
        : m.pins.map((p) => ({
            x: p.x,
            y: p.y,
            kind: p.kind,
            title: p.title,
            note: p.note,
            publicNote: p.publicNote,
            revealed: p.revealed,
            sceneId: p.sceneId,
          })),
    };
  });
  // loot that was awarded to a character stays loot of the scene, not yet awarded: the characters do not travel
  const adventure: Adventure = JSON.parse(JSON.stringify(room.adventure));
  for (const s of adventure.scenes) for (const l of s.loot) l.awardedTo = null;
  const doc = {
    format: ADVENTURE_FORMAT,
    kind: 'adventure',
    name: room.name,
    rulesetId: room.rulesetId,
    worldId: room.worldId ?? null,
    exportedAt: new Date().toISOString(),
    adventure,
    journal: room.journal.map((e) => ({ t: e.t, title: e.title, text: e.text })),
    maps,
    focusMapId: room.world.focusMapId,
  };
  zip['adventure.json'] = strToU8(JSON.stringify(doc, null, 1));
  return Buffer.from(zipSync(zip));
}

// ---------- import ----------

export interface ParsedAdventure {
  name: string;
  rulesetId: string;
  worldId: string | null;
  adventure: unknown;
  journal: { t: number; title: string; text: string }[];
  maps: { id: string; name: string; shared: boolean; image: string | null; atlasId: string | null; pins: Record<string, unknown>[] }[];
  focusMapId: string | null;
  images: Map<string, { data: Buffer; ext: string }>;
}

/** Open and check an adventure file. Throws an AdventureFileError for anything wrong; touches no disk. */
export function readAdventureFile(zip: Uint8Array): ParsedAdventure {
  const files = readZip(
    zip,
    ADVENTURE_FILE_LIMITS,
    (n) => n === 'adventure.json' || IMAGE_ENTRY.test(n),
    'kaland-fájl',
    (m, s) => new AdventureFileError(m, s),
  );
  if (!files['adventure.json']) throw new AdventureFileError('Hiányzik az adventure.json: ez nem kaland-fájl.');
  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(files['adventure.json']));
  } catch {
    throw new AdventureFileError('Az adventure.json nem érvényes JSON.');
  }
  if (!isObj(raw) || raw.kind !== 'adventure') throw new AdventureFileError('Ez nem kaland-fájl (a "kind" mező "adventure" kell legyen).');
  if (raw.format !== ADVENTURE_FORMAT) throw new AdventureFileError(`Ismeretlen kaland-formátum (a "format" mező ${ADVENTURE_FORMAT} kell legyen).`);
  if (typeof raw.rulesetId !== 'string' || !raw.rulesetId) throw new AdventureFileError('Az adventure.json-ból hiányzik a szabálykönyv (rulesetId).');

  const images = new Map<string, { data: Buffer; ext: string }>();
  const mapList = Array.isArray(raw.maps) ? raw.maps : [];
  if (mapList.length > WORLD_LIMITS.maps) throw new AdventureFileError(`Legfeljebb ${WORLD_LIMITS.maps} térkép lehet egy kalandban.`);
  const ids = new Set<string>();
  const maps = mapList.map((m, i): ParsedAdventure['maps'][number] => {
    const where = `adventure.json maps[${i}]`;
    if (!isObj(m) || typeof m.id !== 'string' || !/^[\w-]{1,24}$/.test(m.id)) throw new AdventureFileError(`${where}: hiányzó vagy rossz azonosító.`);
    if (ids.has(m.id)) throw new AdventureFileError(`${where}: kétszer szereplő azonosító: ${m.id}`);
    ids.add(m.id);
    let image: string | null = null;
    if (typeof m.image === 'string' && m.image) {
      const entry = `images/${m.image}`;
      if (!IMAGE_ENTRY.test(entry) || !files[entry]) throw new AdventureFileError(`${where}: a(z) ${m.image.slice(0, 40)} kép nincs a fájlban.`);
      image = entry;
      if (!images.has(entry)) {
        const data = Buffer.from(files[entry]);
        const img = detectImage(data);
        if (!img) throw new AdventureFileError(`${entry}: csak PNG, JPG, GIF vagy WebP kép lehet.`);
        if (data.length > MAX_IMAGE_BYTES) throw new AdventureFileError(`${entry}: a kép túl nagy (legfeljebb ${MAX_IMAGE_BYTES / 1024 / 1024} MB).`);
        const bad = imageProblem(data, img);
        if (bad) throw new AdventureFileError(`${entry}: ${bad}`);
        images.set(entry, { data, ext: img.ext });
      }
    }
    const pins = Array.isArray(m.pins) ? m.pins.filter(isObj).slice(0, WORLD_LIMITS.pins) : [];
    return {
      id: m.id,
      name: typeof m.name === 'string' ? m.name : 'Térkép',
      shared: !!m.shared,
      image,
      atlasId: typeof m.atlasId === 'string' && m.atlasId ? m.atlasId : null,
      pins,
    };
  });
  const journal = (Array.isArray(raw.journal) ? raw.journal : [])
    .filter(isObj)
    .slice(0, ADVENTURE_LIMITS.journal)
    .map((e) => ({ t: Number(e.t), title: typeof e.title === 'string' ? e.title : '', text: typeof e.text === 'string' ? e.text : '' }));
  return {
    name: typeof raw.name === 'string' ? raw.name : '',
    rulesetId: raw.rulesetId,
    worldId: typeof raw.worldId === 'string' && raw.worldId ? raw.worldId : null,
    adventure: raw.adventure,
    journal,
    maps,
    focusMapId: typeof raw.focusMapId === 'string' ? raw.focusMapId : null,
    images,
  };
}

const DM: Actor = { role: 'dm', playerId: null };

/**
 * Make a new adventure of the file, owned by `ownerUserId` (the importer is its DM). Returns the room (not stored: the caller puts
 * it into the store) and what could not be taken over. Pictures are written under the new room's uploads folder; on any failure
 * they are removed again.
 */
export function importAdventure(
  parsed: ParsedAdventure,
  code: string,
  ownerUserId: string,
  dataDir: string,
  forceWorld?: string,
): { room: Room; notes: string[] } {
  if (!hasRuleset(parsed.rulesetId)) throw new AdventureFileError(`A kaland szabálykönyve (${parsed.rulesetId}) nincs telepítve ezen a szerveren.`, 409);
  const notes: string[] = [];
  const preset = getRuleset(parsed.rulesetId);
  let worldId: string | undefined = forceWorld;
  if (parsed.worldId && !forceWorld) {
    if (modules.worldsFor(preset.rulesModule).some((w) => w.id === parsed.worldId)) worldId = parsed.worldId;
    else
      notes.push(
        `A(z) ${parsed.worldId} világ nincs a szerveren (vagy ezzel a szabálykönyvvel nem játszható): a szabálykönyv alapvilága lett. A hozzá kötött térkép-hivatkozások kimaradtak.`,
      );
  }
  const room = createRoom(code, parsed.name, parsed.rulesetId, ownerUserId, worldId);
  const written: string[] = [];
  try {
    // 1. the maps (ids of the file -> ids of the new adventure)
    const idMap = new Map<string, string>();
    const stored = new Map<string, string>();
    for (const m of parsed.maps) {
      let created;
      if (m.atlasId) {
        if (!atlasHasMap(room, m.atlasId)) {
          notes.push(`A(z) „${m.name}” térkép az atlasz egy térképére mutatott, ami itt nincs: kihagyva.`);
          continue;
        }
        try {
          handleMessage(room, DM, { type: 'importAtlasMaps', atlasIds: [m.atlasId] });
        } catch (e) {
          notes.push(`A(z) „${m.name}” térkép nem vehető át: ${(e as Error).message}`);
          continue;
        }
        created = room.world.maps.find((x) => x.atlasId === m.atlasId);
      } else {
        let file: string | null = null;
        if (m.image) {
          file = stored.get(m.image) ?? null;
          if (!file) {
            const img = parsed.images.get(m.image)!;
            file = `${randomBytes(8).toString('hex')}.${img.ext}`;
            writeFileSync(path.join(uploadsDir(dataDir, room.code), file), img.data);
            written.push(file);
            stored.set(m.image, file);
          }
        }
        created = addMap(room, m.name, file);
      }
      if (!created) continue;
      idMap.set(m.id, created.id);
      handleMessage(room, DM, { type: 'updateMap', id: created.id, patch: { name: m.name, shared: m.shared } });
    }

    // 2. the adventure: scenes whose saved battle is drawn on one of the adventure's own maps follow the new map ids
    const adv = isObj(parsed.adventure)
      ? (JSON.parse(JSON.stringify(parsed.adventure)) as { scenes?: { battle?: { atlas?: boolean; mapId?: string } }[] })
      : {};
    let lostBattles = 0;
    for (const s of Array.isArray(adv.scenes) ? adv.scenes : []) {
      const b = s?.battle;
      if (!b) continue;
      if (b.atlas) {
        if (!b.mapId || !atlasHasMap(room, b.mapId)) {
          delete s.battle;
          lostBattles++;
        }
      } else if (b.mapId && idMap.has(b.mapId)) b.mapId = idMap.get(b.mapId)!;
      else {
        delete s.battle;
        lostBattles++;
      }
    }
    if (lostBattles) notes.push(`${lostBattles} jelenet elmentett pályája kimaradt (a térképe nincs meg ebben a kalandban).`);
    handleMessage(room, DM, { type: 'saveAdventure', adventure: adv as never });
    for (const s of room.adventure.scenes) for (const l of s.loot) l.awardedTo = null;

    // 3. the pins of the adventure's own maps (they may link to scenes, which exist now)
    for (const m of parsed.maps) {
      const id = idMap.get(m.id);
      if (!id || m.atlasId) continue;
      for (const p of m.pins) {
        handleMessage(room, DM, {
          type: 'addPin',
          mapId: id,
          x: Number(p.x),
          y: Number(p.y),
          kind: typeof p.kind === 'string' && p.kind in PIN_KINDS ? p.kind : 'place',
        });
        const pin = room.world.maps.find((x) => x.id === id)!.pins.at(-1)!;
        handleMessage(room, DM, {
          type: 'updatePin',
          mapId: id,
          pinId: pin.id,
          patch: {
            title: String(p.title ?? ''),
            note: String(p.note ?? ''),
            publicNote: String(p.publicNote ?? ''),
            revealed: !!p.revealed,
            sceneId: typeof p.sceneId === 'string' ? p.sceneId : null,
          },
        });
      }
    }

    // 4. the journal (the time of the entries is kept) and the map shown to the table
    for (const e of parsed.journal) {
      if (!e.title.trim() && !e.text.trim()) continue;
      handleMessage(room, DM, { type: 'shareJournal', title: e.title, text: e.text });
      if (Number.isFinite(e.t) && e.t > 0 && e.t <= Date.now()) room.journal.at(-1)!.t = e.t;
    }
    if (parsed.focusMapId && idMap.has(parsed.focusMapId)) handleMessage(room, DM, { type: 'focusMap', mapId: idMap.get(parsed.focusMapId)! });
    room.log = []; // the replay's own lines are not the adventure's history
    return { room, notes };
  } catch (e) {
    for (const f of written) rmSync(path.join(uploadsDir(dataDir, room.code), f), { force: true });
    if (e instanceof UserError) throw new AdventureFileError(`A kaland nem vehető át: ${e.message}`);
    throw e;
  }
}

// ---------- merging into an existing adventure ----------

/**
 * Add the content of an adventure file to an EXISTING adventure (its DM runs it): the scenes and the journal entries are appended, the
 * maps are added (an atlas map the adventure already has is not doubled), the title and the backstory are filled in only where the
 * adventure has none. Nothing that exists is changed or removed, and every id of what comes in is new. The file is first replayed
 * into a throw-away adventure (so it is cleaned exactly like an import), then moved over; if anything does not fit (the limits of
 * maps, scenes, journal) nothing is added. The file must be written for the same rule system.
 */
export function mergeAdventure(
  target: Room,
  parsed: ParsedAdventure,
  dataDir: string,
  tempCode: string,
): { notes: string[]; added: { scenes: number; maps: number; journal: number } } {
  if (parsed.rulesetId !== target.rulesetId)
    throw new AdventureFileError(`A fájl kalandja másik szabálykönyvhöz készült (${parsed.rulesetId}), ez a kaland: ${target.rulesetId}.`, 409);
  const targetWorld = target.worldId ?? undefined;
  const { room: temp, notes } = importAdventure(parsed, tempCode, target.ownerUserId ?? '', dataDir, targetWorld);
  const tempDir = path.join(dataDir, 'uploads', tempCode);
  try {
    if (parsed.worldId && parsed.worldId !== target.worldId)
      notes.push(`A fájl világa (${parsed.worldId}) más, mint ennek a kalandnak: az atlasz-hivatkozások ennek a kalandnak a világához képest értelmeződtek.`);
    const dupAtlas = (m: { atlasId?: string | null }) => !!m.atlasId && target.world.maps.some((x) => x.atlasId === m.atlasId);
    const newMaps = temp.world.maps.filter((m) => !dupAtlas(m));
    if (target.world.maps.length + newMaps.length > WORLD_LIMITS.maps)
      throw new AdventureFileError(
        `Nem fér bele: legfeljebb ${WORLD_LIMITS.maps} térkép lehet egy kalandban (itt ${target.world.maps.length} van, a fájlból ${newMaps.length} jönne).`,
        409,
      );
    if (target.adventure.scenes.length + temp.adventure.scenes.length > ADVENTURE_LIMITS.scenes)
      throw new AdventureFileError(`Nem fér bele: legfeljebb ${ADVENTURE_LIMITS.scenes} jelenet lehet egy kalandban.`, 409);
    if (target.journal.length + temp.journal.length > ADVENTURE_LIMITS.journal)
      throw new AdventureFileError(`Nem fér bele: legfeljebb ${ADVENTURE_LIMITS.journal} útinapló-bejegyzés lehet.`, 409);

    // maps: the pictures move to this adventure's folder, every map gets a new id
    const mapIds = new Map<string, string>();
    const destDir = uploadsDir(dataDir, target.code);
    for (const m of temp.world.maps) {
      if (dupAtlas(m)) {
        mapIds.set(m.id, target.world.maps.find((x) => x.atlasId === m.atlasId)!.id);
        continue;
      }
      const id = newId(4);
      mapIds.set(m.id, id);
      if (m.file && existsSync(path.join(tempDir, m.file))) renameSync(path.join(tempDir, m.file), path.join(destDir, m.file));
    }
    const sceneIds = new Map<string, string>(temp.adventure.scenes.map((s) => [s.id, newId(4)]));
    for (const m of newMaps) {
      target.world.maps.push({
        ...m,
        id: mapIds.get(m.id)!,
        pins: m.pins.map((p) => ({ ...p, id: newId(4), sceneId: p.sceneId ? (sceneIds.get(p.sceneId) ?? null) : null })),
        shared: m.shared,
      });
    }
    for (const s of temp.adventure.scenes) {
      target.adventure.scenes.push({
        ...s,
        id: sceneIds.get(s.id)!,
        hints: s.hints.map((h) => ({ ...h, id: newId(4) })),
        loot: s.loot.map((l) => ({ ...l, id: newId(4) })),
        ...(s.battle && !s.battle.atlas ? { battle: { ...s.battle, mapId: mapIds.get(s.battle.mapId) ?? s.battle.mapId } } : {}),
      });
    }
    for (const e of temp.journal) target.journal.push({ ...e, id: newId(4) });
    if (!target.adventure.title && temp.adventure.title) target.adventure.title = temp.adventure.title;
    if (!target.adventure.backstory && temp.adventure.backstory) target.adventure.backstory = temp.adventure.backstory;
    const added = { scenes: temp.adventure.scenes.length, maps: newMaps.length, journal: temp.journal.length };
    return { notes, added };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}
