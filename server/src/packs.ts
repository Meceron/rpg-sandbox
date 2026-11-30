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
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import {
  ATLAS_LIMITS,
  PACK_FORMAT,
  PACK_KINDS,
  PACK_LIMITS,
  PIN_KINDS,
  modules,
  sanitizeItemDef,
  sanitizeMonsterDef,
  sanitizeSpellDef,
  validateModule,
  type ItemDef,
  type LexiconKind,
  type LexiconModule,
  type MonsterDef,
  type PackInfo,
  type PackKind,
  type SpellDef,
  type WorldModule,
} from '@rpg/shared';
import { AtlasError, AtlasStore, DEFAULT_WORLD } from './atlas';
import { MAX_IMAGE_BYTES, detectImage, imageProblem } from './images';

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
const JUNK_ENTRY = /^(__MACOSX\/|.*(^|\/)\.DS_Store$|.*(^|\/)Thumbs\.db$)/;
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
  pins: { x: unknown; y: unknown; kind: unknown; title: unknown; note: unknown; link: string | null }[];
}

interface CleanCatalog {
  monsters: MonsterDef[];
  items: ItemDef[];
  spells: SpellDef[];
}

export interface ParsedPack {
  manifest: WorldModule | LexiconModule;
  author?: string;
  license?: string;
  /** World packs: the maps as the file describes them (structure checked, values cleaned later by the atlas). */
  maps: PackMap[];
  /** The pictures the maps use, checked, by the name they have in the zip. */
  images: Map<string, { data: Buffer; ext: string }>;
  /** Lexicon packs: the cleaned entries. */
  catalog: CleanCatalog;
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
  if (zip.length > PACK_LIMITS.zipBytes) throw new PackError(`A csomag túl nagy (legfeljebb ${PACK_LIMITS.zipBytes / 1024 / 1024} MB lehet).`, 413);
  if (zip.length < 22 || zip[0] !== 0x50 || zip[1] !== 0x4b) throw new PackError('Ez nem zip fájl.');

