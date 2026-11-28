// Downloads the pictures of the "Warcraft portál" theme into client/public/theme-assets/warcraft (once; existing files are kept).
//   npm run theme:assets            (add "-- --refresh" to download again)
//
// The pictures are NOT part of the repository (client/public/theme-assets is git-ignored): the wooden panel textures and the
// header bands come from the demo of the "Warcraft WordPress Theme" (demo.warcraftwordpress.com), the background is a World of
// Warcraft landscape (Blizzard artwork) shipped with that theme. They are meant for private use on this machine only.
// Optional, by hand: the Forever Horde key art (Alex Horley, 1920 x 1080, Blizzard) as a different landscape. The wiki blocks
// automated downloads, so save it yourself from https://warcraft.wiki.gg/wiki/File:Forever_Horde_key_art.jpg as
// client/public/theme-assets/warcraft/forever-horde.jpg: the theme uses it automatically when it is there.
// Without them the theme still works: it falls back to plain colours and gradients.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'https://demo.warcraftwordpress.com/wp-content/themes/mmowpress';
const FILES = [
  'images/page-bg-span.jpg', // dark wood: panels, modals
  'images/widget-sidebar-header.jpg', // rune band: panel titles
  'images/head-board.jpg', // wide rune band: dialog headers
  'images/manu-main-bg.jpg', // the menu bar: the top bar
  'assets/backgrounds/wow-leg-druidgrove2.webp', // the page background (a druid grove)
];

const dest = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client/public/theme-assets/warcraft');
const refresh = process.argv.includes('--refresh');
mkdirSync(dest, { recursive: true });

let fetched = 0;
for (const f of FILES) {
  const file = path.join(dest, path.basename(f));
  if (!refresh && existsSync(file)) {
    console.log(`  megvan: ${path.basename(f)}`);
    continue;
  }
  const res = await fetch(`${BASE}/${f}`, { headers: { 'User-Agent': 'hexa-rpg-theme-assets' } });
  if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const isImage = buf.subarray(0, 3).toString('hex') === 'ffd8ff' || buf.subarray(1, 4).toString() === 'PNG' || buf.subarray(0, 4).toString() === 'RIFF';
  if (!isImage || buf.length > 2_000_000) throw new Error(`${f}: nem kép, vagy túl nagy`);
  writeFileSync(file, buf);
  fetched++;
  console.log(`  letöltve: ${path.basename(f)} (${(buf.length / 1024).toFixed(0)} KB)`);
}
console.log(`\nKész (${fetched} új fájl) -> ${dest}`);
