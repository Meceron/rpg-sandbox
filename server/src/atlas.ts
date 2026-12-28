import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  ATLAS_LIMITS,
  DEFAULT_BATTLE,
  PIN_KINDS,
  TERRAIN_CHARS,
  FOG_LIMITS,
  cleanMapThings,
  cleanSceneTokens,
  atlasChildren,
  atlasWouldLoop,
  cleanArc,
  inBounds,
  sanitizeGenSettings,
  type Atlas,
  type AtlasBattle,
  type AtlasCrop,
  type AtlasMap,
  type AtlasMapPatch,
  type AtlasMapView,
  type AtlasPin,
  type AtlasPinPatch,
  type FurnitureImage,
  type PinKind,
  withPictureLights,
} from '@rpg/shared';
import { openDb, type Db } from './db';

/** Error whose message can be shown to the user, with the HTTP status it maps to. */
export class AtlasError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const clampNum = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const clampInt = (v: unknown, min: number, max: number, fallback: number): number => Math.round(clampNum(v, min, max, fallback));
const cleanStr = (v: unknown, max: number, fallback = ''): string => (typeof v === 'string' ? v.trim().slice(0, max) || fallback : fallback);
const newId = () => randomBytes(4).toString('hex');
const TERRAIN_CHAR_SET = new Set(Object.values(TERRAIN_CHARS));

/** Terrain rows cut / padded to exactly rows x cols; unknown characters become floor. */
export function normalizeTerrainRows(rows: unknown, cols: number, rowCount: number): string[] {
  const src = Array.isArray(rows) ? rows : [];
  return Array.from({ length: rowCount }, (_, r) => {
    const line = typeof src[r] === 'string' ? (src[r] as string) : '';
    let out = '';
    for (let c = 0; c < cols; c++) out += TERRAIN_CHAR_SET.has(line[c]) ? line[c] : TERRAIN_CHARS.floor;
    return out;
  });
}

function sanitizeBattle(input: AtlasMapPatch['battle'], base: AtlasBattle): AtlasBattle {
  const cols = clampInt(input?.cols, 4, ATLAS_LIMITS.terrainCols, base.cols);
  const rows = clampInt(input?.rows, 4, ATLAS_LIMITS.terrainRows, base.rows);
  const terrain = normalizeTerrainRows(input?.terrain ?? base.terrain, cols, rows);
  // what the change does not name stays as it is; the locks follow the terrain: a lock only stays on a cell that is still a locked door
  const from = { ...base, ...input };
  const inside = (x: { q: number; r: number }) => inBounds(cols, rows, x.q, x.r);
  const { chests, furniture = [], ...things } = cleanMapThings(from, terrain, cols, rows);
  const lit = input?.lights === undefined ? furniture : withPictureLights(furniture, input.lights, input.terrain === undefined, inside, newId);
  const tokens = cleanSceneTokens(from.tokens, ATLAS_LIMITS.tokens).filter(inside);
  const kept = { chests: chests?.filter(inside) ?? [], furniture: lit.filter(inside) };
  const vision = Number(from.visionFt);
  const opacity = clampNum(from.opacity, 0.2, 1, 1);
  const arc = cleanArc(input && 'arc' in input ? input.arc : base.arc);
  return {
    cols,
    rows,
    feetPerHex: clampInt(input?.feetPerHex, 1, 100, base.feetPerHex),
    terrain,
    entrance: { x: clampNum(input?.entrance?.x, 0, 1, base.entrance.x), y: clampNum(input?.entrance?.y, 0, 1, base.entrance.y) },
    ...things,
    ...(kept.chests.length ? { chests: kept.chests } : {}),
    ...(kept.furniture.length ? { furniture: kept.furniture } : {}),
    ...(tokens.length ? { tokens } : {}),
    ...(opacity < 1 ? { opacity } : {}),
    ...(typeof from.fog === 'boolean' ? { fog: from.fog } : {}),
    ...(from.visionFt !== undefined && Number.isFinite(vision) ? { visionFt: clampInt(vision, FOG_LIMITS.minFt, FOG_LIMITS.maxFt, FOG_LIMITS.defaultFt) } : {}),
    ...(arc < 360 ? { arc } : {}), // 360 is the default: left out
  };
}