  let files: Record<string, Uint8Array>;
  let count = 0;
  let total = 0;
  const seen = new Set<string>();
  try {
    files = unzipSync(zip, {
      // runs for every entry BEFORE it is inflated: anything refused here is never unpacked
      filter(f) {
        if (++count > PACK_LIMITS.entries) throw new PackError(`Túl sok fájl a csomagban (legfeljebb ${PACK_LIMITS.entries}).`);
        if (f.name.endsWith('/') || JUNK_ENTRY.test(f.name)) return false; // folders and the clutter operating systems add
        if (seen.has(f.name)) throw new PackError(`Kétszer szereplő fájl a csomagban: ${f.name.slice(0, 80)}`);
        seen.add(f.name);
        if (!['pack.json', 'atlas.json', 'catalog.json'].includes(f.name) && !IMAGE_ENTRY.test(f.name)) throw new PackError(`A csomagban nem engedélyezett fájl van: ${f.name.slice(0, 80)}`);
        if (f.originalSize > PACK_LIMITS.fileBytes) throw new PackError(`A(z) ${f.name.slice(0, 80)} túl nagy (legfeljebb ${PACK_LIMITS.fileBytes / 1024 / 1024} MB lehet).`);
        total += f.originalSize;
        if (total > PACK_LIMITS.totalBytes) throw new PackError(`A kicsomagolt csomag túl nagy (legfeljebb ${PACK_LIMITS.totalBytes / 1024 / 1024} MB lehet).`);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof PackError) throw e;
    throw new PackError('A zip fájl sérült vagy nem olvasható.');
  }
  // the sizes in a zip header are only a claim: what really came out is what counts
  let real = 0;
  for (const [name, data] of Object.entries(files)) {
    real += data.length;
    if (data.length > PACK_LIMITS.fileBytes || real > PACK_LIMITS.totalBytes) throw new PackError(`A(z) ${name.slice(0, 80)} a jelzettnél jóval nagyobb: a csomag nem fogadható el.`);
  }

  const raw = parseJson(files, 'pack.json');
  if (!isObj(raw)) throw new PackError('Hiányzik a pack.json (a csomag leírója).');
  if (raw.format !== PACK_FORMAT) throw new PackError(`Ismeretlen csomagformátum: a pack.json "format" mezője ${PACK_FORMAT} kell legyen.`);
  const kind = raw.kind as PackKind;
  if (!PACK_KINDS.includes(kind)) throw new PackError('A csomag fajtája "world" vagy "lexicon" lehet. Szabályrendszer nem telepíthető csomagból (abban kód van), azt a modules mappába kell tenni.');
  const allowed = kind === 'world' ? ['pack.json', 'atlas.json'] : ['pack.json', 'catalog.json'];
  for (const name of Object.keys(files)) if (!allowed.includes(name) && !(kind === 'world' && IMAGE_ENTRY.test(name))) throw new PackError(`Egy ${kind === 'world' ? 'világ' : 'lexikon'}-csomagban ez a fájl nem lehet: ${name.slice(0, 80)}`);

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
    catalog: { monsters: [], items: [], spells: [] },
  };

  if (manifest.kind === 'world') {
    const atlas = parseJson(files, 'atlas.json');
    if (atlas !== undefined) out.maps = parseAtlas(atlas, files, out.images);
  } else {
    const cat = parseJson(files, 'catalog.json');
    if (cat === undefined) throw new PackError('Hiányzik a catalog.json: a lexikon-csomagnak legalább egy bejegyzés kell.');
    out.catalog = cleanCatalog(manifest, cat);
    const provides = (['monsters', 'items', 'spells'] as const).filter((k) => out.catalog[k].length > 0);
    if (!provides.length) throw new PackError('A catalog.json üres: nincs benne szörny, tárgy vagy varázslat.');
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
    let image: string | null = null;
    if (m.image !== undefined && m.image !== null && m.image !== '') {
      const entry = typeof m.image === 'string' ? `images/${m.image}` : '';
      if (!IMAGE_ENTRY.test(entry) || !files[entry]) throw new PackError(`${where}: a(z) "${String(m.image).slice(0, 80)}" kép nincs az images mappában.`);
      image = entry;
      if (!images.has(entry)) {
        const data = Buffer.from(files[entry]);
        const img = detectImage(data);
        if (!img) throw new PackError(`${entry}: csak PNG, JPG, GIF vagy WebP kép lehet.`);
        if (data.length > MAX_IMAGE_BYTES) throw new PackError(`${entry}: a kép túl nagy (legfeljebb ${MAX_IMAGE_BYTES / 1024 / 1024} MB).`);
        const bad = imageProblem(data, img);
        if (bad) throw new PackError(`${entry}: ${bad}`);
        images.set(entry, { data, ext: img.ext });
      }
    }
    maps.push({
      key: m.key,
      name: text(m.name, ATLAS_LIMITS.name) || 'Térkép',
      parentKey: typeof m.parentKey === 'string' && m.parentKey ? m.parentKey : null,
      kind: m.kind === 'battle' ? 'battle' : 'free',
      description: text(m.description, ATLAS_LIMITS.text),
      image,
      crop: m.crop,
      battle: m.battle,
      pins: pins.map((p, j) => {
        if (!isObj(p)) throw new PackError(`${where} pins[${j}]: nem objektum.`);
        return { x: p.x, y: p.y, kind: typeof p.kind === 'string' && p.kind in PIN_KINDS ? p.kind : 'place', title: p.title, note: p.note, link: typeof p.link === 'string' && p.link ? p.link : null };
      }),
    });
  });
  for (const m of maps) {
    if (m.parentKey && !keys.has(m.parentKey)) throw new PackError(`A(z) "${m.key}" térkép szülője (${m.parentKey}) nincs a csomagban.`);
    if (m.parentKey === m.key) throw new PackError(`A(z) "${m.key}" térkép a saját szülője.`);
    for (const p of m.pins) if (p.link && !keys.has(p.link)) throw new PackError(`A(z) "${m.key}" térkép egyik pinje a nem létező "${p.link}" térképre mutat.`);
  }
  return maps;
}

