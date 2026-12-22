// The features of the high levels (Relentless Rage to the level 20 ones), and the paladins' and casters' ones that go with them: which names
// the 5e engine knows, what a use costs and when it comes back. Joined to FEATURE_RULES (features.ts); the effects are in
// server/src/rules/capstone5e.ts. A key with -2014 is the older book's, told apart by the text.
import type { FeatureCtx, FeatureRule } from './features';

const once = () => 1;
const auto = { cost: 'none', auto: true, recharge: 'long' } as const;
const ki = { pool: 'ki', uses: (c: FeatureCtx) => c.level, recharge: 'short' } as const;
const oncePerLong = { uses: once, recharge: 'long' } as const;
/** The transformations of the 2024 paladins: used up, a 5th level slot brings them back. */
const transformed = { cost: 'bonus', ...oncePerLong, revive: { slot: 5 } } as const;
const channelCleric = {
  pool: 'channel-divinity',
  uses: (c: FeatureCtx) => (c.level >= 18 ? 4 : c.level >= 6 ? 3 : 2),
  recharge: 'long',
  shortRegain: 1,
} as const;
const channelPaladin = { pool: 'channel-divinity', uses: (c: FeatureCtx) => (c.level >= 11 ? 3 : 2), recharge: 'long', shortRegain: 1 } as const;
const channelPaladin14 = { pool: 'channel-divinity', uses: once, recharge: 'short' } as const;
const revived = ' Ha elfogyott, egy 5. szintű varázshelyért újra használható.';

