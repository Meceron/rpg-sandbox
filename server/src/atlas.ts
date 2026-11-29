import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  ATLAS_LIMITS,
  DEFAULT_BATTLE,
  PIN_KINDS,
  TERRAIN_CHARS,
  atlasChildren,
  atlasWouldLoop,
  emptyAtlas,
  type Atlas,
  type AtlasBattle,
  type AtlasCrop,
  type AtlasMap,
  type AtlasMapPatch,
  type AtlasMapView,
  type AtlasPin,
  type AtlasPinPatch,
  type PinKind,
} from '@rpg/shared';
import { JsonStore } from './jsonstore';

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

function sanitizeBattle(input: Partial<AtlasBattle> | null | undefined, base: AtlasBattle): AtlasBattle {
  const cols = clampInt(input?.cols, 4, ATLAS_LIMITS.terrainCols, base.cols);
  const rows = clampInt(input?.rows, 4, ATLAS_LIMITS.terrainRows, base.rows);
  return {
    cols,
    rows,
    feetPerHex: clampInt(input?.feetPerHex, 1, 100, base.feetPerHex),
    terrain: normalizeTerrainRows(input?.terrain ?? base.terrain, cols, rows),
    entrance: { x: clampNum(input?.entrance?.x, 0, 1, base.entrance.x), y: clampNum(input?.entrance?.y, 0, 1, base.entrance.y) },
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

/** The world whose files live at the old, world-less paths (DATA_DIR/atlas.json, DATA_DIR/atlas/): nothing had to move when worlds became modules. */
export const DEFAULT_WORLD = 'azeroth';

/** The atlas of one world: maps in a tree, kept in DATA_DIR/atlas.json and DATA_DIR/atlas/ (the default world) or DATA_DIR/worlds/<id>/ (every other). */
export class AtlasStore {
  private store: JsonStore<Atlas>;
  readonly imageDir: string;

  constructor(dataDir: string, readonly worldId: string = DEFAULT_WORLD) {
    const base = worldId === DEFAULT_WORLD ? dataDir : path.join(dataDir, 'worlds', worldId);
    this.store = new JsonStore<Atlas>(path.join(base, 'atlas.json'), emptyAtlas);
    this.imageDir = path.join(base, 'atlas');
    mkdirSync(this.imageDir, { recursive: true });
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
    return new Set(this.maps.map((m) => m.file).filter((f): f is string => !!f));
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
