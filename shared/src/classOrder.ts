// The choice a 2024 cleric (Divine Order) and druid (Primal Order) makes at level 1: what it is trained with, the skills its Wisdom adds
// to, and an extra cantrip. A hero with the feature who has not chosen yet gets the training of the martial order (so no one is punished
// for armor they may be trained with) and none of the rest.
import type { ArmorKind } from './training';

export interface ClassOrder {
  key: string;
  /** The feature that offers the choice, by its name (lower case). */
  feature: 'divine order' | 'primal order';
  label: string;
  armor: ArmorKind[];
  weapons: string[];
  /** Skills that add the Wisdom modifier (at least +1). */
  wisSkills: string[];
  /** One more cantrip known. */
  cantrip: boolean;
}

export const CLASS_ORDERS: ClassOrder[] = [
  {
    key: 'protector',
    feature: 'divine order',
    label: 'Protector (nehéz páncél, harci fegyverek)',
    armor: ['heavy'],
    weapons: ['martial'],
    wisSkills: [],
    cantrip: false,
  },
  {
    key: 'thaumaturge',
    feature: 'divine order',
    label: 'Thaumaturge (+1 cantrip, Bölcsesség az Arcana és Religion próbára)',
    armor: [],
    weapons: [],
    wisSkills: ['arcana', 'religion'],
    cantrip: true,
  },
  {
    key: 'warden',
    feature: 'primal order',
    label: 'Warden (közepes páncél, harci fegyverek)',
    armor: ['medium'],
    weapons: ['martial'],
    wisSkills: [],
    cantrip: false,
  },
  {
    key: 'magician',
    feature: 'primal order',
    label: 'Magician (+1 cantrip, Bölcsesség az Arcana és Nature próbára)',
    armor: [],
    weapons: [],
    wisSkills: ['arcana', 'nature'],
    cantrip: true,
  },
];

/** The order feature a hero has (by the sheet's features), if any. */
export function orderFeatureOf(features: { name: string }[]): ClassOrder['feature'] | undefined {
  const names = new Set(features.map((f) => f.name.trim().toLowerCase()));
  return names.has('divine order') ? 'divine order' : names.has('primal order') ? 'primal order' : undefined;
}

/** The hero's chosen order, when it fits the feature the hero has; undefined: none chosen (or no such feature). */
export function chosenOrder(features: { name: string }[], key: string | undefined): ClassOrder | undefined {
  const feature = orderFeatureOf(features);
  return feature ? CLASS_ORDERS.find((o) => o.key === key && o.feature === feature) : undefined;
}

/** A stored order key, cleaned: one of the known ones, else nothing. */
export const sanitizeOrder = (v: unknown): string | undefined => (typeof v === 'string' && CLASS_ORDERS.some((o) => o.key === v) ? v : undefined);
