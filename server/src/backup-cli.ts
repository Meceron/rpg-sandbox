// A backup by hand:  docker compose exec server npm run backup -w server   (add --images to include the pictures)
import path from 'node:path';
import { backupData } from './backup';

const dataDir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const r = backupData(dataDir, { images: process.argv.includes('--images'), keep: Number(process.env.BACKUP_KEEP ?? 7) });
console.log(`Mentve: ${r.dir}\n  másolva: ${r.copied.join(', ') || '(semmi)'}${r.removed.length ? `\n  törölve (régi): ${r.removed.join(', ')}` : ''}`);