/** A crop that stays inside the picture and is not absurdly small; anything unusable means "no crop". */
export function sanitizeCrop(input: unknown): AtlasCrop | null {
  if (!input || typeof input !== 'object') return null;
  const c = input as Partial<AtlasCrop>;
  const w = clampNum(c.w, 0.05, 1, 1);
  const h = clampNum(c.h, 0.05, 1, 1);
  const x = clampNum(c.x, 0, 1 - w, 0);
  const y = clampNum(c.y, 0, 1 - h, 0);
  return w >= 0.999 && h >= 0.999 ? null : { x, y, w, h };
}

export const atlasMapView = (m: AtlasMap): AtlasMapView => {
  const { file, battle, ...rest } = m;
  return { ...rest, image: file, battle: m.kind === 'battle' ? battle : null };
};

/**
 * The maps of one world in the database (table atlas_maps, one row per map). Saved debounced, like the JSON file it replaced; a
 * save writes only the maps that changed (and drops the ones that are gone) in one transaction.
 */
class AtlasRows {
  data: Atlas;
  private saved = new Map<string, string>(); // map id -> the row as last written (the position is part of it)
  private timer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(
    private db: Db,
    private worldId: string,
  ) {
    const rows = db.prepare('SELECT id, position, data FROM atlas_maps WHERE world_id = ? ORDER BY position').all(worldId) as {
      id: string;
      position: number;
      data: string;
    }[];
    this.data = { maps: rows.map((r) => JSON.parse(r.data) as AtlasMap) };
    for (const r of rows) this.saved.set(r.id, `${r.position}|${r.data}`);
  }

  save(): void {
    if (this.timer || this.closed) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      try {
        this.flush();
      } catch (e) {
        console.error(`Atlas save failed (${this.worldId}):`, (e as Error).message);
      }
    }, 300);
    this.timer.unref?.();
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.closed || !this.db.open) return;
    const upsert = this.db.prepare(
      'INSERT INTO atlas_maps (world_id, id, position, data) VALUES (?, ?, ?, ?) ON CONFLICT(world_id, id) DO UPDATE SET position = excluded.position, data = excluded.data',
    );
    const del = this.db.prepare('DELETE FROM atlas_maps WHERE world_id = ? AND id = ?');
    this.db.transaction(() => {
      const keep = new Set<string>();
      this.data.maps.forEach((m, i) => {
        const json = JSON.stringify(m);
        keep.add(m.id);
        if (this.saved.get(m.id) !== `${i}|${json}`) {
          upsert.run(this.worldId, m.id, i, json);
          this.saved.set(m.id, `${i}|${json}`);
        }
      });
      for (const id of [...this.saved.keys()]) {
        if (!keep.has(id)) {
          del.run(this.worldId, id);
          this.saved.delete(id);
        }
      }
    })();
  }

  /** Never write again (the world was removed: a pending save must not bring its rows back). */
  discard(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.closed = true;
  }
}

/** The world whose pictures live at the old, world-less path (DATA_DIR/atlas/): nothing had to move when worlds became modules. */
export const DEFAULT_WORLD = 'azeroth';

/** The atlas of one world: maps in a tree, in the database; the pictures are files in DATA_DIR/atlas/ (the default world) or DATA_DIR/worlds/<id>/atlas/ (every other). */
export class AtlasStore {
  private store: AtlasRows;
  readonly imageDir: string;

  constructor(
    dataDir: string,
    readonly worldId: string = DEFAULT_WORLD,
  ) {
    const base = worldId === DEFAULT_WORLD ? dataDir : path.join(dataDir, 'worlds', worldId);
    this.store = new AtlasRows(openDb(dataDir), worldId);
    this.imageDir = path.join(base, 'atlas');
    mkdirSync(this.imageDir, { recursive: true });
  }

