// Opening a zip file that came from outside, safely: the same rules for data packs and for adventure files. Nothing is trusted: the
// entry count, the name of every entry (a strict list, never a path), the size of every file and of the whole are checked BEFORE
// anything is inflated, and what really came out is measured again afterwards (a zip header only claims a size).
import { unzipSync } from 'fflate';

export interface ZipLimits {
  /** The zip file as uploaded. */
  zipBytes: number;
  /** Entries in the archive (folders and clutter included). */
  entries: number;
  /** One unpacked file. */
  fileBytes: number;
  /** Everything unpacked together (the guard against a zip bomb). */
  totalBytes: number;
}

const MB = 1024 * 1024;
const JUNK_ENTRY = /^(__MACOSX\/|.*(^|\/)\.DS_Store$|.*(^|\/)Thumbs\.db$)/;

/**
 * Unpack `zip` into name -> bytes. `allowed` decides which names may be in the archive (anything else refuses the whole archive);
 * folder entries and the clutter operating systems add (`__MACOSX/`, `.DS_Store`, `Thumbs.db`) are skipped. `noun` is how the
 * archive is called in the messages ("csomag", "kaland-fájl"); `fail` makes the error to throw (its text can be shown to the user).
 */
export function readZip(
  zip: Uint8Array,
  limits: ZipLimits,
  allowed: (name: string) => boolean,
  noun: string,
  fail: (message: string, status?: number) => Error,
): Record<string, Uint8Array> {
  if (zip.length > limits.zipBytes) throw fail(`A ${noun} túl nagy (legfeljebb ${limits.zipBytes / MB} MB lehet).`, 413);
  if (zip.length < 22 || zip[0] !== 0x50 || zip[1] !== 0x4b) throw fail('Ez nem zip fájl.');

  let files: Record<string, Uint8Array>;
  let count = 0;
  let total = 0;
  const seen = new Set<string>();
  try {
    files = unzipSync(zip, {
      // runs for every entry BEFORE it is inflated: anything refused here is never unpacked
      filter(f) {
        if (++count > limits.entries) throw fail(`Túl sok fájl a ${noun}ban (legfeljebb ${limits.entries}).`);
        if (f.name.endsWith('/') || JUNK_ENTRY.test(f.name)) return false;
        if (seen.has(f.name)) throw fail(`Kétszer szereplő fájl a ${noun}ban: ${f.name.slice(0, 80)}`);
        seen.add(f.name);
        if (!allowed(f.name)) throw fail(`A ${noun}ban nem engedélyezett fájl van: ${f.name.slice(0, 80)}`);
        if (f.originalSize > limits.fileBytes) throw fail(`A(z) ${f.name.slice(0, 80)} túl nagy (legfeljebb ${limits.fileBytes / MB} MB lehet).`);
        total += f.originalSize;
        if (total > limits.totalBytes) throw fail(`A kicsomagolt ${noun} túl nagy (legfeljebb ${limits.totalBytes / MB} MB lehet).`);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof Error && 'status' in e) throw e; // our own refusal
    throw fail('A zip fájl sérült vagy nem olvasható.');
  }
  let real = 0;
  for (const [name, data] of Object.entries(files)) {
    real += data.length;
    if (data.length > limits.fileBytes || real > limits.totalBytes)
      throw fail(`A(z) ${name.slice(0, 80)} a jelzettnél jóval nagyobb: a ${noun} nem fogadható el.`);
  }
  return files;
}
