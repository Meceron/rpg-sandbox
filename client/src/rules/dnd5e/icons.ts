// The pictures of the action bar: World of Warcraft icons, loaded from Wowhead's image server (they are Blizzard's art, so none of them is
// copied into the project). An action whose picture does not load shows a sign instead.
import { catalogImageUrl, type SpellDef, type SpellIcon } from '@rpg/shared';
import { iconRefUrl, wowheadIconUrl } from '../../iconRef';

export const iconUrl = wowheadIconUrl;

export const UNKNOWN_ICON = 'inv_misc_questionmark';

/** The first rule whose pattern is in the name. */
const byName = (rules: [RegExp, string][], name: string): string | undefined => rules.find(([re]) => re.test(name))?.[1];

const WEAPONS: [RegExp, string][] = [
  [/unarmed|fegyvertelen|fist|ütés/i, 'inv_gauntlets_05'],
  [/crossbow/i, 'inv_weapon_crossbow_01'],
  [/longbow/i, 'inv_weapon_bow_07'],
  [/bow|íj/i, 'inv_weapon_bow_05'],
  [/greatsword/i, 'inv_sword_07'],
  [/shortsword/i, 'inv_sword_17'],
  [/rapier/i, 'inv_sword_30'],
  [/scimitar/i, 'inv_sword_43'],
  [/sword|blade|kard/i, 'inv_sword_04'],
  [/dagger|tőr/i, 'inv_weapon_shortblade_05'],
  [/greataxe/i, 'inv_axe_09'],
  [/handaxe|throwing axe/i, 'inv_throwingaxe_01'],
  [/axe|balta/i, 'inv_axe_01'],
  [/maul|hammer|kalapács/i, 'inv_hammer_05'],
  [/mace|morningstar|flail/i, 'inv_mace_01'],
  [/club|bunkó/i, 'inv_mace_05'],
  [/staff|bot\b/i, 'inv_staff_08'],
  [/javelin/i, 'inv_spear_07'],
  [/spear|pike|lance|glaive|halberd|trident|lándzsa/i, 'inv_spear_05'],
  [/bite|harapás/i, 'ability_druid_ferociousbite'],
  [/claw|karom|rend|talon/i, 'ability_druid_rake'],
];

export const attackIcon = (name: string): string => byName(WEAPONS, name) ?? 'ability_warrior_savageblow';

const SPELLS: [RegExp, string][] = [
  [/^fire ?bolt/i, 'spell_fire_flamebolt'],
  [/fireball/i, 'spell_fire_fireball02'],
  [/burning hands/i, 'spell_fire_incinerate'],
  [/scorching ray/i, 'spell_fire_soulburn'],
  [/ray of frost|frost ?bolt/i, 'spell_frost_frostbolt02'],
  [/ice storm|cone of cold/i, 'spell_frost_frostnova'],
  [/magic missile|moonbeam/i, 'spell_nature_starfall'],
  [/^shield$/i, 'spell_holy_powerwordshield'],
  [/mage armor/i, 'spell_magic_magearmor'],
  [/armor of agathys/i, 'spell_frost_frostarmor02'],
  [/hold (person|monster)/i, 'spell_nature_earthbind'],
  [/healing word|cure wounds|healing surge/i, 'spell_holy_flashheal'],
  [/mass .*(heal|cure)|prayer of healing|^aid$/i, 'spell_holy_prayerofhealing'],
  [/revivify|raise dead|resurrection/i, 'spell_holy_resurrection'],
  [/^bless/i, 'spell_holy_prayeroffortitude'],
  [/shield of faith/i, 'spell_holy_devotionaura'],
  [/sacred flame/i, 'spell_holy_searinglight'],
  [/guiding bolt/i, 'spell_holy_holybolt'],
  [/spirit guardians/i, 'spell_holy_guardianspirit'],
  [/smite/i, 'spell_holy_righteousfury'],
  [/thunderwave|shatter/i, 'spell_nature_thunderclap'],
  [/chain lightning/i, 'spell_nature_chainlightning'],
  [/eldritch blast/i, 'spell_shadow_shadowbolt'],
  [/^hex$|bane|curse/i, 'spell_shadow_curseofsargeras'],
  [/hunter.s mark/i, 'ability_hunter_snipershot'],
  [/misty step|teleport|dimension door/i, 'spell_arcane_blink'],
  [/^sleep/i, 'spell_nature_sleep'],
  [/haste/i, 'spell_nature_bloodlust'],
  [/faerie fire/i, 'spell_nature_faeriefire'],
  [/entangle|vine/i, 'spell_nature_stranglevines'],
  [/^fly$/i, 'ability_druid_flightform'],
  [/find familiar|conjure|summon|find steed/i, 'spell_nature_spiritwolf'],
  [/polymorph/i, 'spell_nature_polymorph'],
  [/^light$/i, 'spell_holy_magicalsentry'],
  [/poison spray/i, 'spell_nature_corrosivebreath'],
  [/acid/i, 'spell_nature_acid_01'],
  [/toll the dead/i, 'spell_shadow_deathscream'],
  [/chill touch/i, 'spell_shadow_chilltouch'],
  [/vicious mockery/i, 'spell_shadow_mindsteal'],
  [/mind sliver/i, 'spell_shadow_siphonmana'],
  [/charm|command|suggestion/i, 'spell_shadow_charm'],
  [/darkness/i, 'spell_shadow_twilight'],
  [/invisibility|mirror image/i, 'spell_magic_lesserinvisibilty'],
  [/dispel/i, 'spell_holy_dispelmagic'],
];