  /** Remember the key a data pack gave this map (an update of the pack finds the map by it). */
  setPackKey(id: string, key: string): void {
    this.must(id).packKey = key;
    this.store.save();
  }

  setPinPackKey(mapId: string, pinId: string, key: string): void {
    const pin = this.must(mapId).pins.find((p) => p.id === pinId);
    if (!pin) throw new AtlasError('Nincs ilyen pin.', 404);
    pin.packKey = key;
    this.store.save();
  }

  /** A copy of every map, to put back with restore() when a bigger change fails half way. */
  snapshot(): AtlasMap[] {
    return JSON.parse(JSON.stringify(this.maps));
  }

  restore(maps: AtlasMap[]): void {
    this.store.data.maps = maps;
    this.store.save();
  }

  /** Does the database hold maps of this world (a world folder left behind, an install that did not finish)? */
  static hasData(dataDir: string, worldId: string): boolean {
    return !!openDb(dataDir).prepare('SELECT 1 FROM atlas_maps WHERE world_id = ? LIMIT 1').get(worldId);
  }

  /** Delete every map row of a world (the world was removed). */
  static dropData(dataDir: string, worldId: string): void {
    openDb(dataDir).prepare('DELETE FROM atlas_maps WHERE world_id = ?').run(worldId);
  }

  /** The world is gone: no pending or later save may write it again. */
  discard(): void {
    this.store.discard();
  }

  get maps(): AtlasMap[] {
    return this.store.data.maps;
  }

  get(id: string | null | undefined): AtlasMap | undefined {
    return id ? this.maps.find((m) => m.id === id) : undefined;
  }

  views(): AtlasMapView[] {
    return this.maps.map(atlasMapView);
  }

  private must(id: string): AtlasMap {
    const m = this.get(id);
    if (!m) throw new AtlasError('Nincs ilyen térkép.', 404);
    return m;
  }

  private check(parentId: unknown): string | null {
    if (parentId === null || parentId === undefined || parentId === '') return null;
    if (typeof parentId !== 'string' || !this.get(parentId)) throw new AtlasError('Nincs ilyen szülő térkép.');
    return parentId;
  }

  create(input: { name?: unknown; parentId?: unknown; kind?: unknown }): AtlasMap {
    if (this.maps.length >= ATLAS_LIMITS.maps) throw new AtlasError('Elfogyott a térkép-hely.');
    const kind = input.kind === 'battle' ? 'battle' : 'free';
    const map: AtlasMap = {
      id: newId(),
      name: cleanStr(input.name, ATLAS_LIMITS.name, 'Új térkép'),
      parentId: this.check(input.parentId),
      kind,
      description: '',
      file: null,
      pins: [],
      battle: kind === 'battle' ? sanitizeBattle(null, DEFAULT_BATTLE) : null,
    };
    this.maps.push(map);
    this.store.save();
    return map;
  }

  update(id: string, patch: AtlasMapPatch): AtlasMap {
    const m = this.must(id);
    if (patch.name !== undefined) m.name = cleanStr(patch.name, ATLAS_LIMITS.name, m.name);
    if (patch.description !== undefined) m.description = cleanStr(patch.description, ATLAS_LIMITS.text);
    if (patch.parentId !== undefined) {
      const parent = this.check(patch.parentId);
      if (parent === id || atlasWouldLoop(this, id, parent)) throw new AtlasError('Egy térkép nem kerülhet a saját része alá.');
      m.parentId = parent;
    }
    if (patch.kind !== undefined && (patch.kind === 'free' || patch.kind === 'battle')) {
      m.kind = patch.kind;
      if (m.kind === 'battle' && !m.battle) m.battle = sanitizeBattle(null, DEFAULT_BATTLE); // the terrain of a map switched back to free is kept
    }
    if (patch.crop !== undefined) m.crop = sanitizeCrop(patch.crop);
    if (patch.gen !== undefined) {
      if (patch.gen === null) delete m.gen;
      else {
        const gen = sanitizeGenSettings(patch.gen);
        if (!gen) throw new AtlasError('Hibás térképgenerátor-beállítás.');
        m.gen = gen;
      }
    }
    if (patch.battle !== undefined && m.kind === 'battle') m.battle = sanitizeBattle(patch.battle, m.battle ?? DEFAULT_BATTLE);
    this.store.save();
    return m;
  }

