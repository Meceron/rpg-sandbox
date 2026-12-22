// The rarer subclass features (and the Dragonborn's Breath Weapon) of the features table: which names the 5e engine knows, what a use costs
// and when it comes back. Joined to FEATURE_RULES (features.ts); the effects are in server/src/rules/subclass5e.ts, the abilities aimed on
// the map in heroAbility.ts.
import { proficiencyBonus } from './character';
import type { FeatureCtx, FeatureRule } from './features';

/** As many uses as an ability modifier, at least one. */
const mod = (a: keyof FeatureCtx['mods']) => (c: FeatureCtx) => Math.max(1, c.mods[a]);
const once = () => 1;
/** The uses of a class's Channel Divinity (the pool counts them once, whichever rule names them). */
const cleric24 = (c: FeatureCtx) => (c.level >= 18 ? 4 : c.level >= 6 ? 3 : 2);
const cleric14 = (c: FeatureCtx) => (c.level >= 18 ? 3 : c.level >= 6 ? 2 : 1);
const paladin24 = (c: FeatureCtx) => (c.level >= 11 ? 3 : 2);
const channel24 = { pool: 'channel-divinity', recharge: 'long', shortRegain: 1 } as const;
const channel14 = { pool: 'channel-divinity', recharge: 'short', uses: cleric14 } as const;
/** Nothing to press: the engine applies it (or asks about it) by itself. */
const auto = { cost: 'none', auto: true } as const;

export const SUBCLASS_RULES: FeatureRule[] = [
  // ---------- the Dragonborn ----------
  {
    key: 'breath-weapon-2014',
    names: ['breath weapon'],
    text: /\byou can use your action to exhale\b/i,
    cost: 'action',
    aimed: true,
    uses: once,
    recharge: 'short',
    summary: 'Akció: az őssárkányod szerinti területen mindenki ment (DC 8 + CON + jártasság), 2d6 sebzés (6., 11., 16. szinten több), siker: a fele.',
  },
  {
    key: 'breath-weapon',
    names: ['breath weapon'],
    text: /\breplace one of your attacks\b/i,
    cost: 'action',
    aimed: true,
    uses: (c) => proficiencyBonus(c.level),
    recharge: 'long',
    summary:
      'Az Attack akció egy támadása helyett: 15 láb kúp vagy 30 láb vonal, Ügyesség-mentő (DC 8 + CON + jártasság), 1d10 sebzés (5., 11., 17. szinten több), siker: a fele.',
  },
  // ---------- the paladin's auras and the features of the oaths ----------
  {
    key: 'aura-of-protection',
    names: ['aura of protection'],
    ...auto,
    recharge: 'long',
    summary: 'Te és a 10 lábon (18. szinttől 30 lábon) belüli társaid a Karizma-módosítódat adjátok a mentőkhöz (legalább +1), amíg cselekvőképes vagy.',
  },
  {
    key: 'aura-of-devotion',
    names: ['aura of devotion'],
    ...auto,
    recharge: 'long',
    summary: 'Te és az aurádban álló társaid nem bájolhatók el.',
  },
  {
    key: 'aura-of-warding',
    names: ['aura of warding'],
    text: /\bnecrotic\b/i,
    ...auto,
    recharge: 'long',
    summary: 'Te és az aurádban álló társaid ellenállók a nekrotikus, pszichikai és sugárzó sebzésre.',
  },
  {
    key: 'aura-of-warding-2014',
    names: ['aura of warding'],
    text: /\bdamage from spells\b/i,
    ...auto,
    recharge: 'long',
    summary: 'Te és az aurádban álló társaid ellenállók a varázslatok sebzésére.',
  },
  {
    key: 'aura-of-alacrity',
    names: ['aura of alacrity'],
    ...auto,
    recharge: 'long',
    summary: '+10 láb sebesség neked, és annak a társadnak, aki az aurádban kezdi a körét vagy belép oda (a következő köre végéig).',
  },
  {
    key: 'undying-sentinel',
    names: ['undying sentinel'],
    ...auto,
    uses: once,
    recharge: 'long',
    summary: 'Ha 0 HP-ra esnél, 1 HP-val állsz talpon (2024: és a szinted háromszorosát visszakapod); hosszú pihenőnként egyszer.',
  },
  {
    key: 'glorious-defense',
    names: ['glorious defense'],
    ...auto,
    uses: mod('cha'),
    recharge: 'long',
    summary:
      'Reakció: ha téged vagy egy 10 lábon belüli társadat eltalálják, + Karizma-módosító az AC-re; ha így mellé megy, visszatámadhatsz (a játék kérdez).',
  },
  {
    key: 'inspiring-smite',
    label: 'Channel Divinity: Inspiring Smite',
    names: ['inspiring smite'],
    ...channel24,
    cost: 'free',
    uses: paladin24,
    summary: 'Közvetlenül Isteni sújtás után: 2d8 + a szinted ideiglenes HP, a 30 lábon belüli társaid és közted elosztva.',
  },
  // ---------- the barbarian of the Wild Heart ----------
  {
    key: 'wilds-eagle',
    label: 'Eagle',
    names: ['eagle'],
    cost: 'bonus',
    recharge: 'long',
    summary: 'Dühöngve bónusz cselekvés: Disengage és Dash (a düh kezdetekor magától megjár mindkettő).',
  },
];
