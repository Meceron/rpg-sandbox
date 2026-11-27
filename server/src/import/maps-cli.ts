import path from 'node:path';
import { downloadMaps, mapCacheDir } from './maps';

const dataDir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const refresh = process.argv.includes('--refresh');

console.log(`WoW térképek -> ${mapCacheDir(dataDir)}`);
const n = await downloadMaps(dataDir, refresh);
console.log(`\nKész (${n} új fájl). A demó kaland (npm run seed:demo -- --update) ezeket használja.`);
