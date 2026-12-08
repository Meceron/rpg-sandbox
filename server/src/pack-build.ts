// Building the two zips of a game system out of a server's data: the world pack (an atlas: maps, pins, pictures) and the rules pack
// (a lexicon: races, classes, monsters, items, spells). A fresh install is the bare framework; its admin installs these zips.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { PACK_FORMAT, catalogFor, getRuleset, type Catalog } from '@rpg/shared';
import { PackError, exportPack, readPack, type CleanCatalog, type ExportAs } from './packs';
import { catalogImagesDir, isSafeImageName } from './images';
import type { AtlasStore } from './atlas';

export interface BuiltPack {
  file: string;
  zip: Buffer;
  /** What readPack saw in it (the zip was read back with the very code the installer uses). */
  counts: Record<string, number>;
}

/** A repo world (its atlas as it is now) as a pack with an id of its own. The zip is read back before it is returned: what comes out installs. */
export function buildWorldPack(dataDir: string, worldId: string, atlasOf: (id: string) => AtlasStore, as: ExportAs & { id: string; name: string }): BuiltPack {
  const zip = exportPack(dataDir, 'world', worldId, atlasOf, as);
  return { file: `${as.id}.zip`, zip, counts: check(zip, 'world', as.id) };
}

/**
 * The part of a catalog a table of this rule set sees (its books, the items and spells of its item / spell sources), without the built-in
 * fallback entries and the entries of installed packs, as a lexicon pack with a source code of its own.
 */
export function buildLexiconPack(
  dataDir: string,
  catalog: Catalog,
  rulesetId: string,
  info: { id: string; name: string; description: string; source: string; version?: string; author?: string; license?: string; rules: string[] },
): BuiltPack {
  const rs = getRuleset(rulesetId);
  const own = catalogFor(catalog, rs.sources, rs.itemSources, rs.spellSources);
  const mine = <T extends { id: string; source: string }>(list: T[]): T[] =>
    list.filter((e) => e.source.toLowerCase() !== 'builtin' && !e.id.startsWith('pk-'));
  return buildLexiconPackFrom(
    dataDir,
    {
      races: mine(own.races),
      classes: mine(own.classes),
      monsters: mine(own.monsters),
      items: mine(own.items),
      spells: mine(own.spells),
      backgrounds: mine(own.backgrounds ?? []),
      feats: mine(own.feats ?? []),
      languages: mine(own.languages ?? []),
    },
    info,
  );
}

/** A lexicon pack of exactly these entries (their `source` and `id` are replaced at install time by the pack's own). */
export function buildLexiconPackFrom(
  dataDir: string,
  clean: CleanCatalog,
  info: { id: string; name: string; description: string; source: string; version?: string; author?: string; license?: string; rules: string[] },
): BuiltPack {
  const manifest: Record<string, unknown> = {
    format: PACK_FORMAT,
    kind: 'lexicon',
    id: info.id,
    name: info.name,
    description: info.description,
    source: info.source,
    ...(info.version ? { version: info.version } : {}),
    ...(info.author ? { author: info.author } : {}),
    ...(info.license ? { license: info.license } : {}),
    rules: info.rules,
  };
  const zip: Zippable = { 'pack.json': strToU8(JSON.stringify(manifest, null, 2)) };
  for (const e of [...clean.monsters, ...clean.items]) {
    if (!e.image) continue;
    const from = path.join(catalogImagesDir(dataDir), e.image);
    if (isSafeImageName(e.image) && existsSync(from)) {
      if (!(`images/${e.image}` in zip)) zip[`images/${e.image}`] = [new Uint8Array(readFileSync(from)), { level: 0 }];
    } else delete e.image; // a picture that is gone is no picture
  }
  zip['catalog.json'] = strToU8(JSON.stringify(clean));
  const buf = Buffer.from(zipSync(zip));
  return { file: `${info.id}.zip`, zip: buf, counts: check(buf, 'lexicon', info.id) };
}

function check(zip: Buffer, kind: 'world' | 'lexicon', id: string): Record<string, number> {
  const pack = readPack(zip); // throws a PackError (a readable one) when the installer would refuse it
  if (pack.manifest.kind !== kind || pack.manifest.id !== id) throw new PackError(`A kész csomag nem ${kind}:${id}.`);
  return kind === 'world'
    ? { maps: pack.maps.length, pins: pack.maps.reduce((n, m) => n + m.pins.length, 0), images: pack.images.size }
    : {
        races: pack.catalog.races.length,
        classes: pack.catalog.classes.length,
        monsters: pack.catalog.monsters.length,
        items: pack.catalog.items.length,
        spells: pack.catalog.spells.length,
        ...(pack.catalog.backgrounds?.length ? { backgrounds: pack.catalog.backgrounds.length } : {}),
        ...(pack.catalog.feats?.length ? { feats: pack.catalog.feats.length } : {}),
        ...(pack.catalog.languages?.length ? { languages: pack.catalog.languages.length } : {}),
        images: pack.catalogImages.size,
      };
}
