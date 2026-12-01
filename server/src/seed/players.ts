// Accounts for real test players: five accounts, each with its OWN random password (unlike the demo seed, whose password is public).
// It talks to a RUNNING server over HTTP, like the demo seed:
//   docker compose exec server npm run seed:players -w server
//   docker compose exec server npm run seed:players -w server -- Anna Bela Cili Dani Emma     (their own names: exactly five)
// The passwords are printed once and also written to DATA_DIR/seed-players.txt (plain text, readable by its owner only): hand each player
// their line, then delete the file. An account that already exists is left alone (its password is not known and is not changed).
// New accounts are limited to 5 an hour per address: a server that has just made accounts (the demo seed) answers "too many";
// wait, or restart the server (the limit is kept in memory), or start it with a bigger SIGNUP_BURST.
import { appendFileSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { generatePassword, playerNames } from './players-lib';

const BASE = (process.env.BASE ?? 'http://localhost:3001').replace(/\/$/, '');
const DATA_DIR = process.env.DATA_DIR ?? '/data';

interface Line {
  name: string;
  password: string | null;
  note: string;
}

async function register(name: string, password: string): Promise<{ status: number; error?: string }> {
  const res = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: name, password }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return { status: res.status, error: data.error };
}

async function main(): Promise<void> {
  const names = playerNames(process.argv.slice(2).filter((a) => !a.startsWith('-')));
  const lines: Line[] = [];
  for (const name of names) {
    const password = generatePassword();
    const r = await register(name, password);
    if (r.status === 200) lines.push({ name, password, note: 'létrehozva' });
    else if (r.status === 429) {
      lines.push({ name, password: null, note: 'kihagyva: túl sok új fiók (óránként 5 / cím): várj, vagy indítsd újra a szervert' });
    } else if (r.status === 409) lines.push({ name, password: null, note: 'már létezik, nem változtattam' });
    else lines.push({ name, password: null, note: `hiba: ${r.error ?? r.status}` });
  }

  const created = lines.filter((l) => l.password);
  console.log(`\nJátékos-fiókok (${BASE}):\n`);
  for (const l of lines) console.log(`  ${l.name.padEnd(24)} ${l.password ?? '–'.padEnd(14)}  ${l.note}`);

  if (created.length) {
    const file = path.join(DATA_DIR, 'seed-players.txt');
    const text = `Hexa RPG játékos-fiókok (${new Date().toISOString()})\n\n${created.map((l) => `${l.name}\t${l.password}`).join('\n')}\n`;
    try {
      appendFileSync(file, text, { mode: 0o600 }); // appended: a second run must not wipe the passwords of the first
      chmodSync(file, 0o600);
      console.log(`\nA jelszavak a ${file} fájlban is megvannak (adj mindenkinek egy sort, aztán töröld a fájlt).`);
    } catch (e) {
      console.log(`\n(A jelszavak fájlba írása nem sikerült: ${(e as Error).message}: másold ki innen őket.)`);
    }
  }
  if (lines.some((l) => !l.password && /hiba|kihagyva/.test(l.note))) process.exitCode = 1;
}

main().catch((e) => {
  console.error(`\nHiba: ${(e as Error).message}`);
  process.exit(1);
});
