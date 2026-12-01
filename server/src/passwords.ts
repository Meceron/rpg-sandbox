// A readable random password (the player seed and the admin's reset use it).
import { randomInt } from 'node:crypto';

/** No 0 / O, 1 / l / I: a password read out loud or typed from a message must not be a guessing game. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A random password of `length` characters (default 12: about 69 bits), from the cryptographic generator, in groups of four so it reads easily: `Kx7m-Qp3R-w9Tz`. */
export function generatePassword(length = 12, rand: (max: number) => number = randomInt): string {
  const chars = Array.from({ length }, () => ALPHABET[rand(ALPHABET.length)]);
  return chars.join('').replace(/(.{4})(?=.)/g, '$1-');
}
