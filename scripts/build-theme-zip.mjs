// The pictures of the "Warcraft portál" theme on this machine (client/public/theme-assets/warcraft) as a theme zip, to install on another
// server (📦 Csomagok → 🎨 Téma-képek). The pictures are third party art: keep the zip private.
//   node scripts/build-theme-zip.mjs [out.zip]
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.join(root, 'client/public/theme-assets/warcraft');
const out = path.resolve(process.argv[2] ?? path.join(root, 'data/pack-build/theme-warcraft.zip'));
const files = readdirSync(from).filter((f) => /\.(png|jpg|gif|webp)$/.test(f));
const zip = { 'pack.json': strToU8(JSON.stringify({ format: 1, kind: 'theme', theme: 'warcraft', name: 'Warcraft portál képei' }, null, 2)) };
for (const f of files) zip[`images/${f}`] = [new Uint8Array(readFileSync(path.join(from, f))), { level: 0 }];
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, zipSync(zip));
console.log(`${files.length} kép -> ${out}`);
