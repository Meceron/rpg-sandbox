// Generated portraits for the demo heroes that have no picture yet (see portraits.ts):
//   docker compose exec server npm run seed:portraits -w server            (add "-- --force" to redo every one)
// It signs in as the demo players (password: DEMO_PASSWORD, default User1234) and uses the real upload route, so run the demo seed first.
import { DEMO_USERS } from './content';
import { seedPortraits } from './portraits';

const BASE = (process.env.BASE ?? 'http://localhost:3001').replace(/\/$/, '');
const PASSWORD = process.env.DEMO_PASSWORD ?? 'User1234';
const force = process.argv.includes('--force');

let total = 0;
for (const u of DEMO_USERS) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: u.name, password: PASSWORD }),
  });
  if (!res.ok) {
    console.log(`  kihagyva (a belépés nem sikerült): ${u.name}`);
    continue;
  }
  total += await seedPortraits(BASE, ((await res.json()) as { token: string }).token, console.log, force);
}
console.log(`\nKész (${total} új karakterkép).`);