function cleanCatalog(manifest: LexiconModule, raw: unknown): CleanCatalog {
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
  return {
    monsters: entries('monsters').map((e, i) => {
      const m = sanitizeMonsterDef(named(e, 'monsters', i) as Partial<MonsterDef>, null, noRand);
      return { ...m, id: idFor(m.name), source: manifest.source };
    }),
    items: entries('items').map((e, i) => {
      const m = sanitizeItemDef(named(e, 'items', i) as Partial<ItemDef>, null, noRand);
      return { ...m, id: idFor(m.name), source: manifest.source };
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
    counts: meta.counts,
  };
}

/** Build the atlas of a world pack in a fresh world folder. Returns the counts. */
function buildWorld(dataDir: string, pack: ParsedPack): Record<string, number> {
  const id = pack.manifest.id;
  const atlas = new AtlasStore(dataDir, id);
  const ids = new Map<string, string>();
  const stored = new Map<string, string>(); // zip image -> stored file name
  for (const m of pack.maps) ids.set(m.key, atlas.create({ name: m.name, kind: m.kind }).id);
  let pins = 0;
  for (const m of pack.maps) {
    const mapId = ids.get(m.key)!;
    atlas.update(mapId, {
      description: m.description,
      parentId: m.parentKey ? ids.get(m.parentKey)! : null,
      ...(m.crop !== undefined && m.crop !== null ? { crop: m.crop as never } : {}),
      ...(m.kind === 'battle' && isObj(m.battle) ? { battle: m.battle as never } : {}),
    });
    if (m.image) {
      let file = stored.get(m.image);
      if (!file) {
        const img = pack.images.get(m.image)!;
        file = `${randomBytes(8).toString('hex')}.${img.ext}`;
        writeFileSync(path.join(atlas.imageDir, file), img.data);
        stored.set(m.image, file);
      }
      atlas.setImage(mapId, file);
    }
  }
  for (const m of pack.maps) {
    const mapId = ids.get(m.key)!;
    for (const p of m.pins) {
      const pin = atlas.addPin(mapId, { x: p.x, y: p.y, kind: p.kind });
      atlas.updatePin(mapId, pin.id, { title: p.title as string, note: p.note as string, linkMapId: p.link && p.link !== m.key ? ids.get(p.link)! : null });
      pins++;
    }
  }
  atlas.flush();
  return { maps: pack.maps.length, pins };
}

/**
 * Install a checked pack: files first, the module registered last. Any failure removes what this call made.
 * `by` is the installer's name, kept in the pack list.
 */
export function installPack(dataDir: string, pack: ParsedPack, by?: string): PackInfo {
  const m = pack.manifest;
  if (modules.get(m.kind, m.id)) throw new PackError(`Már van ${m.kind === 'world' ? 'világ' : 'lexikon'} ezzel az azonosítóval: ${m.id}`, 409);
  if (existsSync(path.join(packsDir(dataDir), m.id))) throw new PackError(`A(z) ${m.id} azonosítóhoz már tartozik egy csomag-mappa (másik fajtájú csomag vagy félbemaradt telepítés).`, 409);
  if (modules.list().filter((x) => modules.isPack(x.kind, x.id)).length >= MAX_PACKS) throw new PackError(`Legfeljebb ${MAX_PACKS} csomag telepíthető.`, 409);
  if (m.kind === 'world') {
    if (m.id === DEFAULT_WORLD) throw new PackError(`A(z) ${m.id} azonosító foglalt.`, 409);
    if (existsSync(worldDir(dataDir, m.id)) || AtlasStore.hasData(dataDir, m.id)) throw new PackError(`A(z) ${m.id} világ adatai már léteznek, ezeket nem írom felül.`, 409);
  } else {
    const clash = (modules.list('lexicon') as LexiconModule[]).find((l) => l.source.toLowerCase() === m.source.toLowerCase());
    if (clash) throw new PackError(`A(z) "${m.source}" forráskódot már használja a(z) ${clash.id} lexikon.`, 409);
  }

  const dir = path.join(packsDir(dataDir), m.id);
  let worldMade = false;
  try {
    mkdirSync(dir, { recursive: true });
    let counts: Record<string, number>;
    if (m.kind === 'world') {
      worldMade = true;
      counts = buildWorld(dataDir, pack);
    } else {
      writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify(pack.catalog));
      counts = { monsters: pack.catalog.monsters.length, items: pack.catalog.items.length, spells: pack.catalog.spells.length };
    }
    const meta: Meta = { installedAt: Date.now(), ...(by ? { installedBy: by } : {}), ...(pack.author ? { author: pack.author } : {}), ...(pack.license ? { license: pack.license } : {}), counts };
    writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
    writeFileSync(path.join(dir, 'module.json'), JSON.stringify(m)); // last: the pack exists only from here on
    modules.registerPack(m);
    return infoOf(m, meta);
  } catch (e) {
    modules.remove(m.kind, m.id);
    rmSync(dir, { recursive: true, force: true });
    if (worldMade) {
      rmSync(worldDir(dataDir, m.id), { recursive: true, force: true });
      AtlasStore.dropData(dataDir, m.id);
    }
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
      if (m.kind === 'lexicon' && !(modules.list('lexicon') as LexiconModule[]).every((l) => l.source.toLowerCase() !== m.source.toLowerCase())) throw new PackError('a forráskód már foglalt');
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

/** A world (any one) or an installed lexicon pack as a pack zip. `atlasOf` gives the live atlas of the world. */
export function exportPack(dataDir: string, kind: PackKind, id: string, atlasOf: (worldId: string) => AtlasStore): Buffer {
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
    ...(mod.kind === 'lexicon' ? { source: mod.source } : {}),
  };
  const zip: Zippable = { 'pack.json': strToU8(JSON.stringify(manifest, null, 2)) };
  if (kind === 'world') {
    const atlas = atlasOf(id);
    atlas.flush();
    let bytes = 0;
    const maps = atlas.maps.map((m) => {
      let image: string | undefined;
      if (m.file && /^[a-f0-9]{16}\.(png|jpg|gif|webp)$/.test(m.file) && existsSync(path.join(atlas.imageDir, m.file))) {
        image = m.file;
        if (!(`images/${m.file}` in zip)) {
          const data = readFileSync(path.join(atlas.imageDir, m.file));
          bytes += data.length;
          if (bytes > PACK_LIMITS.totalBytes - 1024 * 1024) throw new PackError('A világ képei együtt túl nagyok egy csomaghoz.', 413);
          zip[`images/${m.file}`] = [new Uint8Array(data), { level: 0 }]; // pictures are already compressed
        }
      }
      return {
        key: m.id,
        name: m.name,
        parentKey: m.parentId,
        kind: m.kind,
        description: m.description,
        ...(image ? { image } : {}),
        ...(m.crop ? { crop: m.crop } : {}),
        ...(m.kind === 'battle' && m.battle ? { battle: m.battle } : {}),
        pins: m.pins.map((p) => ({ x: p.x, y: p.y, kind: p.kind, title: p.title, note: p.note, ...(p.linkMapId ? { link: p.linkMapId } : {}) })),
      };
    });
    zip['atlas.json'] = strToU8(JSON.stringify({ maps }));
  } else {
    if (!modules.isPack('lexicon', id)) throw new PackError('Csak telepített lexikon-csomagot lehet kivinni (a repó könyvei az importerből jönnek).', 400);
    zip['catalog.json'] = new Uint8Array(readFileSync(path.join(packsDir(dataDir), id, 'catalog.json')));
  }
  return Buffer.from(zipSync(zip));
}

/** The cleaned catalogs of the installed lexicon packs (loadCatalog merges them next to the imported books). */
export function packCatalogs(dataDir: string): Partial<{ monsters: MonsterDef[]; items: ItemDef[]; spells: SpellDef[] }>[] {
  const root = packsDir(dataDir);
  if (!existsSync(root)) return [];
  const out: Partial<{ monsters: MonsterDef[]; items: ItemDef[]; spells: SpellDef[] }>[] = [];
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
