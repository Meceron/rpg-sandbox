import { openDb, type Db } from './db';

/** worldEditor: installs packs and edits the world and the catalog. admin: everything a world editor can, and gives roles to others. */
export type Role = 'worldEditor' | 'admin';
export const ROLES: Role[] = ['worldEditor', 'admin'];

/**
 * Account roles, kept in the database (table roles). Whoever can run a command next to the data folder can grant a role
 * (npm run roles -w server), no network door is involved. The server asks the database every time (a primary-key lookup), so a
 * role granted from the command line takes effect at once, without a restart.
 */
export class Roles {
  private db: Db;

  constructor(dataDir: string) {
    this.db = openDb(dataDir);
  }

  /** The roles the account was given (an admin is not listed as a world editor here). */
  granted(username: string): Role[] {
    const rows = this.db.prepare('SELECT role FROM roles WHERE username_lower = ?').all(username.toLowerCase()) as { role: string }[];
    return ROLES.filter((r) => rows.some((x) => x.role === r));
  }

  /** The roles the account has: the granted ones, and an admin is a world editor too. */
  rolesOf(username: string): Role[] {
    const own = this.granted(username);
    return own.includes('admin') && !own.includes('worldEditor') ? ['worldEditor', ...own] : own;
  }

  has(username: string, role: Role): boolean {
    return this.rolesOf(username).includes(role);
  }
}

/** Grant or revoke a role (used by the CLI). Returns the new list of that role. */
export function setRole(dataDir: string, username: string, role: Role, on: boolean): string[] {
  if (!ROLES.includes(role)) throw new Error(`Ismeretlen szerep: ${role} (lehet: ${ROLES.join(', ')})`);
  const db = openDb(dataDir);
  const name = username.toLowerCase();
  if (on) db.prepare('INSERT OR IGNORE INTO roles (role, username_lower) VALUES (?, ?)').run(role, name);
  else db.prepare('DELETE FROM roles WHERE role = ? AND username_lower = ?').run(role, name);
  return listRoles(dataDir)[role];
}

/** The granted names per role (for the CLI's list command). */
export function listRoles(dataDir: string): Record<Role, string[]> {
  const db = openDb(dataDir);
  return Object.fromEntries(
    ROLES.map((r) => [r, (db.prepare('SELECT username_lower AS n FROM roles WHERE role = ? ORDER BY n').all(r) as { n: string }[]).map((x) => x.n)]),
  ) as Record<Role, string[]>;
}
