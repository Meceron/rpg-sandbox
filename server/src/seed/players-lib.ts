// The pure parts of the player seed (seed/players.ts): which names, and a readable random password.
import { randomInt } from 'node:crypto';

/** The same rule the registration applies (accounts.ts): 3-24 letters, digits, dot, dash or underscore. */
export const USERNAME = /^[\p{L}\p{N}_.-]{3,24}$/u;

/** How many accounts a run makes. */
export const PLAYER_COUNT = 5;

/** The names a run uses when none are given. */
export const DEFAULT_NAMES = Array.from({ length: PLAYER_COUNT }, (_, i) => `Jatekos${i + 1}`);

/**
 * The names of a run: the ones given on the command line (or nothing: the default ones). Exactly five, all valid and different
 * (case does not count: the server treats "Anna" and "anna" as one account). Throws a readable error otherwise.
 */
export function playerNames(given: string[]): string[] {
  const names = given.map((n) => n.trim()).filter(Boolean);
  if (!names.length) return DEFAULT_NAMES;
  if (names.length !== PLAYER_COUNT) throw new Error(`Pontosan ${PLAYER_COUNT} nevet adj meg (kaptam: ${names.length}).`);
  for (const n of names) if (!USERNAME.test(n)) throw new Error(`"${n}": a felhasználónév 3–24 karakter lehet (betű, szám, pont, kötőjel, alsóvonás).`);
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw new Error('A nevek között ismétlődés van (a kis- és nagybetű nem számít).');
  return names;
}

/** No 0 / O, 1 / l / I: a password read out loud or typed from a message must not be a guessing game. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A random password of `length` characters (default 12: about 69 bits), from the cryptographic generator, in groups of four so it reads easily: `Kx7m-Qp3R-w9Tz`. */
export function generatePassword(length = 12, rand: (max: number) => number = randomInt): string {
  const chars = Array.from({ length }, () => ALPHABET[rand(ALPHABET.length)]);
  return chars.join('').replace(/(.{4})(?=.)/g, '$1-');
}