const BY_DAMAGE: Record<string, string> = {
  fire: 'spell_fire_flamebolt',
  cold: 'spell_frost_frostbolt02',
  lightning: 'spell_nature_lightning',
  thunder: 'spell_nature_thunderclap',
  acid: 'spell_nature_acid_01',
  poison: 'spell_nature_corrosivebreath',
  necrotic: 'spell_shadow_shadowbolt',
  radiant: 'spell_holy_holybolt',
  psychic: 'spell_shadow_mindsteal',
  force: 'spell_nature_starfall',
};

const BY_SCHOOL: Record<string, string> = {
  A: 'spell_holy_powerwordshield',
  C: 'spell_shadow_summonvoidwalker',
  D: 'spell_holy_mindvision',
  E: 'spell_shadow_charm',
  I: 'spell_magic_lesserinvisibilty',
  N: 'spell_shadow_raisedead',
  T: 'spell_nature_enchantarmor',
  V: 'spell_fire_fireball',
};

/** By the spell's name; an unlisted one by what it does: heals, the damage it deals, its school. */
export function spellIcon(s: Pick<SpellDef, 'name' | 'heal' | 'damage' | 'school'>): string {
  return (
    byName(SPELLS, s.name) ??
    (s.heal ? 'spell_holy_heal' : undefined) ??
    BY_DAMAGE[(s.damage?.[0]?.type ?? '').toLowerCase()] ??
    BY_SCHOOL[s.school] ??
    UNKNOWN_ICON
  );
}

const FEATURES: [RegExp, string][] = [
  [/^second-wind/, 'spell_nature_healingtouch'],
  [/^action-surge/, 'ability_warrior_innerrage'],
  [/^rage/, 'ability_druid_enrage'],
  [/^reckless/, 'ability_criticalstrike'],
  [/^lay-on-hands/, 'spell_holy_layonhands'],
  [/^bardic/, 'inv_misc_drum_01'],
  [/^wild-shape/, 'ability_druid_catform'],
  [/^(divine|turn-undead)/, 'spell_holy_holysmite'],
  [/^(flurry|patient|step-)/, 'ability_monk_roundhousekick'],
  [/^(font-of-magic|arcane)/, 'spell_arcane_arcane04'],
  [/^health-funnel/, 'spell_shadow_lifedrain'],
  [/^breath-weapon/, 'spell_fire_flamebolt'],
  [/^(radiance|corona)/, 'spell_holy_holybolt'],
  [/^destructive-wrath/, 'spell_nature_lightning'],
  [/^(invoke-duplicity|trickery-cloak|shadow-cloak|psychic-veil)/, 'spell_magic_lesserinvisibilty'],
  [/^(shadow-step|psychic-teleportation|steps-of-the-fey|travel-|moonlight-step)/, 'spell_arcane_blink'],
  [/^elemental-/, 'spell_nature_starfall'],
  [/^(portent|clairvoyant)/, 'spell_holy_mindvision'],
  [/^(primal-companion|companion-)/, 'spell_nature_spiritwolf'],
  [/^wholeness-of-body/, 'spell_nature_healingtouch'],
  [/^vitality-of/, 'spell_nature_stranglevines'],
];

export const featureIcon = (key: string): string => byName(FEATURES, key) ?? 'ability_marksmanship';

export const TURN_ICONS = {
  dash: 'ability_rogue_sprint',
  disengage: 'ability_rogue_feint',
  dodge: 'spell_shadow_shadowward',
  hide: 'ability_stealth',
  help: 'spell_holy_sealofprotection',
  ready: 'inv_misc_pocketwatch_01',
} as const;

/** The picture of an action: an uploaded image, else the icon an editor chose, else the automatic Wowhead icon. */
export function slotPicture(s: { image?: string; iconRef?: SpellIcon; icon: string }, imageKey: string): string {
  return s.image ? catalogImageUrl(s.image, imageKey) : s.iconRef ? iconRefUrl(s.iconRef) : iconUrl(s.icon);
}
