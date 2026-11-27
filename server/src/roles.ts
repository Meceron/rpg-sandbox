import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export type Role = 'worldEditor';
export const ROLES: Role[] = ['worldEditor'];

/**
 * Account roles, kept in DATA_DIR/roles.json: { "worldEditor": ["username", ...] } (lower case names).
 * Whoever can write the data folder can grant a role (npm run roles -w server), no network door is involved.
 * The file is re-read when it changes, so granting a role needs no server restart.
 */
export class Roles {
  private file: string;
  private lists: Record<string, string[]> = {};
  private mtime = -1;
  private checkedAt = 0;

  constructor(
    dataDir: string,
    private now: () => number = Date.now,
  ) {
    this.file = path.join(dataDir, 'roles.json');
  }

  private load(): void {
    if (this.now() - this.checkedAt < 1000 && this.mtime !== -1) return; // look at the file at most once a second
    this.checkedAt = this.now();
    const m = existsSync(this.file) ? statSync(this.file).mtimeMs : 0;
    if (m === this.mtime) return;
    this.mtime = m;
    try {
      this.lists = m ? JSON.parse(readFileSync(this.file, 'utf8')) : {};
    } catch (e) {
      console.warn('roles.json unreadable, no roles granted:', (e as Error).message);
      this.lists = {};
    }
  }

  rolesOf(username: string): Role[] {
    this.load();
    const lower = username.toLowerCase();
    return ROLES.filter((r) => (this.lists[r] ?? []).includes(lower));
  }

  has(username: string, role: Role): boolean {
    return this.rolesOf(username).includes(role);
  }
}

/** Grant or revoke a role in the file (used by the CLI). Returns the new list of that role. */
export function setRole(dataDir: string, username: string, role: Role, on: boolean): string[] {
  if (!ROLES.includes(role)) throw new Error(`Ismeretlen szerep: ${role} (lehet: ${ROLES.join(', ')})`);
  const file = path.join(dataDir, 'roles.json');
  mkdirSync(dataDir, { recursive: true });
  let lists: Record<string, string[]> = {};
  if (existsSync(file)) lists = JSON.parse(readFileSync(file, 'utf8'));
  const set = new Set(lists[role] ?? []);
  if (on) set.add(username.toLowerCase());
  else set.delete(username.toLowerCase());
  lists[role] = [...set].sort();
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(lists, null, 2));
  renameSync(tmp, file);
  return lists[role];
}

/** The granted names per role (for the CLI's list command). */
export function listRoles(dataDir: string): Record<string, string[]> {
  const file = path.join(dataDir, 'roles.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}
