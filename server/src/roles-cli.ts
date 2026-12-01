// Grant / revoke account roles:  npm run roles -w server -- grant <felhasználónév> worldEditor|admin
//                                npm run roles -w server -- revoke <felhasználónév> worldEditor
import path from 'node:path';
import { ROLES, listRoles, setRole, type Role } from './roles';

const DATA_DIR = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const [cmd, user, role = 'worldEditor'] = process.argv.slice(2);

if (cmd === 'list') {
  const lists = listRoles(DATA_DIR);
  for (const r of ROLES) console.log(`${r}:`, JSON.stringify(lists[r] ?? []));
  process.exit(0);
}
if ((cmd !== 'grant' && cmd !== 'revoke') || !user) {
  console.error('Használat: roles grant|revoke <felhasználónév> [worldEditor|admin]   |   roles list');
  process.exit(1);
}
try {
  const list = setRole(DATA_DIR, user, role as Role, cmd === 'grant');
  console.log(`${role}: ${list.length ? list.join(', ') : '(senki)'}`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
