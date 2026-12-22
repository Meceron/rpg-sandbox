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

/** The monk's Focus (2014: Ki) points. */
const focus = { pool: 'ki', uses: (c: FeatureCtx) => c.level, recharge: 'short' } as const;
/** The Psionic Energy Dice of a Psi Warrior and a Soulknife: how many, and their size. */
const psiDice = (level: number): number => (level >= 17 ? 12 : level >= 13 ? 10 : level >= 9 ? 8 : level >= 5 ? 6 : 4);
export const psiDie = (level: number): number => (level >= 17 ? 12 : level >= 11 ? 10 : level >= 5 ? 8 : 6);
const psi = { pool: 'psi', uses: (c: FeatureCtx) => psiDice(c.level), recharge: 'long', shortRegain: 1 } as const;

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
  // ---------- monks ----------
  {
    key: 'open-hand',
    names: ['open hand technique'],
    text: /\baddle\b/i,
    ...auto,
    recharge: 'long',
    summary:
      'Az Ütéssorozat találata földre dönthet (Ügyesség-mentő), 15 lábbal ellökhet (Erő-mentő), vagy elveheti a lehetőségi támadást (a Támadás panelen jelölöd).',
  },
  {
    key: 'open-hand-2014',
    names: ['open hand technique'],
    text: /^(?![\s\S]*\baddle\b)/i,
    ...auto,
    recharge: 'long',
    summary:
      'Az Ütéssorozat találata földre dönthet (Ügyesség-mentő), 15 lábbal ellökhet (Erő-mentő), vagy elveheti a reakciókat a következő köröd végéig (a Támadás panelen jelölöd).',
  },
  {
    key: 'wholeness-of-body',
    names: ['wholeness of body'],
    text: /\bbonus action\b/i,
    cost: 'bonus',
    uses: mod('wis'),
    recharge: 'long',
    summary: 'Bónusz cselekvés: a Martial Arts-kockád + a Bölcsesség-módosítód életerőt kapsz vissza.',
  },
  {
    key: 'wholeness-of-body-2014',
    names: ['wholeness of body'],
    text: /\bthree times your monk level\b/i,
    cost: 'action',
    uses: once,
    recharge: 'long',
    summary: 'Akció: a szerzetes-szinted háromszorosát kapod vissza életerőben.',
  },
  {
    key: 'quivering-palm',
    names: ['quivering palm'],
    text: /\b4 focus points\b/i,
    cost: 'action',
    recharge: 'long',
    summary:
      'Pusztakezes találatnál 4 fókuszpontért rezgést indítasz (a Támadás panelen); ezzel az akcióval kioldod: Állóképesség-mentő, 10d12 erő-sebzés, siker: a fele.',
  },
  {
    key: 'quivering-palm-2014',
    names: ['quivering palm'],
    text: /\b3 ki points\b/i,
    cost: 'action',
    recharge: 'long',
    summary:
      'Pusztakezes találatnál 3 kiért rezgést indítasz (a Támadás panelen); ezzel az akcióval kioldod: Állóképesség-mentő, kudarc: 0 HP, siker: 10d10 nekrotikus sebzés.',
  },
  {
    key: 'shadow-step',
    names: ['shadow step'],
    cost: 'bonus',
    recharge: 'long',
    aimed: true,
    summary:
      'Bónusz cselekvés: félhomályból vagy sötétből egy másik ilyen helyre teleportálsz (60 láb), és ebben a körben a következő közelharci támadásod előnnyel megy.',
  },
  {
    key: 'improved-shadow-step',
    names: ['improved shadow step'],
    ...focus,
    ...auto,
    summary: 'A Shadow Step 1 fókuszpontért fényben is megy, és egy pusztakezes ütés jár vele (a Varázslatok panelen).',
  },
  {
    key: 'shadow-cloak',
    names: ['cloak of shadows'],
    text: /\b3 focus points\b/i,
    ...focus,
    cost: 'action',
    summary: 'Akció, 3 fókuszpont, félhomályban vagy sötétben: 1 percig láthatatlan vagy, akkor is, ha támadsz; közben az Ütéssorozat ingyen van.',
  },
  {
    key: 'shadow-cloak-2014',
    names: ['cloak of shadows'],
    text: /^(?![\s\S]*\b(?:3 focus points|channel divinity)\b)/i,
    cost: 'action',
    recharge: 'long',
    summary: 'Akció, félhomályban vagy sötétben: láthatatlan vagy, amíg nem támadsz, nem varázsolsz és nem érsz erős fénybe.',
  },
  {
    key: 'opportunist',
    names: ['opportunist'],
    ...auto,
    recharge: 'long',
    summary: 'Reakció: ha egy melletted álló lényt más eltalál, te is megütheted közelharcban.',
  },
  {
    key: 'elemental-attunement',
    names: ['elemental attunement'],
    text: /\b1 focus point\b/i,
    ...focus,
    cost: 'none',
    summary:
      'A köröd elején 1 fókuszpont, 10 percig: a pusztakezes ütéseid 10 lábbal messzebb érnek, és a találat 10 lábbal elmozdíthatja a célpontot (Erő-mentő, a Támadás panelen).',
  },
  {
    key: 'elemental-burst',
    names: ['elemental burst'],
    ...focus,
    cost: 'action',
    aimed: true,
    summary: 'Akció, 2 fókuszpont: 20 láb sugarú robbanás 120 lábon belül, Ügyesség-mentő, három Martial Arts-kocka sebzés, siker: a fele.',
  },
  {
    key: 'elemental-epitome',
    names: ['elemental epitome'],
    ...auto,
    recharge: 'long',
    summary: 'Az Elemental Attunement alatt körönként egyszer a pusztakezes találatod még egy Martial Arts-kockát sebez.',
  },
  // ---------- fighters ----------
  {
    key: 'war-magic-2014',
    names: ['war magic'],
    text: /\bcantrip\b[\s\S]*\bas a bonus action\b/i,
    ...auto,
    recharge: 'long',
    summary: 'Ha az akcióddal trükköt mondtál, bónusz cselekvésként egy fegyveres támadás (a Támadás panelen jelölöd).',
  },
  {
    key: 'improved-war-magic-2014',
    names: ['improved war magic'],
    text: /\bas a bonus action\b/i,
    ...auto,
    recharge: 'long',
    summary: 'A War Magic bónusz támadása bármelyik, akcióval mondott varázslat után jár.',
  },
  {
    key: 'eldritch-strike',
    names: ['eldritch strike'],
    ...auto,
    recharge: 'long',
    summary: 'Akit fegyverrel eltalálsz, a következő köröd végéig hátránnyal ment a következő varázslatod ellen.',
  },
  {
    key: 'arcane-charge',
    names: ['arcane charge'],
    ...auto,
    recharge: 'long',
    summary: 'Az Akciólökettel együtt 30 lábat teleportálhatsz (a Varázslatok panelen).',
  },
  // ---------- psionics (Psi Warrior, Soulknife) ----------
  {
    key: 'psionic-power',
    label: 'Psionic Energy Dice',
    names: ['psionic power'],
    ...psi,
    ...auto,
    summary: 'Pszi-kockák: ezekből fizeted az alosztályod képességeit. Rövid pihenővel egy, hosszúval mind visszajön.',
  },
  {
    key: 'protective-field',
    names: ['protective field'],
    ...psi,
    ...auto,
    summary:
      'Reakció: a téged vagy egy 30 lábon belüli társadat érő találat sebzéséből levonsz egy pszi-kockát + az Intelligencia-módosítódat (a játék kérdez).',
  },
  {
    key: 'psionic-strike',
    names: ['psionic strike'],
    ...psi,
    ...auto,
    summary:
      'A körödben egyszer egy fegyveres találat (30 lábon belül) egy pszi-kocka + Intelligencia-módosító erő-sebzést is okoz (a Támadás panelen jelölöd).',
  },
  {
    key: 'telekinetic-thrust',
    names: ['telekinetic thrust'],
    ...auto,
    recharge: 'long',
    summary: 'A Psionic Strike célpontja sikertelen Erő-mentőnél a földre kerül, vagy 10 lábbal arrébb (a Támadás panelen jelölöd).',
  },
  {
    key: 'psi-guarded-mind',
    names: ['guarded mind'],
    text: /\bpsionic energy die\b/i,
    ...psi,
    cost: 'none',
    summary: 'A köröd elején egy pszi-kockáért véget ér rajtad az Elbájolt és a Megrémült állapot.',
  },
  {
    key: 'bulwark-of-force',
    names: ['bulwark of force'],
    cost: 'bonus',
    recharge: 'long',
    summary:
      'Bónusz cselekvés, 1 perc: te és a legközelebbi társaid 30 lábon belül (összesen az Int-módosítódnyi lény) félfedezéket kaptok (+2 AC). Az első ingyen van, utána egy pszi-kocka.',
  },
  {
    key: 'psychic-blades',
    names: ['psychic blades'],
    ...auto,
    recharge: 'long',
    summary: 'Pszichikus penge (1d6, finesse, 60/120 lábra dobható, Vex); utána bónusz cselekvésként egy második (1d4).',
  },
  {
    key: 'homing-strikes',
    names: ['homing strikes'],
    ...psi,
    ...auto,
    summary: 'Ha a pszichikus pengéd mellémegy, egy pszi-kockát adhatsz a dobáshoz; csak akkor fogy el, ha így talál (a játék kérdez).',
  },
  {
    key: 'psychic-teleportation',
    names: ['psychic teleportation'],
    ...psi,
    cost: 'bonus',
    aimed: true,
    summary: 'Bónusz cselekvés, egy pszi-kocka: legfeljebb a dobás tízszerese lábra teleportálsz. Ha messzebb jelölsz, addig jutsz, ameddig a kocka enged.',
  },
  {
    key: 'psychic-veil',
    names: ['psychic veil'],
    cost: 'action',
    recharge: 'long',
    summary: 'Akció: láthatatlan leszel, amíg nem sebzel és nem varázsolsz. Az első ingyen van, utána egy pszi-kocka.',
  },
  {
    key: 'rend-mind',
    names: ['rend mind'],
    ...auto,
    recharge: 'long',
    summary:
      'A pszichikus penge Settenkedő támadása Bölcsesség-mentőre kényszeríti a célpontot, kudarc: 1 percre Elkábult. Az első ingyen van, utána három pszi-kocka (a Támadás panelen jelölöd).',
  },
  {
    key: 'magical-ambush',
    names: ['magical ambush'],
    ...auto,
    recharge: 'long',
    summary: 'Ha rejtve vagy láthatatlanul varázsolsz egy lényre, hátránnyal ment.',
  },
];
