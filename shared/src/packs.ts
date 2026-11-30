// Data packs: a world or a lexicon shipped as one .zip file. A pack is DATA ONLY (JSON and pictures), never code: the
// server reads it, cleans every field through the same sanitizers the editors use, and refuses anything it does not know.
//
//   pack.json     the manifest: { format: 1, kind: "world" | "lexicon", id, name, description, version?, author?, license?, source?, rules? }
//   atlas.json    (world)   { maps: [{ key, name, parentKey, kind, description, image, crop, battle, pins: [{ x, y, kind, title, note, link }] }] }
//   catalog.json  (lexicon) { monsters: [...], items: [...], spells: [...] }
//   images/<file> pictures the atlas maps name (png, jpg, gif, webp)

export const PACK_FORMAT = 1;

export const PACK_LIMITS = {
  /** The zip file as uploaded. */
  zipBytes: 64 * 1024 * 1024,
  /** Entries in the archive. */
  entries: 2000,
  /** Everything unpacked together (the guard against a zip bomb). */
  totalBytes: 200 * 1024 * 1024,
  /** One unpacked file. */
  fileBytes: 16 * 1024 * 1024,
  /** Entries of one kind in a lexicon. */
  lexiconEntries: 2000,
} as const;

export type PackKind = 'world' | 'lexicon';
export const PACK_KINDS: PackKind[] = ['world', 'lexicon'];

/** What the pack list shows about an installed pack. */
export interface PackInfo {
  kind: PackKind;
  id: string;
  name: string;
  description: string;
  version?: string;
  author?: string;
  license?: string;
  /** Lexicons: the source code of the entries. */
  source?: string;
  rules: string[];
  installedAt: number;
  installedBy?: string;
  /** The last update of the pack (absent = never updated). */
  updatedAt?: number;
  /** maps / pins / monsters / items / spells */
  counts: Record<string, number>;
}