  /** Delete a map; maps below it must be moved or deleted first. Pins elsewhere that led here are unlinked. */
  remove(id: string): AtlasMap {
    const m = this.must(id);
    if (atlasChildren(this, id).length) throw new AtlasError('Előbb töröld vagy helyezd át az alá tartozó térképeket.');
    dropMap(this.store.data, id);
    this.store.save();
    return m;
  }

  /** Attach a stored image file; returns the file it replaced (to delete). */
  setImage(id: string, file: string): string | null {
    const m = this.must(id);
    const old = m.file;
    m.file = file;
    this.store.save();
    return old;
  }

  usedFiles(): Set<string> {
    return new Set(this.maps.flatMap((m) => [m.file, ...(m.furnitureImages ?? []).map((i) => i.file)]).filter((f): f is string => !!f));
  }

  /** The editors' own furniture pictures of a map (the files are stored already); a piece whose picture is gone goes with it. */
  setFurnitureImages(id: string, images: FurnitureImage[]): void {
    const m = this.must(id);
    if (images.length) m.furnitureImages = images.map((i) => ({ ...i }));
    else delete m.furnitureImages;
    if (m.battle?.furniture) m.battle.furniture = m.battle.furniture.filter((f) => !f.image || images.some((i) => i.file === f.image));
    this.store.save();
  }

  addPin(mapId: string, input: { x?: unknown; y?: unknown; kind?: unknown }): AtlasPin {
    const m = this.must(mapId);
    if (m.pins.length >= ATLAS_LIMITS.pins) throw new AtlasError('Ezen a térképen elfogytak a pin-helyek.');
    const pin: AtlasPin = {
      id: newId(),
      x: clampNum(input.x, 0, 1, 0.5),
      y: clampNum(input.y, 0, 1, 0.5),
      kind: typeof input.kind === 'string' && input.kind in PIN_KINDS ? (input.kind as PinKind) : 'place',
      title: 'Új hely',
      note: '',
      linkMapId: null,
    };
    m.pins.push(pin);
    this.store.save();
    return pin;
  }

  updatePin(mapId: string, pinId: string, patch: AtlasPinPatch): AtlasPin {
    const m = this.must(mapId);
    const pin = m.pins.find((p) => p.id === pinId);
    if (!pin) throw new AtlasError('Nincs ilyen pin.', 404);
    if (patch.x !== undefined) pin.x = clampNum(patch.x, 0, 1, pin.x);
    if (patch.y !== undefined) pin.y = clampNum(patch.y, 0, 1, pin.y);
    if (patch.kind !== undefined && patch.kind in PIN_KINDS) pin.kind = patch.kind;
    if (patch.title !== undefined) pin.title = cleanStr(patch.title, ATLAS_LIMITS.name, pin.title);
    if (patch.note !== undefined) pin.note = cleanStr(patch.note, ATLAS_LIMITS.text);
    if (patch.linkMapId !== undefined) {
      if (patch.linkMapId !== null && !this.get(patch.linkMapId)) throw new AtlasError('Nincs ilyen cél térkép.');
      if (patch.linkMapId === mapId) throw new AtlasError('A pin nem mutathat a saját térképére.');
      pin.linkMapId = patch.linkMapId;
    }
    this.store.save();
    return pin;
  }

  deletePin(mapId: string, pinId: string): void {
    const m = this.must(mapId);
    if (!m.pins.some((p) => p.id === pinId)) throw new AtlasError('Nincs ilyen pin.', 404);
    m.pins = m.pins.filter((p) => p.id !== pinId);
    this.store.save();
  }

  flush(): void {
    this.store.flush();
  }
}

function dropMap(atlas: Atlas, id: string): void {
  atlas.maps = atlas.maps.filter((m) => m.id !== id);
  for (const m of atlas.maps) for (const p of m.pins) if (p.linkMapId === id) p.linkMapId = null;
}
