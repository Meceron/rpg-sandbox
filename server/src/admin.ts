// The main administrator of a fresh install: ADMIN_USERNAME (+ ADMIN_PASSWORD) in the environment, read at every start.
// The account is made when it does not exist yet, and gets the admin role (idempotent). An account that already exists keeps its
// password (the variable is only used to create it); taking the variables away later does not take the role away.
import { setRole } from './roles';
import { AuthError, type Accounts } from './accounts';

/** The name of the admin that was set up, or null (nothing asked for, or it could not be done: the log says why). */
export async function ensureAdmin(accounts: Accounts, dataDir: string, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  const name = (env.ADMIN_USERNAME ?? '').trim();
  if (!name) return null;
  try {
    if (!accounts.hasUser(name)) {
      const password = env.ADMIN_PASSWORD ?? '';
      if (!password) {
        console.error(`[admin] ADMIN_USERNAME=${name} még nincs, és az ADMIN_PASSWORD nincs megadva: az admin fiók nem jött létre.`);
        return null;
      }
      const made = await accounts.register(name, password);
      accounts.logout(made.token); // no session is needed: the admin logs in like anybody
      console.log(`[admin] a(z) ${name} fiók létrejött.`);
    } else console.log(`[admin] a(z) ${name} fiók már létezik, a jelszava nem változik.`);
    setRole(dataDir, name, 'admin', true);
    console.log(`[admin] ${name}: admin.`);
    return name;
  } catch (e) {
    console.error(`[admin] a(z) ${name} admin nem állítható be: ${e instanceof AuthError ? e.message : e}`);
    return null;
  }
}