export const CAPSTONE_RULES: FeatureRule[] = [
  // ---------- the barbarian ----------
  {
    key: 'relentless-rage',
    names: ['relentless rage'],
    ...auto,
    uses: () => 99,
    recharge: 'short',
    summary:
      'Ha dühöngve 0 HP-ra esnél, Állóképesség-mentő (DC 10, minden használat után +5 a pihenőig): siker esetén talpon maradsz (2024: a szinted kétszeresével).',
  },
  {
    key: 'persistent-rage',
    names: ['persistent rage'],
    text: /\broll initiative\b/i,
    ...auto,
    uses: once,
    summary: 'A dühöd nem ér véget attól, hogy egy körben nem támadsz és nem sebződsz. A harc elején (hosszú pihenőnként egyszer) minden dühöd visszajön.',
  },
  {
    key: 'persistent-rage-2014',
    names: ['persistent rage'],
    not: /\broll initiative\b/i,
    ...auto,
    summary: 'A dühöd nem ér véget attól, hogy egy körben nem támadsz és nem sebződsz.',
  },
  { key: 'primal-champion', names: ['primal champion'], ...auto, summary: '+4 Erő és Állóképesség (a lapon már benne van).' },
  { key: 'body-and-mind', names: ['body and mind'], ...auto, summary: '+4 Ügyesség és Bölcsesség (a lapon már benne van).' },
  // ---------- what comes back with the initiative ----------
  {
    key: 'superior-inspiration',
    names: ['superior inspiration'],
    text: /\buntil you have two\b/i,
    ...auto,
    summary: 'A harc elején a Bárdi inspirációd legalább két használatra töltődik.',
  },
  {
    key: 'superior-inspiration-2014',
    names: ['superior inspiration'],
    not: /\buntil you have two\b/i,
    ...auto,
    summary: 'Ha a harc elején nincs Bárdi inspirációd, egy visszajön.',
  },
  { key: 'perfect-self', names: ['perfect self'], ...auto, summary: 'Ha a harc elején nincs ki-pontod, 4 visszajön.' },
  { key: 'perfect-focus', names: ['perfect focus'], ...auto, summary: 'Ha a harc elején 4-nél kevesebb fókuszpontod van, 4-re töltődik.' },
  {
    key: 'archdruid',
    names: ['archdruid'],
    text: /\bEvergreen Wild Shape\b/i,
    ...auto,
    summary: 'Ha a harc elején nincs alakváltásod, egy visszajön.',
  },
  {
    key: 'nature-magician',
    label: 'Archdruid: Nature Magician',
    names: ['archdruid'],
    text: /\bNature Magician\b/i,
    cost: 'free',
    ...oncePerLong,
    choices: [1, 2, 3, 4].map((n) => ({ value: `${n}`, label: `${n} alakváltás → ${2 * n}. szintű hely` })),
    summary: 'Alakváltásokból egy elhasznált varázshelyet töltesz vissza: használatonként 2 szint.',
  },
  {
    key: 'uncanny-metabolism',
    names: ['uncanny metabolism'],
    cost: 'free',
    ...oncePerLong,
    summary: 'A harc első körében minden fókuszpontod visszajön, és a harcművészeti kockád + a szinted HP-t gyógyulsz.',
  },
  // ---------- the monk ----------
  {
    key: 'empty-body',
    names: ['empty body'],
    ...ki,
    cost: 'action',
    summary: 'Akció, 4 ki: 1 percre láthatatlan leszel, és az erő (force) kivételével minden sebzésnek ellenállsz.',
  },
  {
    key: 'superior-defense',
    names: ['superior defense'],
    ...ki,
    cost: 'free',
    summary: '3 fókusz: 1 percig (vagy amíg Cselekvésképtelen nem leszel) az erő (force) kivételével minden sebzésnek ellenállsz.',
  },
  // ---------- the paladins of level 20 (and 15) ----------
  {
    key: 'holy-nimbus-2014',
    names: ['holy nimbus'],
    text: /\bas an action\b/i,
    cost: 'action',
    ...oncePerLong,
    summary: 'Akció, 1 perc: a 30 lábon belül kört kezdő ellenségek 10 sugárzó sebzést kapnak; előny az ördögök és élőholtak varázslatai elleni mentőkre.',
  },
  {
    key: 'holy-nimbus',
    names: ['holy nimbus'],
    not: /\bas an action\b/i,
    ...transformed,
    summary: `Bónusz cselekvés, 10 perc: az aurádban kört kezdő ellenségek Karizma + jártasság sugárzó sebzést kapnak; előny az ördögök és élőholtak elleni mentőkre.${revived}`,
  },
  {
    key: 'elder-champion-2014',
    names: ['elder champion'],
    text: /\busing your action\b/i,
    cost: 'action',
    ...oncePerLong,
    summary:
      'Akció, 1 perc: köröd elején 10 HP; az 1 akciós varázslataid bónusz cselekvésként is mennek; a 10 lábon belüli ellenségek hátránnyal mentenek a varázslataid és a Channel Divinity-d ellen.',
  },
  {
    key: 'elder-champion',
    names: ['elder champion'],
    not: /\busing your action\b/i,
    ...transformed,
    summary: `Bónusz cselekvés, 1 perc: köröd elején 10 HP; az 1 akciós varázslataid bónusz cselekvésként is mennek; az aurádban álló ellenségek hátránnyal mentenek a varázslataid és a Channel Divinity-d ellen.${revived}`,
  },
  {
    key: 'avenging-angel-2014',
    names: ['avenging angel'],
    text: /\busing your action\b/i,
    cost: 'action',
    ...oncePerLong,
    summary:
      'Akció, 1 óra: 60 láb repülés; a 30 lábon belülre lépő (vagy ott kört kezdő) ellenség harconként egyszer Bölcsesség-mentőt dob, különben sebzésig Megrémült, és előnnyel támadják.',
  },
  {
    key: 'avenging-angel',
    names: ['avenging angel'],
    not: /\busing your action\b/i,
    ...transformed,
    summary: `Bónusz cselekvés, 10 perc: 60 láb repülés; az aurádban kört kezdő ellenség Bölcsesség-mentőt dob, különben sebzésig Megrémült, és előnnyel támadják.${revived}`,
  },
  {
    key: 'living-legend',
    names: ['living legend'],
    ...transformed,
    summary: `Bónusz cselekvés, 10 perc: előny a Karizma-próbákra; sikertelen mentő újradobása reakcióval; körödben egyszer egy mellé ment fegyveres támadás mégis talál.${revived}`,
  },
  {
    key: 'soul-of-vengeance',
    names: ['soul of vengeance'],
    ...auto,
    summary: 'Ha a megesküdött ellenséged (Vow of Enmity) támad, és eléred, reakcióval megütheted.',
  },
  // ---------- the rogue and the ranger ----------
  { key: 'elusive', names: ['elusive'], ...auto, summary: 'Ellened senki sem támad előnnyel, amíg nem vagy Cselekvésképtelen.' },
  {
    key: 'stroke-of-luck',
    names: ['stroke of luck'],
    text: /\bD20 Test\b/i,
    ...auto,
    uses: once,
    recharge: 'short',
    summary: 'Egy sikertelen támadásod vagy mentőd d20-a 20 lesz (a játék rákérdez; próbánál a DM számolja).',
  },
  {
    key: 'stroke-of-luck-2014',
    names: ['stroke of luck'],
    not: /\bD20 Test\b/i,
    pool: 'stroke-of-luck',
    ...auto,
    uses: once,
    recharge: 'short',
    summary: 'Egy mellé ment támadásod mégis talál (a játék rákérdez); vagy egy sikertelen próbád d20-a 20 (a DM számolja).',
  },
  {
    key: 'foe-slayer',
    names: ['foe slayer'],
    text: /\bd10 rather than a d6\b/i,
    ...auto,
    summary: "A Hunter's Mark kockája d10.",
  },
  { key: 'feral-senses', names: ['feral senses'], text: /\bBlindsight\b/i, ...auto, summary: '30 lábon belül látod a láthatatlant.' },
  { key: 'feral-senses-2014', names: ['feral senses'], not: /\bBlindsight\b/i, ...auto, summary: 'A láthatatlan lény ellen nem hátránnyal támadsz.' },
  // ---------- the casters ----------
  {
    key: 'sorcerous-restoration',
    names: ['sorcerous restoration'],
    text: /\bhalf your Sorcerer level\b/i,
    ...auto,
    uses: once,
    summary: 'Rövid pihenővel (hosszú pihenőnként egyszer) a szinted felének megfelelő varázslópont visszajön, amint legalább ennyi hiányzik.',
  },
  {
    key: 'sorcerous-restoration-2014',
    names: ['sorcerous restoration'],
    not: /\bhalf your Sorcerer level\b/i,
    ...auto,
    summary: 'Minden rövid pihenővel 4 varázslópont visszajön.',
  },
  {
    key: 'innate-sorcery',
    names: ['innate sorcery'],
    cost: 'bonus',
    uses: () => 2,
    recharge: 'long',
    summary: 'Bónusz cselekvés, 1 perc: +1 a varázslataid mentő-DC-jére, és előnnyel támadsz velük. (7. szinttől, ha elfogyott, 2 varázslópontért is.)',
  },
  { key: 'sorcery-incarnate', names: ['sorcery incarnate'], ...auto, summary: 'Ha az Innate Sorcery elfogyott, 2 varázslópontért újra használható.' },
  {
    key: 'arcane-apotheosis',
    names: ['arcane apotheosis'],
    ...auto,
    summary: 'Amíg az Innate Sorcery tart, a köreidben egy-egy Metamágia ingyen van.',
  },
  {
    key: 'magical-cunning',
    names: ['magical cunning'],
    cost: 'none',
    ...oncePerLong,
    restOnly: true,
    summary: '1 perc szertartás: a paktum-varázshelyeid fele (felfelé kerekítve) visszajön; Eldritch Masterrel mind.',
  },
  {
    key: 'eldritch-master-2014',
    names: ['eldritch master'],
    text: /\bspend 1 minute\b/i,
    cost: 'none',
    ...oncePerLong,
    restOnly: true,
    summary: '1 perc: minden elhasznált paktum-varázshelyed visszajön.',
  },
  {
    key: 'eldritch-master',
    names: ['eldritch master'],
    not: /\bspend 1 minute\b/i,
    ...auto,
    summary: 'A Magical Cunning minden paktum-varázshelyedet visszaadja.',
  },
  { key: 'supreme-healing', names: ['supreme healing'], ...auto, summary: 'A gyógyító varázslataid kockái a legnagyobbat érik.' },
  {
    key: 'war-gods-blessing',
    label: "Channel Divinity: War God's Blessing",
    names: ["war god's blessing"],
    text: /\bcast Shield of Faith or Spiritual Weapon\b/i,
    ...channelCleric,
    cost: 'bonus',
    target: 'creature',
    range: 60,
    choices: [
      { value: 'shield-of-faith', label: 'Shield of Faith' },
      { value: 'spiritual-weapon', label: 'Spiritual Weapon' },
    ],
    summary: 'Bónusz cselekvés: Shield of Faith vagy Spiritual Weapon varázshely és koncentráció nélkül, 1 percre.',
  },
  {
    key: 'blessing-of-the-trickster-2014',
    names: ['blessing of the trickster'],
    text: /\btouch a willing creature\b/i,
    cost: 'action',
    target: 'creature',
    range: 5,
    recharge: 'long',
    summary: 'Akció: egy megérintett társad 1 órán át előnnyel dob a Lopakodásra.',
  },
  {
    key: 'blessing-of-the-trickster',
    names: ['blessing of the trickster'],
    not: /\btouch a willing creature\b/i,
    cost: 'action',
    target: 'creature',
    range: 30,
    recharge: 'long',
    summary: 'Akció: te vagy egy 30 lábon belüli társad a hosszú pihenőig előnnyel dob a Lopakodásra.',
  },
  // ---------- the paladins' Channel Divinity ----------
  {
    key: 'turn-the-unholy',
    label: 'Channel Divinity: Turn the Unholy',
    names: ['turn the unholy'],
    ...channelPaladin14,
    cost: 'action',
    summary: 'Akció: a 30 lábon belüli ellenséges ördögök és élőholtak Bölcsesség-mentőt dobnak; akinek nem sikerül, 1 percig (vagy sebzésig) elűzve.',
  },
  {
    key: 'turn-the-faithless',
    label: 'Channel Divinity: Turn the Faithless',
    names: ['turn the faithless'],
    ...channelPaladin14,
    cost: 'action',
    summary: 'Akció: a 30 lábon belüli ellenséges tündérek és ördögök Bölcsesség-mentőt dobnak; akinek nem sikerül, 1 percig (vagy sebzésig) elűzve.',
  },
  {
    key: 'abjure-enemy',
    label: 'Channel Divinity: Abjure Enemy',
    names: ['abjure enemy'],
    ...channelPaladin14,
    cost: 'action',
    target: 'creature',
    range: 60,
    summary:
      'Akció: egy lény 60 lábon belül Bölcsesség-mentőt dob (ördög, élőholt: hátránnyal). Kudarc: 1 percig vagy sebzésig Megrémült, a sebessége 0; siker: a sebessége a fele.',
  },
  {
    key: 'abjure-foes',
    label: 'Channel Divinity: Abjure Foes',
    names: ['abjure foes'],
    ...channelPaladin,
    cost: 'action',
    aimed: true,
    summary:
      'Akció: Karizma-módosítónyi lény 60 lábon belül Bölcsesség-mentőt dob; akinek nem sikerül, 1 percig vagy sebzésig Megrémült (a körében csak egyfélét tehet: mozog, akciózik vagy bónusz cselekszik; ezt a DM vezeti).',
  },
];
