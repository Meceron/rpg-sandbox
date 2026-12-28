// Data packs: worlds and lexicons loaded from a .zip file (see shared/src/packs.ts for the format).
//
// A pack is DATA ONLY. Reading one never runs anything from it; every field goes through the same cleaning the editors' forms
// use, every picture is checked by its bytes and stored again under a name the server makes, and the archive itself is
// bounded before anything is unpacked (entry count, size of every file and of the whole, a strict list of allowed names).
// A pack cannot carry a rule system (that is code), cannot replace an existing module and cannot name a path.
//
// On disk (DATA_DIR):
//   packs/<id>/module.json   the manifest (written last: a folder without it is an unfinished install)
//   packs/<id>/meta.json     who installed it, when, the counts
//   packs/<id>/catalog.json  lexicon packs: the cleaned entries (loadCatalog reads them next to the imported books)
//   worlds/<id>/             world packs: the atlas and its pictures (an ordinary world folder, see AtlasStore)
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { strFromU8, strToU8, zipSync, type Zippable } from 'fflate';
import {
  ATLAS_LIMITS,
  FURNITURE_LIMITS,
  PACK_FORMAT,
  atlasPath,
  PACK_KINDS,
  PACK_LIMITS,
  PIN_KINDS,
  modules,
  sanitizeClassDef,
  sanitizeItemDef,
  sanitizeMonsterDef,
  sanitizeRaceDef,
  sanitizeBackgroundDef,
  sanitizeFeatDef,
  sanitizeGenSettings,
  sanitizeLanguageDef,
  type LanguageDef,
  sanitizeSpellDef,
  type BackgroundDef,
  type FeatDef,
  validateModule,
  type ClassDef,
  type ItemDef,
  type LexiconKind,
  type LexiconModule,
  type MonsterDef,
  type PackInfo,
  type PackKind,
  type RaceDef,
  type SpellDef,
  type WorldModule,
} from '@rpg/shared';
import { AtlasError, AtlasStore, DEFAULT_WORLD } from './atlas';
import { MAX_IMAGE_BYTES, catalogImagesDir, detectImage, imageProblem, isSafeImageName, pruneUploads } from './images';
import { readZip } from './zipread';

export class PackError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

/** Installed packs at most (a guard against filling the disk with many small ones). */
export const MAX_PACKS = 50;

// ---------- reading the zip ----------

const IMAGE_ENTRY = /^images\/([A-Za-z0-9][A-Za-z0-9._ -]{0,80}\.(?:png|jpe?g|gif|webp))$/i;
const KEY = /^[A-Za-z0-9_-]{1,40}$/;

interface PackMap {
  key: string;
  name: string;
  parentKey: string | null;
  kind: 'free' | 'battle';
  description: string;
  image: string | null;
  crop: unknown;
  battle: unknown;
  /** The editors' own furniture pictures: `name` is the zip's file name as the battle's furniture names it. */
  furnitureImages: { file: string; entry: string; name: string }[];
  /** The map generator's recipe (AtlasMap.gen), so a pack's generated map can be tweaked and drawn again. */
  gen: unknown;
  pins: { key: string; x: unknown; y: unknown; kind: unknown; title: unknown; note: unknown; link: string | null }[];
}

export interface CleanCatalog {
  races: RaceDef[];
  classes: ClassDef[];
  monsters: MonsterDef[];
  items: ItemDef[];
  spells: SpellDef[];
  backgrounds?: BackgroundDef[];
  feats?: FeatDef[];
  languages?: LanguageDef[];
}

/** The pictures of a catalog entry (an item or a monster) are limited tighter than a map: they are icons and portraits. */
const ENTRY_IMAGE_BYTES = 2 * 1024 * 1024;

export interface ParsedPack {
  manifest: WorldModule | LexiconModule;
  author?: string;
  license?: string;
  /** World packs: the maps as the file describes them (structure checked, values cleaned later by the atlas). */
  maps: PackMap[];
  /** The pictures the maps use, checked, by the name they have in the zip. */
  images: Map<string, { data: Buffer; ext: string }>;
  /** Lexicon packs: the cleaned entries (an entry's `image` is still the name in the zip, see installPack). */
  catalog: CleanCatalog;
  /** Lexicon packs: the pictures of the entries, checked, by their name in the zip. */
  catalogImages: Map<string, { data: Buffer; ext: string }>;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30);

function parseJson(files: Record<string, Uint8Array>, name: string): unknown {
  const f = files[name];
  if (!f) return undefined;
  try {
    return JSON.parse(strFromU8(f));
  } catch {
    throw new PackError(`A(z) ${name} nem érvényes JSON.`);
  }
}

