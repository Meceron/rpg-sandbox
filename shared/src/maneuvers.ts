// The Battle Master's maneuvers the attack applies (2014 and 2024 alike): a superiority die on the attack roll or the damage, and a save
// against the maneuver DC (8 + proficiency bonus + Strength or Dexterity modifier) for the effect. The others of the books are text.
import type { Ability } from './character';

export interface Maneuver {
  key: string;
  name: string;
  /** When the die goes: `miss` on the attack roll of a miss (Precision), `bonus` costs the bonus action before the roll (Feinting), else on a hit. */
  when: 'hit' | 'miss' | 'bonus';
  /** The save against the effect. */
  save?: Ability;
  /** Only a creature of this size or smaller (Trip, Pushing). */
  maxSize?: 'L';
  /** Made with the reaction an event offers (Riposte: a creature missed the Battle Master in melee), not picked for an attack. */
  reaction?: boolean;
  summary: string;
}

export const MANEUVERS: Maneuver[] = [
  { key: 'precision', name: 'Precision Attack', when: 'miss', summary: 'ha a támadás mellé megy, a kocka a találatra adódik' },
  { key: 'trip', name: 'Trip Attack', when: 'hit', save: 'str', maxSize: 'L', summary: '+kocka sebzés; Erő-mentő, vagy a földre kerül' },
  { key: 'pushing', name: 'Pushing Attack', when: 'hit', save: 'str', maxSize: 'L', summary: '+kocka sebzés; Erő-mentő, vagy 15 lábbal hátrébb kerül' },
  { key: 'menacing', name: 'Menacing Attack', when: 'hit', save: 'wis', summary: '+kocka sebzés; Bölcsesség-mentő, vagy Megrémül a következő köröd végéig' },
  { key: 'disarming', name: 'Disarming Attack', when: 'hit', save: 'str', summary: '+kocka sebzés; Erő-mentő, vagy elejti, amit tart' },
  { key: 'goading', name: 'Goading Attack', when: 'hit', save: 'wis', summary: '+kocka sebzés; Bölcsesség-mentő, vagy hátrány, ha mást támad' },
  { key: 'distracting', name: 'Distracting Strike', when: 'hit', summary: '+kocka sebzés; a következő, más által ellene tett támadás előnnyel megy' },
  { key: 'feinting', name: 'Feinting Attack', when: 'bonus', summary: 'bónusz cselekvés: előnnyel támadsz, találatnál +kocka sebzés' },
  {
    key: 'riposte',
    name: 'Riposte',
    when: 'hit',
    reaction: true,
    summary: 'ha egy lény közelharcban mellé üt, reakcióval visszaütsz; találatnál +kocka sebzés',
  },
];

/** The superiority die of a Battle Master's level: d8, d10 from the 10th, d12 from the 18th. */
export const superiorityDie = (level: number): number => (level >= 18 ? 12 : level >= 10 ? 10 : 8);
