// The rarer subclass features (and the Dragonborn's Breath Weapon) of the features table: which names the 5e engine knows, what a use costs
// and when it comes back. Joined to FEATURE_RULES (features.ts); the effects are in server/src/rules/subclass5e.ts, the abilities aimed on
// the map in heroAbility.ts.
import { proficiencyBonus } from './character';
import type { FeatureCtx, FeatureRule, Recharge } from './features';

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

/** Bardic Inspiration spent another way: the same dice, back at the same rest. */
const inspiration = {
  pool: 'bardic-inspiration',
  ...auto,
  uses: mod('cha'),
  recharge: (c: FeatureCtx) => (c.level >= 5 ? 'short' : 'long') as Recharge,
} as const;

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
  // ---------- clerics ----------
  {
    key: 'radiance-of-the-dawn',
    label: 'Channel Divinity: Radiance of the Dawn',
    names: ['radiance of the dawn'],
    ...channel24,
    cost: 'action',
    aimed: true,
    uses: cleric24,
    summary: 'Akció: a 30 lábon belüli ellenségek Állóképesség-mentőt dobnak, 2d10 + a szinted sugárzó sebzés, siker: a fele.',
  },
  {
    key: 'radiance-of-the-dawn-2014',
    label: 'Channel Divinity: Radiance of the Dawn',
    names: ['channel divinity: radiance of the dawn'],
    ...channel14,
    cost: 'action',
    aimed: true,
    summary: 'Akció: a 30 lábon belüli ellenségek Állóképesség-mentőt dobnak, 2d10 + a szinted sugárzó sebzés, siker: a fele.',
  },
  {
    key: 'warding-flare',
    names: ['warding flare'],
    text: /^(?!When you are attacked)[\s\S]*makes an attack roll/i,
    ...auto,
    uses: mod('wis'),
    recharge: (c) => (c.level >= 6 ? 'short' : 'long'),
    summary: 'Reakció: ha egy 30 lábon belüli lény téged vagy a társadat támadja, a támadás hátránnyal megy (a játék kérdez).',
  },
  {
    key: 'warding-flare-2014',
    names: ['warding flare'],
    text: /\byou are attacked by a creature\b/i,
    ...auto,
    uses: mod('wis'),
    recharge: 'long',
    summary: 'Reakció: ha egy 30 lábon belüli lény támad téged (Improved Flare-rel: a társadat is), a támadás hátránnyal megy (a játék kérdez).',
  },
  {
    key: 'improved-flare',
    names: ['improved flare'],
    ...auto,
    recharge: 'long',
    summary: 'A Warding Flare a társaidra is jár.',
  },
  {
    key: 'improved-warding-flare',
    names: ['improved warding flare'],
    ...auto,
    recharge: 'long',
    summary: 'A Warding Flare rövid pihenővel is visszajön, és a megtámadott 2d6 + Bölcsesség-módosító ideiglenes HP-t kap.',
  },
  {
    key: 'corona-of-light',
    names: ['corona of light'],
    text: /\bnumber of times\b/i,
    cost: 'action',
    uses: mod('wis'),
    recharge: 'long',
    summary: 'Akció, 1 perc: a 60 lábon belüli ellenségeid hátránnyal mentenek a tűz- és sugárzó sebzésű varázslatok (és a Radiance of the Dawn) ellen.',
  },
  {
    key: 'corona-of-light-2014',
    names: ['corona of light'],
    text: /^(?![\s\S]*\bnumber of times\b)/i,
    cost: 'action',
    recharge: 'long',
    summary: 'Akció, 1 perc: a 60 lábon belüli ellenségeid hátránnyal mentenek a tűz- és sugárzó sebzésű varázslatok ellen.',
  },
  {
    key: 'wrath-of-the-storm',
    names: ['wrath of the storm'],
    ...auto,
    uses: mod('wis'),
    recharge: 'long',
    summary: 'Reakció: ha egy melletted (5 láb) álló lény eltalál, Ügyesség-mentő, 2d8 villám-sebzés, siker: a fele (a játék kérdez).',
  },
  {
    key: 'destructive-wrath',
    label: 'Channel Divinity: Destructive Wrath',
    names: ['channel divinity: destructive wrath'],
    ...channel14,
    cost: 'none',
    summary: 'Élesíted: a következő villám- vagy mennydörgés-sebzésed minden kockája a legnagyobbat éri (a használat akkor fogy el).',
  },
  {
    key: 'thunderbolt-strike',
    names: ['thunderbolt strike'],
    ...auto,
    recharge: 'long',
    summary: 'Ha villám-sebzést okozol egy nagy vagy kisebb lénynek, 10 lábbal ellököd.',
  },
  {
    key: 'war-priest',
    names: ['war priest'],
    text: /^As a Bonus Action/i,
    ...auto,
    uses: mod('wis'),
    recharge: 'short',
    summary: 'Bónusz cselekvésként egy fegyveres vagy pusztakezes támadás (a Támadás panelen jelölöd).',
  },
  {
    key: 'war-priest-2014',
    names: ['war priest'],
    text: /\bwhen you use the Attack action\b/i,
    ...auto,
    uses: mod('wis'),
    recharge: 'long',
    summary: 'Az Attack akció után bónusz cselekvésként egy fegyveres támadás (a Támadás panelen jelölöd).',
  },
  {
    key: 'guided-strike',
    label: 'Channel Divinity: Guided Strike',
    names: ['guided strike'],
    ...channel24,
    ...auto,
    uses: cleric24,
    summary: 'Ha te mellé támadsz, vagy (reakcióval) egy 30 lábon belüli társad, a dobás +10-et kap (a játék kérdez).',
  },
  {
    key: 'guided-strike-2014',
    label: 'Channel Divinity: Guided Strike',
    names: ['channel divinity: guided strike'],
    ...channel14,
    ...auto,
    summary: 'Ha mellé támadsz, a dobásod +10-et kap (a játék kérdez).',
  },
  {
    key: 'war-gods-blessing-2014',
    label: "Channel Divinity: War God's Blessing",
    names: ["channel divinity: war god's blessing"],
    ...channel14,
    ...auto,
    summary: 'Reakció: ha egy 30 lábon belüli társad mellé támad, a dobása +10-et kap (a játék kérdez).',
  },
  {
    key: 'avatar-of-battle-2014',
    names: ['avatar of battle'],
    text: /\bnonmagical\b/i,
    ...auto,
    recharge: 'long',
    summary: 'Ellenállsz a nem mágikus fegyverek zúzó, szúró és vágó sebzésének.',
  },
  {
    key: 'invoke-duplicity',
    label: 'Channel Divinity: Invoke Duplicity',
    names: ['invoke duplicity'],
    ...channel24,
    cost: 'bonus',
    aimed: true,
    uses: cleric24,
    summary:
      'Bónusz cselekvés, 1 perc: egy illúzió-másod 30 lábon belül. Ha te és ő is a célpont mellett vagytok, előnnyel támadod. Bónusz cselekvéssel mozgatod.',
  },
  {
    key: 'invoke-duplicity-2014',
    label: 'Channel Divinity: Invoke Duplicity',
    names: ['channel divinity: invoke duplicity'],
    ...channel14,
    cost: 'action',
    aimed: true,
    summary:
      'Akció, 1 perc, koncentráció: egy illúzió-másod 30 lábon belül. Ha te és ő is a célpont mellett vagytok, előnnyel támadod. Bónusz cselekvéssel mozgatod.',
  },
  {
    key: 'tricksters-transposition',
    names: ["trickster's transposition"],
    ...auto,
    recharge: 'long',
    summary: 'Az illúzió létrehozásakor vagy mozgatásakor helyet cserélhetsz vele (a Varázslatok panelen).',
  },
  {
    key: 'trickery-cloak',
    label: 'Channel Divinity: Cloak of Shadows',
    names: ['channel divinity: cloak of shadows'],
    ...channel14,
    cost: 'action',
    summary: 'Akció: láthatatlan leszel a következő köröd végéig, vagy amíg támadsz vagy varázsolsz.',
  },
  // ---------- bards ----------
  {
    key: 'cutting-words',
    names: ['cutting words'],
    ...inspiration,
    summary: 'Reakció: egy 60 lábon belüli ellenség találatából levonsz egy inspirációs kockát (a játék kérdez, ha mellé mehet tőle).',
  },
  {
    key: 'peerless-skill',
    names: ['peerless skill'],
    text: /\battack roll\b/i,
    ...inspiration,
    summary: 'Ha mellé támadsz, egy inspirációs kockát adhatsz a dobáshoz; csak akkor fogy el, ha így talál (a játék kérdez).',
  },
  {
    key: 'combat-inspiration',
    names: ['combat inspiration'],
    ...auto,
    recharge: 'long',
    summary: 'Az inspirációs kockád a sebzéshez is adható, vagy reakcióval a megtámadott AC-jéhez.',
  },
  {
    key: 'battle-magic',
    names: ['battle magic'],
    ...auto,
    recharge: 'long',
    summary: 'Akcióval mondott varázslat után bónusz cselekvésként egy fegyveres támadás (a Támadás panelen jelölöd).',
  },
];