/** Open and check a pack. Throws a PackError (whose message can be shown) for anything wrong; touches no disk. */
export function readPack(zip: Uint8Array): ParsedPack {
  const files = readZip(
    zip,
    PACK_LIMITS,
    (name) => ['pack.json', 'atlas.json', 'catalog.json'].includes(name) || IMAGE_ENTRY.test(name),
    'csomag',
    (m, s) => new PackError(m, s),
  );

  const raw = parseJson(files, 'pack.json');
  if (!isObj(raw)) throw new PackError('Hiányzik a pack.json (a csomag leírója).');
  if (raw.format !== PACK_FORMAT) throw new PackError(`Ismeretlen csomagformátum: a pack.json "format" mezője ${PACK_FORMAT} kell legyen.`);
  const kind = raw.kind as PackKind;
  if (!PACK_KINDS.includes(kind))
    throw new PackError(
      'A csomag fajtája "world" vagy "lexicon" lehet. Szabályrendszer nem telepíthető csomagból (abban kód van), azt a modules mappába kell tenni.',
    );
  const allowed = kind === 'world' ? ['pack.json', 'atlas.json'] : ['pack.json', 'catalog.json'];
  for (const name of Object.keys(files))
    if (!allowed.includes(name) && !IMAGE_ENTRY.test(name))
      throw new PackError(`Egy ${kind === 'world' ? 'világ' : 'lexikon'}-csomagban ez a fájl nem lehet: ${name.slice(0, 80)}`);

  let manifest: WorldModule | LexiconModule;
  try {
    // the importer tool a lexicon manifest could name is server code: a pack never gets one
    const m = validateModule({ ...raw, import: undefined, provides: undefined });
    if (m.kind !== 'world' && m.kind !== 'lexicon') throw new PackError('A csomag fajtája "world" vagy "lexicon" lehet.');
    manifest = m;
  } catch (e) {
    throw e instanceof PackError ? e : new PackError(`pack.json: ${(e as Error).message}`);
  }

  const out: ParsedPack = {
    manifest,
    ...(text(raw.author, 80) ? { author: text(raw.author, 80) } : {}),
    ...(text(raw.license, 120) ? { license: text(raw.license, 120) } : {}),
    maps: [],
    images: new Map(),
    catalog: { races: [], classes: [], monsters: [], items: [], spells: [], backgrounds: [], feats: [], languages: [] },
    catalogImages: new Map(),
  };

  if (manifest.kind === 'world') {
    const atlas = parseJson(files, 'atlas.json');
    if (atlas !== undefined) out.maps = parseAtlas(atlas, files, out.images);
  } else {
    const cat = parseJson(files, 'catalog.json');
    if (cat === undefined) throw new PackError('Hiányzik a catalog.json: a lexikon-csomagnak legalább egy bejegyzés kell.');
    out.catalog = cleanCatalog(manifest, cat, files, out.catalogImages);
    const provides = (['races', 'classes', 'monsters', 'items', 'spells', 'backgrounds', 'feats', 'languages'] as const).filter(
      (k) => (out.catalog[k]?.length ?? 0) > 0,
    );
    if (!provides.length) throw new PackError('A catalog.json üres: nincs benne faj, osztály, szörny, tárgy vagy varázslat.');
    manifest = { ...manifest, provides: provides as LexiconKind[] };
    out.manifest = manifest;
  }
  return out;
}

function parseAtlas(raw: unknown, files: Record<string, Uint8Array>, images: ParsedPack['images']): PackMap[] {
  const list = isObj(raw) && Array.isArray(raw.maps) ? raw.maps : null;
  if (!list) throw new PackError('Az atlas.json-ban a "maps" lista kell.');
  if (list.length > ATLAS_LIMITS.maps) throw new PackError(`Túl sok térkép (legfeljebb ${ATLAS_LIMITS.maps}).`);
  const maps: PackMap[] = [];
  const keys = new Set<string>();
  list.forEach((m, i) => {
    const where = `atlas.json maps[${i}]`;
    if (!isObj(m)) throw new PackError(`${where}: nem objektum.`);
    if (typeof m.key !== 'string' || !KEY.test(m.key)) throw new PackError(`${where}: a "key" 1-40 betű, szám, kötőjel vagy aláhúzás.`);
    if (keys.has(m.key)) throw new PackError(`${where}: kétszer szereplő "key": ${m.key}`);
    keys.add(m.key);
    const pins = Array.isArray(m.pins) ? m.pins : [];
    if (pins.length > ATLAS_LIMITS.pins) throw new PackError(`${where}: túl sok pin (legfeljebb ${ATLAS_LIMITS.pins} térképenként).`);
    /** A picture of the zip, checked by its bytes and noted for storing; the name of its entry. */
    const picture = (name: unknown, maxBytes: number): string => {
      const entry = typeof name === 'string' ? `images/${name}` : '';
      if (!IMAGE_ENTRY.test(entry) || !files[entry]) throw new PackError(`${where}: a(z) "${String(name).slice(0, 80)}" kép nincs az images mappában.`);
      if (files[entry].length > maxBytes) throw new PackError(`${entry}: a kép túl nagy (legfeljebb ${maxBytes / 1024 / 1024} MB).`);
      if (images.has(entry)) return entry;
      const data = Buffer.from(files[entry]);
      const img = detectImage(data);
      if (!img) throw new PackError(`${entry}: csak PNG, JPG, GIF vagy WebP kép lehet.`);
      const bad = imageProblem(data, img);
      if (bad) throw new PackError(`${entry}: ${bad}`);
      images.set(entry, { data, ext: img.ext });
      return entry;
    };
    const image = m.image !== undefined && m.image !== null && m.image !== '' ? picture(m.image, MAX_IMAGE_BYTES) : null;
    const furnitureImages = (Array.isArray(m.furnitureImages) ? m.furnitureImages : []).slice(0, FURNITURE_LIMITS.images).map((f) => {
      if (!isObj(f)) throw new PackError(`${where} furnitureImages: nem objektum.`);
      return { file: String(f.file), entry: picture(f.file, FURNITURE_LIMITS.imageBytes), name: text(f.name, 40) || 'Saját tárgy' };
    });
    maps.push({
      key: m.key,
      name: text(m.name, ATLAS_LIMITS.name) || 'Térkép',
      parentKey: typeof m.parentKey === 'string' && m.parentKey ? m.parentKey : null,
      kind: m.kind === 'battle' ? 'battle' : 'free',
      description: text(m.description, ATLAS_LIMITS.text),
      image,
      crop: m.crop,
      battle: m.battle,
      furnitureImages,
      gen: m.gen,
      pins: pins.map((p, j) => {
        if (!isObj(p)) throw new PackError(`${where} pins[${j}]: nem objektum.`);
        // a pin's key lets a newer version of the pack find it again; without one it is its place in the list
        const key = p.key === undefined ? `pin-${j + 1}` : p.key;
        if (typeof key !== 'string' || !KEY.test(key)) throw new PackError(`${where} pins[${j}]: a "key" 1-40 betű, szám, kötőjel vagy aláhúzás.`);
        return {
          key,
          x: p.x,
          y: p.y,
          kind: typeof p.kind === 'string' && p.kind in PIN_KINDS ? p.kind : 'place',
          title: p.title,
          note: p.note,
          link: typeof p.link === 'string' && p.link ? p.link : null,
        };
      }),
    });
  });
  for (const m of maps) {
    const pinKeys = new Set<string>();
    for (const p of m.pins) {
      if (pinKeys.has(p.key)) throw new PackError(`A(z) "${m.key}" térkép két pinjének is ez a kulcsa: ${p.key}`);
      pinKeys.add(p.key);
    }
    if (m.parentKey && !keys.has(m.parentKey)) throw new PackError(`A(z) "${m.key}" térkép szülője (${m.parentKey}) nincs a csomagban.`);
    if (m.parentKey === m.key) throw new PackError(`A(z) "${m.key}" térkép a saját szülője.`);
    for (const p of m.pins) if (p.link && !keys.has(p.link)) throw new PackError(`A(z) "${m.key}" térkép egyik pinje a nem létező "${p.link}" térképre mutat.`);
  }
  return maps;
}

function cleanCatalog(manifest: LexiconModule, raw: unknown, files: Record<string, Uint8Array>, images: ParsedPack['catalogImages']): CleanCatalog {
  if (!isObj(raw)) throw new PackError('A catalog.json nem objektum.');
  if (/^builtin$/i.test(manifest.source)) throw new PackError('A "builtin" forráskód foglalt.');
  const prefix = `pk-${manifest.id}-`;
  const used = new Set<string>();
  const idFor = (name: string): string => {
    const base = `${prefix}${slug(name) || 'bejegyzes'}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };
  const entries = (key: string): unknown[] => {
    const v = raw[key];
    if (v === undefined) return [];
    if (!Array.isArray(v)) throw new PackError(`A catalog.json "${key}" mezője lista kell legyen.`);
    if (v.length > PACK_LIMITS.lexiconEntries) throw new PackError(`Túl sok bejegyzés a(z) ${key} között (legfeljebb ${PACK_LIMITS.lexiconEntries}).`);
    return v;
  };
  const named = (e: unknown, key: string, i: number): Record<string, unknown> => {
    if (!isObj(e) || typeof e.name !== 'string' || !e.name.trim()) throw new PackError(`catalog.json ${key}[${i}]: a bejegyzésnek neve kell.`);
    return e;
  };
  const noRand = () => '';
  /** The picture an entry names: it must be in the zip and be a picture; returns the zip name, or nothing. */
  const pictureOf = (e: unknown, where: string): { image?: string } => {
    const name = isObj(e) ? e.image : undefined;
    if (name === undefined || name === null || name === '') return {};
    const entry = typeof name === 'string' ? `images/${name}` : '';
    if (!IMAGE_ENTRY.test(entry) || !files[entry]) throw new PackError(`${where}: a(z) "${String(name).slice(0, 80)}" kép nincs az images mappában.`);
    if (!images.has(entry)) {
      const data = Buffer.from(files[entry]);
      const img = detectImage(data);
      if (!img) throw new PackError(`${entry}: csak PNG, JPG, GIF vagy WebP kép lehet.`);
      if (data.length > ENTRY_IMAGE_BYTES) throw new PackError(`${entry}: a bejegyzés-kép túl nagy (legfeljebb ${ENTRY_IMAGE_BYTES / 1024 / 1024} MB).`);
      const bad = imageProblem(data, img);
      if (bad) throw new PackError(`${entry}: ${bad}`);
      images.set(entry, { data, ext: img.ext });
    }
    return { image: entry };
  };
  return {
    backgrounds: entries('backgrounds').map((e, i) => {
      named(e, 'backgrounds', i);
      return sanitizeBackgroundDef(e, idFor(String((e as { name: string }).name)), manifest.source)!;
    }),
    feats: entries('feats').map((e, i) => {
      named(e, 'feats', i);
      return sanitizeFeatDef(e, idFor(String((e as { name: string }).name)), manifest.source)!;
    }),
    languages: entries('languages').map((e, i) => {
      named(e, 'languages', i);
      return sanitizeLanguageDef(e, idFor(String((e as { name: string }).name)), manifest.source)!;
    }),
    races: entries('races').map((e, i) => {
      named(e, 'races', i);
      const r = sanitizeRaceDef(e, idFor(String((e as { name: string }).name)), manifest.source);
      if (!r) throw new PackError(`catalog.json races[${i}]: a faj nem értelmezhető.`);
      return r;
    }),
    classes: entries('classes').map((e, i) => {
      named(e, 'classes', i);
      const c = sanitizeClassDef(e, idFor(String((e as { name: string }).name)), manifest.source);
      if (!c) throw new PackError(`catalog.json classes[${i}]: az osztály nem értelmezhető.`);
      return c;
    }),
    monsters: entries('monsters').map((e, i) => {
      const m = sanitizeMonsterDef(named(e, 'monsters', i) as Partial<MonsterDef>, null, noRand);
      return { ...m, id: idFor(m.name), source: manifest.source, ...pictureOf(e, `catalog.json monsters[${i}]`) };
    }),
    items: entries('items').map((e, i) => {
      const m = sanitizeItemDef(named(e, 'items', i) as Partial<ItemDef>, null, noRand);
      return { ...m, id: idFor(m.name), source: manifest.source, ...pictureOf(e, `catalog.json items[${i}]`) };
    }),
    spells: entries('spells').map((e, i) => {
      named(e, 'spells', i);
      const s = sanitizeSpellDef(e, idFor(String((e as { name: string }).name)), manifest.source);
      if (!s) throw new PackError(`catalog.json spells[${i}]: a varázslat nem értelmezhető.`);
      return s;
    }),
  };
}

// ---------- installing ----------

const packsDir = (dataDir: string) => path.join(dataDir, 'packs');
const worldDir = (dataDir: string, id: string) => path.join(dataDir, 'worlds', id);

interface Meta {
  installedAt: number;
  installedBy?: string;
  updatedAt?: number;
  updatedBy?: string;
  author?: string;
  license?: string;
  counts: Record<string, number>;
}

function infoOf(m: WorldModule | LexiconModule, meta: Meta): PackInfo {
  return {
    kind: m.kind,
    id: m.id,
    name: m.name,
    description: m.description,
    ...(m.version ? { version: m.version } : {}),
    ...(meta.author ? { author: meta.author } : {}),
    ...(meta.license ? { license: meta.license } : {}),
    ...(m.kind === 'lexicon' ? { source: m.source } : {}),
    rules: m.rules ?? [],
    installedAt: meta.installedAt,
    ...(meta.installedBy ? { installedBy: meta.installedBy } : {}),
    ...(meta.updatedAt ? { updatedAt: meta.updatedAt } : {}),
    counts: meta.counts,
  };
}

/**
 * Bring the atlas of a world to the contents of a pack: the maps are matched by the key the pack gave them (AtlasMap.packKey), so a
 * newer version of a pack changes the maps that exist (their ids, which adventures refer to, stay), adds the new ones and removes the
 * ones the pack dropped. On a fresh atlas everything is new, which is the install. `inUse` (updates only) tells whether an adventure
 * refers to a map: such a map cannot be dropped. Pictures are written as the server's own files; `written` lists them (to delete on failure).
 */
function syncWorld(atlas: AtlasStore, pack: ParsedPack, written: string[], inUse?: (mapId: string) => boolean): Record<string, number> {
  const existing = new Map(atlas.maps.filter((m) => m.packKey).map((m) => [m.packKey!, m]));
  if (inUse) {
    if (atlas.maps.some((m) => !m.packKey))
      throw new PackError('Ezt a világot nem lehet frissíteni: a térképei a telepítéskor nem kaptak kulcsot. Töröld és telepítsd újra.', 409);
    const keys = new Set(pack.maps.map((m) => m.key));
    const busy = atlas.maps.filter((m) => !keys.has(m.packKey!) && inUse(m.id));
    if (busy.length)
      throw new PackError(
        `Az új verzió elhagyna olyan térképeket, amelyeket egy kaland használ: ${busy.map((m) => m.name).join(', ')}. Tedd bele őket a csomagba, vagy töröld előbb azt a kalandot.`,
        409,
      );
  }
  const ids = new Map<string, string>(); // key -> map id
  const stored = new Map<string, string>(); // zip image -> stored file name
  const store = (entry: string): string => {
    let file = stored.get(entry);
    if (!file) {
      const img = pack.images.get(entry)!;
      file = `${randomBytes(8).toString('hex')}.${img.ext}`;
      writeFileSync(path.join(atlas.imageDir, file), img.data);
      written.push(file);
      stored.set(entry, file);
    }
    return file;
  };
  /** The battle of a map with its furniture pointing at the stored pictures (a picture the pack does not carry: the piece is left out). */
  const battleOf = (m: PackMap, own: Map<string, string>) => {
    const b = m.battle as Record<string, unknown>;
    if (!Array.isArray(b.furniture)) return b;
    const pieces = b.furniture.filter((f) => isObj(f) && (typeof f.image !== 'string' || own.has(f.image)));
    return { ...b, furniture: pieces.map((f) => (typeof f.image === 'string' ? { ...f, image: own.get(f.image) } : f)) };
  };

  // 1. every map of the pack exists (an existing one keeps its id; a changed kind is applied)
  for (const m of pack.maps) {
    let map = existing.get(m.key);
    if (!map) {
      map = atlas.create({ name: m.name, kind: m.kind });
      atlas.setPackKey(map.id, m.key);
    } else if (map.kind !== m.kind) atlas.update(map.id, { kind: m.kind });
    ids.set(m.key, map.id);
  }
  // 2. the parents: first everything to the top, then the final place (a swap of two maps is no loop in the end)
  for (const id of ids.values()) atlas.update(id, { parentId: null });
  for (const m of pack.maps) {
    const own = new Map(m.furnitureImages.map((f) => [f.file, store(f.entry)]));
    if (own.size)
      atlas.setFurnitureImages(
        ids.get(m.key)!,
        m.furnitureImages.map((f) => ({ file: own.get(f.file)!, name: f.name })),
      );
    atlas.update(ids.get(m.key)!, {
      name: m.name,
      description: m.description,
      parentId: m.parentKey ? ids.get(m.parentKey)! : null,
      crop: (m.crop ?? null) as never,
      gen: sanitizeGenSettings(m.gen),
      ...(m.kind === 'battle' && isObj(m.battle) ? { battle: battleOf(m, own) as never } : {}),
    });
    if (m.image) atlas.setImage(ids.get(m.key)!, store(m.image)); // a map the pack gives no picture keeps the one it has
  }
  // 3. the pins (matched by key within a map), then their links, which need every map to exist
  let pins = 0;
  for (const m of pack.maps) {
    const mapId = ids.get(m.key)!;
    const have = new Map(
      atlas
        .get(mapId)!
        .pins.filter((p) => p.packKey)
        .map((p) => [p.packKey!, p]),
    );
    for (const p of m.pins) {
      let pin = have.get(p.key);
      if (!pin) {
        pin = atlas.addPin(mapId, { x: p.x, y: p.y, kind: p.kind });
        atlas.setPinPackKey(mapId, pin.id, p.key);
      }
      atlas.updatePin(mapId, pin.id, { x: p.x as number, y: p.y as number, kind: p.kind as never, title: p.title as string, note: p.note as string });
      pins++;
    }
    const keep = new Set(m.pins.map((p) => p.key));
    for (const pin of [...atlas.get(mapId)!.pins]) if (!pin.packKey || !keep.has(pin.packKey)) atlas.deletePin(mapId, pin.id);
  }
  for (const m of pack.maps) {
    const mapId = ids.get(m.key)!;
    for (const p of m.pins) {
      const pin = atlas.get(mapId)!.pins.find((x) => x.packKey === p.key)!;
      atlas.updatePin(mapId, pin.id, { linkMapId: p.link && p.link !== m.key ? ids.get(p.link)! : null });
    }
  }
  // 4. the maps the pack dropped, the deepest first (a map with children cannot go before them)
  const keys = new Set(pack.maps.map((m) => m.key));
  const depth = (id: string) => atlasPath(atlas, id).length;
  for (const m of atlas.maps.filter((x) => !keys.has(x.packKey ?? '')).sort((a, b) => depth(b.id) - depth(a.id))) atlas.remove(m.id);
  atlas.flush();
  return { maps: pack.maps.length, pins };
}

/**
 * The catalog of a lexicon pack with its pictures stored: every picture is written once into the folder of the catalog pictures under a
 * name the server makes, and the entries point to those names. `written` lists the files (to delete when the install fails).
 */
function storeCatalogImages(dataDir: string, pack: ParsedPack, written: string[]): CleanCatalog {
  const dir = catalogImagesDir(dataDir);
  const stored = new Map<string, string>();
  const swap = <T extends { image?: string }>(e: T): T => {
    if (!e.image) return e;
    let file = stored.get(e.image);
    if (!file) {
      const img = pack.catalogImages.get(e.image)!;
      file = `${randomBytes(8).toString('hex')}.${img.ext}`;
      writeFileSync(path.join(dir, file), img.data);
      written.push(file);
      stored.set(e.image, file);
    }
    return { ...e, image: file };
  };
  return { ...pack.catalog, monsters: pack.catalog.monsters.map(swap), items: pack.catalog.items.map(swap) };
}

const countsOf = (c: CleanCatalog): Record<string, number> => ({
  races: c.races.length,
  classes: c.classes.length,
  monsters: c.monsters.length,
  items: c.items.length,
  spells: c.spells.length,
  // named only when the pack has any (older packs have neither)
  ...(c.backgrounds?.length ? { backgrounds: c.backgrounds.length } : {}),
  ...(c.feats?.length ? { feats: c.feats.length } : {}),
  ...(c.languages?.length ? { languages: c.languages.length } : {}),
});

/** The picture files the installed lexicon packs use (so the sweep of the catalog pictures does not delete them). */
export function packImages(dataDir: string): Set<string> {
  const out = new Set<string>();
  for (const c of packCatalogs(dataDir)) for (const e of [...(c.monsters ?? []), ...(c.items ?? [])]) if (e.image) out.add(e.image);
  return out;
}

/**
 * Install a checked pack: files first, the module registered last. Any failure removes what this call made.
 * `by` is the installer's name, kept in the pack list.
 */
export function installPack(dataDir: string, pack: ParsedPack, by?: string): PackInfo {
  const m = pack.manifest;
  if (modules.get(m.kind, m.id)) throw new PackError(`Már van ${m.kind === 'world' ? 'világ' : 'lexikon'} ezzel az azonosítóval: ${m.id}`, 409);
  if (existsSync(path.join(packsDir(dataDir), m.id)))
    throw new PackError(`A(z) ${m.id} azonosítóhoz már tartozik egy csomag-mappa (másik fajtájú csomag vagy félbemaradt telepítés).`, 409);
  if (modules.list().filter((x) => modules.isPack(x.kind, x.id)).length >= MAX_PACKS) throw new PackError(`Legfeljebb ${MAX_PACKS} csomag telepíthető.`, 409);
  if (m.kind === 'world') {
    if (m.id === DEFAULT_WORLD) throw new PackError(`A(z) ${m.id} azonosító foglalt.`, 409);
    if (existsSync(worldDir(dataDir, m.id)) || AtlasStore.hasData(dataDir, m.id))
      throw new PackError(`A(z) ${m.id} világ adatai már léteznek, ezeket nem írom felül.`, 409);
  } else {
    const clash = (modules.list('lexicon') as LexiconModule[]).find((l) => l.source.toLowerCase() === m.source.toLowerCase());
    if (clash) throw new PackError(`A(z) "${m.source}" forráskódot már használja a(z) ${clash.id} lexikon.`, 409);
  }

  const dir = path.join(packsDir(dataDir), m.id);
  let worldMade = false;
  const writtenImages: string[] = [];
  try {
    mkdirSync(dir, { recursive: true });
    let counts: Record<string, number>;
    if (m.kind === 'world') {
      worldMade = true;
      counts = syncWorld(new AtlasStore(dataDir, m.id), pack, []);
    } else {
      const catalog = storeCatalogImages(dataDir, pack, writtenImages);
      writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify(catalog));
      counts = countsOf(catalog);
    }
    const meta: Meta = {
      installedAt: Date.now(),
      ...(by ? { installedBy: by } : {}),
      ...(pack.author ? { author: pack.author } : {}),
      ...(pack.license ? { license: pack.license } : {}),
      counts,
    };
    writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
    writeFileSync(path.join(dir, 'module.json'), JSON.stringify(m)); // last: the pack exists only from here on
    modules.registerPack(m);
    return infoOf(m, meta);
  } catch (e) {
    modules.remove(m.kind, m.id);
    rmSync(dir, { recursive: true, force: true });
    for (const f of writtenImages) rmSync(path.join(catalogImagesDir(dataDir), f), { force: true });
    if (worldMade) {
      rmSync(worldDir(dataDir, m.id), { recursive: true, force: true });
      AtlasStore.dropData(dataDir, m.id);
    }
    if (e instanceof PackError) throw e;
    if (e instanceof AtlasError) throw new PackError(`atlas.json: ${e.message}`);
    throw e;
  }
}

/**
 * A new, empty world made in the world editor. It is a world pack like an installed one (listed, exported and removed on the 📦 tab), only
 * its id is made from its name: the first free one.
 */
export function createWorld(dataDir: string, input: { name?: unknown; description?: unknown; rules?: unknown }, by?: string): PackInfo {
  const name = text(input.name, 80);
  if (!name) throw new PackError('Adj nevet a világnak.');
  if (modules.list('world').some((w) => w.name.toLowerCase() === name.toLowerCase())) throw new PackError(`Már van ilyen nevű világ: ${name}`, 409);
  const rules = Array.isArray(input.rules) ? input.rules : [];
  for (const r of rules) if (typeof r !== 'string' || !modules.get('rules', r)) throw new PackError('Nincs ilyen szabályrendszer.');
  const taken = (id: string) =>
    id === DEFAULT_WORLD ||
    !!modules.get('world', id) ||
    existsSync(path.join(packsDir(dataDir), id)) ||
    existsSync(worldDir(dataDir, id)) ||
    AtlasStore.hasData(dataDir, id);
  const base = slug(name) || 'vilag';
  let id = base;
  for (let n = 2; taken(id); n++) id = `${base}-${n}`;
  const manifest = validateModule({ kind: 'world', id, name, description: text(input.description, 600), rules }) as WorldModule;
  return installPack(
    dataDir,
    { manifest, maps: [], images: new Map(), catalog: { races: [], classes: [], monsters: [], items: [], spells: [] }, catalogImages: new Map() },
    by,
  );
}

/**
 * Update an installed pack with a newer version of it (the same kind and id). A world keeps the ids of its maps and pins (matched by
 * the keys of the pack), so the adventures that play in it go on; a lexicon is replaced as a whole (the entry ids come from the names,
 * so an entry that keeps its name keeps its id). Everything or nothing: on a failure the old version is back.
 * `mapInUse` tells whether an adventure refers to a map of the world (such a map cannot be dropped).
 */
export function updatePack(
  dataDir: string,
  pack: ParsedPack,
  ctx: { atlasOf: (worldId: string) => AtlasStore; mapInUse: (worldId: string, mapId: string) => boolean; by?: string },
): PackInfo {
  const m = pack.manifest;
  const old = modules.get(m.kind, m.id) as WorldModule | LexiconModule | undefined;
  if (!old || !modules.isPack(m.kind, m.id))
    throw new PackError(
      `Nincs telepített ${m.kind === 'world' ? 'világ' : 'lexikon'}-csomag ezzel az azonosítóval: ${m.id}. A repó moduljait nem lehet csomaggal frissíteni.`,
      404,
    );
  if (old.kind === 'lexicon' && m.kind === 'lexicon' && old.source.toLowerCase() !== m.source.toLowerCase())
    throw new PackError(`A forráskód nem változhat (${old.source} → ${m.source}): a meglévő bejegyzések gazdátlanok lennének.`, 409);

  const dir = path.join(packsDir(dataDir), m.id);
  const oldMeta = readMeta(dataDir, m.id);
  const oldFiles = {
    module: readFileSync(path.join(dir, 'module.json'), 'utf8'),
    meta: JSON.stringify(oldMeta),
    catalog: m.kind === 'lexicon' && existsSync(path.join(dir, 'catalog.json')) ? readFileSync(path.join(dir, 'catalog.json'), 'utf8') : null,
  };
  const atlas = m.kind === 'world' ? ctx.atlasOf(m.id) : null;
  const snapshot = atlas?.snapshot();
  const written: string[] = [];
  try {
    let counts: Record<string, number>;
    if (atlas) counts = syncWorld(atlas, pack, written, (mapId) => ctx.mapInUse(m.id, mapId));
    else {
      const catalog = storeCatalogImages(dataDir, pack, written);
      writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify(catalog));
      counts = countsOf(catalog);
    }
    const meta: Meta = {
      ...oldMeta,
      updatedAt: Date.now(),
      ...(ctx.by ? { updatedBy: ctx.by } : {}),
      ...(pack.author ? { author: pack.author } : {}),
      ...(pack.license ? { license: pack.license } : {}),
      counts,
    };
    writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
    writeFileSync(path.join(dir, 'module.json'), JSON.stringify(m));
    modules.registerPack(m);
    // the pictures the old version had and the new one replaced are garbage now
    if (atlas) pruneUploads(atlas.imageDir, atlas.usedFiles());
    return infoOf(m, meta);
  } catch (e) {
    if (atlas && snapshot) {
      atlas.restore(snapshot);
      atlas.flush();
      for (const f of written) rmSync(path.join(atlas.imageDir, f), { force: true });
    }
    writeFileSync(path.join(dir, 'module.json'), oldFiles.module);
    writeFileSync(path.join(dir, 'meta.json'), oldFiles.meta);
    if (oldFiles.catalog !== null) writeFileSync(path.join(dir, 'catalog.json'), oldFiles.catalog);
    if (!atlas) for (const f of written) rmSync(path.join(catalogImagesDir(dataDir), f), { force: true });
    modules.registerPack(old);
    if (e instanceof PackError) throw e;
    if (e instanceof AtlasError) throw new PackError(`atlas.json: ${e.message}`);
    throw e;
  }
}

/** Register the installed packs at startup (after the modules of the repository). Unfinished installs are cleaned away. */
export function loadPacks(dataDir: string): { loaded: string[]; skipped: { folder: string; reason: string }[] } {
  const out = { loaded: [] as string[], skipped: [] as { folder: string; reason: string }[] };
  const root = packsDir(dataDir);
  if (!existsSync(root)) return out;
  for (const folder of readdirSync(root).sort()) {
    const dir = path.join(root, folder);
    const manifest = path.join(dir, 'module.json');
    try {
      if (!existsSync(manifest)) {
        // the install stopped half way (power loss): nothing of it is usable, and the world folder it started is its own
        rmSync(dir, { recursive: true, force: true });
        if (/^[a-z0-9][a-z0-9-]{0,40}$/.test(folder) && folder !== DEFAULT_WORLD) {
          rmSync(worldDir(dataDir, folder), { recursive: true, force: true });
          AtlasStore.dropData(dataDir, folder);
        }
        out.skipped.push({ folder, reason: 'félbemaradt telepítés, törölve' });
        continue;
      }
      const m = validateModule(JSON.parse(readFileSync(manifest, 'utf8')));
      if (m.kind !== 'world' && m.kind !== 'lexicon') throw new PackError('csak világ vagy lexikon lehet');
      if (m.id !== folder) throw new PackError('a mappa neve nem egyezik az azonosítóval');
      if (modules.get(m.kind, m.id)) throw new PackError('a repó már tartalmaz ilyen modult');
      if (m.kind === 'lexicon' && !(modules.list('lexicon') as LexiconModule[]).every((l) => l.source.toLowerCase() !== m.source.toLowerCase()))
        throw new PackError('a forráskód már foglalt');
      modules.registerPack(m);
      out.loaded.push(`${m.kind}:${m.id}`);
    } catch (e) {
      out.skipped.push({ folder, reason: e instanceof Error ? e.message : String(e) });
      console.warn(`[csomag] kihagyva: ${folder}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return out;
}

function readMeta(dataDir: string, id: string): Meta {
  try {
    return JSON.parse(readFileSync(path.join(packsDir(dataDir), id, 'meta.json'), 'utf8')) as Meta;
  } catch {
    return { installedAt: 0, counts: {} };
  }
}

export function listPacks(dataDir: string): PackInfo[] {
  return (modules.list() as (WorldModule | LexiconModule)[])
    .filter((m) => (m.kind === 'world' || m.kind === 'lexicon') && modules.isPack(m.kind, m.id))
    .map((m) => infoOf(m, readMeta(dataDir, m.id)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Remove an installed pack (the data of a world pack goes with it). `worldInUse` tells whether an adventure plays in the world. */
export function removePack(dataDir: string, kind: PackKind, id: string, worldInUse: (worldId: string) => boolean): void {
  if (!modules.isPack(kind, id)) throw new PackError('Csak telepített csomagot lehet eltávolítani; a repó moduljait nem.', 404);
  if (kind === 'world' && worldInUse(id)) throw new PackError('Ezt a világot egy kaland használja: előbb azt kell törölni.', 409);
  modules.remove(kind, id);
  rmSync(path.join(packsDir(dataDir), id), { recursive: true, force: true });
  if (kind === 'world') {
    rmSync(worldDir(dataDir, id), { recursive: true, force: true });
    AtlasStore.dropData(dataDir, id);
  }
}

// ---------- exporting ----------

/** What an export may say about itself instead of what the module says (a repo world becomes a pack of its own: another id, name, version). */
export interface ExportAs {
  id?: string;
  name?: string;
  description?: string;
  version?: string;
  author?: string;
  license?: string;
  /** Ids the world is known by on the server it was made on (a world pack of "azeroth" lists it: adventure files made there find this world). */
  aliases?: string[];
  /** A world pack: the lexicon packs (ids) the world is made of; the world's tables and characters get their books. */
  lexicons?: string[];
}

/** A world (any one) or an installed lexicon pack as a pack zip. `atlasOf` gives the live atlas of the world. */
export function exportPack(dataDir: string, kind: PackKind, id: string, atlasOf: (worldId: string) => AtlasStore, as: ExportAs = {}): Buffer {
  const mod = modules.get(kind, id) as WorldModule | LexiconModule | undefined;
  if (!mod) throw new PackError('Nincs ilyen modul.', 404);
  const meta = readMeta(dataDir, id);
  const manifest: Record<string, unknown> = {
    format: PACK_FORMAT,
    kind,
    id,
    name: mod.name,
    description: mod.description,
    ...(mod.version ? { version: mod.version } : {}),
    ...(meta.author ? { author: meta.author } : {}),
    ...(meta.license ? { license: meta.license } : {}),
    ...(mod.rules?.length ? { rules: mod.rules } : {}),
    ...(mod.kind === 'world' && mod.aliases?.length ? { aliases: mod.aliases } : {}),
    // the books an editor put together for it, else the manifest's own
    ...(mod.kind === 'world' && modules.booksOf(id).length ? { lexicons: modules.booksOf(id) } : {}),
    ...(mod.kind === 'lexicon' ? { source: mod.source } : {}),
  };
  for (const [k, v] of Object.entries(as)) {
    if (typeof v === 'string' && v.trim()) manifest[k] = v.trim();
    else if (Array.isArray(v) && v.length) manifest[k] = v;
  }
  const zip: Zippable = { 'pack.json': strToU8(JSON.stringify(manifest, null, 2)) };
  if (kind === 'world') {
    const atlas = atlasOf(id);
    atlas.flush();
    let bytes = 0;
    const keyOf = (mapId: string) => atlas.get(mapId)?.packKey ?? mapId; // the key the pack gave a map, else its id
    /** Put a stored picture into the zip; false = the file is not there. */
    const pack = (file: string): boolean => {
      if (!isSafeImageName(file) || !existsSync(path.join(atlas.imageDir, file))) return false;
      if (!(`images/${file}` in zip)) {
        const data = readFileSync(path.join(atlas.imageDir, file));
        bytes += data.length;
        if (bytes > PACK_LIMITS.totalBytes - 1024 * 1024) throw new PackError('A világ képei együtt túl nagyok egy csomaghoz.', 413);
        zip[`images/${file}`] = [new Uint8Array(data), { level: 0 }]; // pictures are already compressed
      }
      return true;
    };
    const maps = atlas.maps.map((m) => {
      const image = m.file && pack(m.file) ? m.file : undefined;
      const furnitureImages = m.kind === 'battle' ? (m.furnitureImages ?? []).filter((i) => pack(i.file)) : [];
      return {
        key: keyOf(m.id),
        name: m.name,
        parentKey: m.parentId ? keyOf(m.parentId) : null,
        kind: m.kind,
        description: m.description,
        ...(image ? { image } : {}),
        ...(m.crop ? { crop: m.crop } : {}),
        ...(m.gen ? { gen: m.gen } : {}),
        ...(m.kind === 'battle' && m.battle ? { battle: m.battle } : {}),
        ...(furnitureImages.length ? { furnitureImages } : {}),
        pins: m.pins.map((p) => ({
          key: p.packKey ?? p.id,
          x: p.x,
          y: p.y,
          kind: p.kind,
          title: p.title,
          note: p.note,
          ...(p.linkMapId ? { link: keyOf(p.linkMapId) } : {}),
        })),
      };
    });
    zip['atlas.json'] = strToU8(JSON.stringify({ maps }));
  } else {
    if (!modules.isPack('lexicon', id)) throw new PackError('Csak telepített lexikon-csomagot lehet kivinni (a repó könyvei az importerből jönnek).', 400);
    const catalog = JSON.parse(readFileSync(path.join(packsDir(dataDir), id, 'catalog.json'), 'utf8')) as CleanCatalog;
    for (const e of [...(catalog.monsters ?? []), ...(catalog.items ?? [])]) {
      if (!e.image) continue;
      const from = path.join(catalogImagesDir(dataDir), e.image);
      if (isSafeImageName(e.image) && existsSync(from)) {
        if (!(`images/${e.image}` in zip)) zip[`images/${e.image}`] = [new Uint8Array(readFileSync(from)), { level: 0 }];
      } else delete e.image; // a picture that is gone is no picture
    }
    zip['catalog.json'] = strToU8(JSON.stringify(catalog));
  }
  return Buffer.from(zipSync(zip));
}

/** The cleaned catalogs of the installed lexicon packs (loadCatalog merges them next to the imported books). */
export function packCatalogs(dataDir: string): Partial<CleanCatalog>[] {
  const root = packsDir(dataDir);
  if (!existsSync(root)) return [];
  const out: Partial<CleanCatalog>[] = [];
  for (const folder of readdirSync(root).sort()) {
    if (!modules.isPack('lexicon', folder)) continue; // only what loadPacks / installPack registered
    try {
      out.push(JSON.parse(readFileSync(path.join(root, folder, 'catalog.json'), 'utf8')));
    } catch (e) {
      console.warn(`[csomag] a(z) ${folder} katalógusa nem olvasható:`, (e as Error).message);
    }
  }
  return out;
}
