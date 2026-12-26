import { refuse, takeRequest, useActionRequest, type ActionRequest } from './actionRequest';
import { showPanel } from '../../showPanel';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  spellReachFeet,
  swiftCast,
  pointSpells,
  spellTargetCount,
  asCast,
  warMagicCost,
  deriveStats,
  featFreeLeft as featFreeLeftOf,
  chargedItem,
  chargeCost,
  chargeKey,
  featSpellsOf,
  castableSpells,
  heroFeats,
  invocationBoost,
  METAMAGIC_NOTE,
  metamagicCost,
  metamagicFits,
  metamagicGift,
  metamagicOf,
  CAPSTONE,
  stateOn,
  type MetamagicOption,
  TRANSMUTABLE,
  areaCells,
  areaBounds,
  parseTerrainRows,
  attackModifiers,
  combineMode,
  describeArea,
  distance,
  getRuleset,
  parseDice,
  spellDamage,
  spellDarts,
  spellBeams,
  spellMark,
  isSmiteSpell,
  smiteWaits,
  smiteAllowsRanged,
  spellRider,
  splitDarts,
  spellHealDice,
  summonOf,
  abilityKey,
  abilityLimit,
  abilityLimitLabel,
  abilitySpent,
  legendaryOf,
  legendaryWindow,
  monsterAbilitySpells,
  monsterSpellcasting,
  monsterSpellEntry,
  monsterSpellKey,
  monsterSpellUseLabel,
  monsterBlockSpells,
  monsterSpellRef,
  type ClientMsg,
  type DamagePart,
  type RoomView,
  type SpellDef,
  type TokenView,
  exhaustionStates,
} from '@rpg/shared';
import { api } from '../../api';
import { foldTable, showBubble, throwDiceOnTable } from '../../diceTable';
import { getAim, lockAim, setAim, useAim } from '../../aimStore';
import { useMonster } from '../../monsterStore';
import { SpellDetail, SpellPickerModal, castingShort, levelLabel, useCatalog, useSpells } from '../../Spells';

type Send = (m: ClientMsg) => void;

const CANNOT_ACT = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

/** Cast spells with the selected token: the slots, the spell book, the targets; the 3D dice throw, the server settles the rest. */
export function SpellPanel({
  view,
  send,
  token,
  targetId,
}: {
  view: RoomView;
  send: Send;
  token: TokenView | null;
  /** The target marked on the map: the default of what is cast. */
  targetId?: string | null;
}) {
  const spells = useSpells(view.rulesetId, view.worldId);
  const catalog = useCatalog(view.rulesetId, view.worldId);
  const isDm = view.you.role === 'dm';
  // a monster's saving-throw abilities (a breath, a Wing Attack): the DM casts them like spells, with their own DC and template
  const monster = useMonster(view.code, token?.monsterId, isDm);
  const abilitySpells = useMemo(() => (monster ? monsterAbilitySpells(monster) : []), [monster]);
  // the monster's Spellcasting block: its spells are listed (and counted) like a hero's
  const casting = useMemo(() => (monster ? monsterSpellcasting(monster) : null), [monster]);
  const [sel, setSel] = useState<string | null>(null);
  const [lvl, setLvl] = useState<number | null>(null); // the level chip shown in the picker (null: all)
  const [slot, setSlot] = useState(0);
  const [targets, setTargets] = useState<string[]>([]);
  const [anyOpen, setAnyOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [free, setFree] = useState(false);
  const [featFree, setFeatFree] = useState(false);
  const [byPoints, setByPoints] = useState(false);
  const [itemId, setItemId] = useState(''); // a charged item the spell is cast from (a wand, a staff): '' = none
  const [itemLevel, setItemLevel] = useState(0);
  const [asRitual, setAsRitual] = useState(false);
  const [riderType, setRiderType] = useState(''); // the damage type of a buff that offers some (Elemental Weapon, Spirit Shroud)
  const [weaponId, setWeaponId] = useState(''); // the weapon a spell touches (Magic Weapon ...): '' = the one in hand
  const [push, setPush] = useState(true);
  const [metaKey, setMetaKey] = useState(''); // a Metamagic option put on the cast ('' = none)
  const [metaType, setMetaType] = useState('fire'); // Transmuted Spell: the new damage type
  // a summoning spell with stat blocks (Find Familiar, Find Steed, Conjure Animals ...): the creatures to pick from ('' = a plain placeholder)
  const [summonOpts, setSummonOpts] = useState<
    { id: string; name: string; cr: string; hp: number; ac: number; scales: boolean; maxCount: number; variants: string[] }[]
  >([]);
  const [summonId, setSummonId] = useState('');
  const [summonCount, setSummonCount] = useState(1);
  const [summonVariant, setSummonVariant] = useState('');
  const picked = summonOpts.find((o) => o.id === summonId);
  const [excluded, setExcluded] = useState<string[]>([]);
  // Magic Missile: how many darts each chosen target gets
  const [dartSplit, setDartSplit] = useState<Record<string, number>>({});
  const aimState = useAim();
  const pending = useRef<number | null>(null);
  const sheet = token?.characterId ? view.characters.find((c) => c.id === token.characterId) : undefined;
  const allowed = !!token && (isDm || token.ownerId === view.you.playerId);

  // the spell of the list chosen; slots: the lowest free one at least the spell's level
  const listed = (spells ?? []).find((s) => s.id === sel);
  // the hero's own aimed abilities (a Dragonborn's breath, a teleport), listed by the server
  const abilities = token?.abilities ?? [];
  const own = abilities.find((a) => a.id === sel);
  const spell: SpellDef | null = own ?? abilitySpells.find((s) => s.id === sel) ?? (listed ? asCast(listed) : null);
  const max = token?.slotsMax ?? null;
  const used = token?.slotsUsed ?? [];
  const freeSlots = (l: number) => (max ? (max[l - 1] ?? 0) - (used[l - 1] ?? 0) : 0);

  useEffect(() => {
    setTargets([]);
  }, [token?.id]);
  useEffect(() => {
    if (!spell) return;
    if (spell.level === 0) return setSlot(0);
    // a monster's "Fireball (level 5 version)": its own level
    const up = casting ? monsterSpellEntry(casting, spell.name)?.upcast : undefined;
    if (up && up > spell.level) return setSlot(up);
    // the lowest free slot of the spell's level or above (none free: the spell's own level, the cast is refused with the reason)
    let l = spell.level;
    if (max)
      for (let k = spell.level; k <= 9; k++)
        if (freeSlots(k) > 0) {
          l = k;
          break;
        }
    setSlot(l);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a default when the spell or caster changes; a slot picked by hand stays
  }, [sel, token?.id]);

  useEffect(() => {
    setSummonOpts([]);
    setSummonId('');
    setSummonCount(1);
    setSummonVariant('');
    if (!spell || !summonOf(spell)) return;
    let live = true;
    api
      .summonOptions(view.code, spell.id, token?.id)
      .then((list) => {
        if (!live) return;
        setSummonOpts(list);
        if (list.length === 1) setSummonId(list[0].id); // the one creature the spell calls (a Summon spirit): chosen
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once per spell, the spell object is rebuilt every render
  }, [spell?.id, view.code, token?.id]);

  // the result comes back as the DM's notification entry: show it on the table
  useEffect(() => {
    if (pending.current === null) return;
    const mine = view.rolls.find(
      (r) => r.id > pending.current! && r.purpose.startsWith('Varázslat') && (isDm ? r.playerId === null : r.playerId === view.you.playerId),
    );
    if (mine) {
      pending.current = null;
      showBubble(mine.purpose, mine.text, 9000);
    }
  }, [view.rolls, isDm, view.you.playerId]);

  // an area spell: the template is put on the map (the click locks it); whoever stands in it is hit
  const area = spell?.area;
  // the hero's invocations: Agonizing Blast's damage, Eldritch Spear's range
  const boost = useMemo(
    () => (spell && sheet && catalog ? invocationBoost(sheet, heroFeats(sheet, catalog), spell, deriveStats(sheet, catalog).mods.cha) : null),
    [spell, sheet, catalog],
  );
  // the hero's Metamagic options (a sorcerer) that fit this spell, and the sorcery points left
  const metaOptions = useMemo(() => (sheet && catalog ? metamagicOf(heroFeats(sheet, catalog)) : []), [sheet, catalog]);
  const sorcery = token?.features?.find((f) => f.key === 'font-of-magic');
  const metaFits = spell && sorcery && !own ? metaOptions.filter((o) => metamagicFits(o, spell)) : [];
  const meta = metaFits.find((o) => o.key === metaKey) ?? null;
  const baseReach = spell ? (boost ? boost.reachFt : spellReachFeet(spell.range)) : null;
  // Distant Spell: twice the range, a touch 30 feet
  const reachFeet = meta?.key === 'distant' && baseReach ? (baseReach === 5 ? 30 : baseReach * 2) : baseReach;
  // the hero's feat spells (cast without a slot as the feat says) and the spells ready now (prepared)
  const withSpells = useMemo(() => (catalog && spells ? { ...catalog, spells } : null), [catalog, spells]);
  const featSpells = useMemo(() => (sheet && withSpells ? featSpellsOf(sheet, withSpells) : null), [sheet, withSpells]);
  const castable = useMemo(() => (sheet && withSpells ? castableSpells(sheet, withSpells) : null), [sheet, withSpells]);
  // the hero's charged items (wands, staves) that cast this spell, with the charges left
  const itemsFor = useMemo(() => {
    if (!spell || spell.level === 0 || !sheet) return [];
    const name = spell.name.toLowerCase();
    return sheet.equipment.flatMap((e) => {
      const item = chargedItem(e.name);
      if (!item || !item.spells.some((x) => x.name.toLowerCase() === name)) return [];
      return [
        { id: e.id, name: e.name, item, attuned: !item.attune || !!e.attuned, left: Math.max(0, item.max - (token?.featureUsed?.[chargeKey(e.id)] ?? 0)) },
      ];
    });
  }, [spell, sheet, token?.featureUsed]);
  const fromItem = itemsFor.find((x) => x.id === itemId) ?? null;
  const itemLevels =
    fromItem && spell ? [...Array(10 - spell.level).keys()].map((k) => spell.level + k).filter((l) => chargeCost(fromItem.item, spell, l) !== null) : [];
  const itemCost = fromItem && spell ? chargeCost(fromItem.item, spell, itemLevel) : null;
  useEffect(() => {
    // a spell the hero casts only from an item: the item is offered first
    const only = !!spell && itemsFor.length > 0 && !!castable && !castable.has(spell.id);
    setItemId(only ? itemsFor[0].id : '');
    setItemLevel(spell?.level ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a default when the spell or caster changes; a choice by hand stays
  }, [sel, token?.id, itemsFor.length]);
  const fsp = spell && spell.level > 0 ? featSpells?.get(spell.id) : undefined;
  const freeLeft = fsp ? featFreeLeftOf(fsp, token?.featureUsed) : 0; // null: at will
  const featFreeLeft = freeLeft === null || freeLeft > 0;
  const useFeatFree = !!fsp?.free && featFree && featFreeLeft && !fromItem;
  // a ritual spell may be cast as a ritual: no slot, 10 minutes longer, only out of combat
  // Psionic Sorcery: a psionic spell for its level in sorcery points
  const psionic = useMemo(() => (sheet && catalog ? pointSpells(deriveStats(sheet, catalog).features) : []), [sheet, catalog]);
  const canPoints = !!spell && !own && spell.level > 0 && !useFeatFree && !fromItem && psionic.includes(spell.name.toLowerCase());
  const usePoints = canPoints && byPoints;
  const canRitual = !!spell?.ritual && spell.level > 0 && !usePoints && !useFeatFree && !fromItem;
  const useRitual = canRitual && asRitual;
  useEffect(() => {
    // a feat's spell with no free slot left: offer the free cast first
    setFeatFree(!!fsp?.free && featFreeLeft && !(max && spell && [...Array(10 - spell.level).keys()].some((k) => freeSlots(spell.level + k) > 0)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a default when the spell or caster changes; a choice by hand stays
  }, [sel, token?.id]);
  // a ritual spell out of combat with no free slot of its level: offer the ritual first
  useEffect(() => {
    setAsRitual(!!spell?.ritual && spell.level > 0 && !view.battle.combat.active && !(max && freeSlots(spell.level) > 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a default when the spell, caster or fight changes; a choice by hand stays
  }, [sel, token?.id, view.battle.combat.active]);
  const selfShape = !!area && area.origin === 'self' && ['sphere', 'emanation', 'cylinder'].includes(area.shape);
  const locked = token && area && aimState?.casterId === token.id ? aimState.locked : null;
  useEffect(() => {
    if (!token || !allowed || !area) return;
    setAim({ casterId: token.id, area, rangeFt: area.origin === 'point' ? reachFeet : null, locked: selfShape ? { q: token.q, r: token.r } : null });
    return () => {
      if (getAim()?.casterId === token.id) setAim(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new template per spell and caster; the effect below keeps range and position current
  }, [spell?.id, token?.id, allowed]);
  // the template follows the panel: a longer range (Distant Spell) and, for a self-centred area, the caster's own step
  const casterId = token?.id;
  const casterQ = token?.q;
  const casterR = token?.r;
  const pointArea = area?.origin === 'point';
  useEffect(() => {
    const now = getAim();
    if (!now || now.casterId !== casterId || casterQ === undefined || casterR === undefined) return;
    const rangeFt = pointArea ? reachFeet : null;
    const self = selfShape ? { q: casterQ, r: casterR } : now.locked;
    if (now.rangeFt === rangeFt && now.locked?.q === self?.q && now.locked?.r === self?.r) return;
    setAim({ ...now, rangeFt, locked: self });
  }, [casterId, casterQ, casterR, pointArea, reachFeet, selfShape]);
  useEffect(() => setExcluded([]), [locked?.q, locked?.r, spell?.id]);
  const feetPer = view.battle.feetPerHex ?? 5;
  const inTemplate = useMemo(() => {
    if (!token || !area || !locked) return [];
    const bounds = areaBounds(
      parseTerrainRows(view.battle.terrainRows, view.battle.cols, view.battle.rows),
      view.battle.cols,
      view.battle.rows,
      view.battle.walls,
    );
    const covered = new Set(areaCells(area, { q: token.q, r: token.r }, locked, feetPer, bounds).map((h) => `${h.q},${h.r}`));
    return view.battle.tokens.filter(
      (x) => !x.dead && covered.has(`${x.q},${x.r}`) && (x.id !== token.id || area.origin === 'point') && !(own?.foes && x.kind === token.kind),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- token and locked are read by their coordinates
  }, [
    token?.id,
    token?.q,
    token?.r,
    area,
    own?.foes,
    locked?.q,
    locked?.r,
    feetPer,
    view.battle.tokens,
    view.battle.cols,
    view.battle.rows,
    view.battle.terrainRows,
  ]);

  const castSlot = spell ? (fromItem ? itemLevel : useFeatFree ? (fsp?.level ?? spell.level) : useRitual || usePoints ? spell.level : slot) : 0;
  const dartsN = spell && !area ? spellDarts(spell, castSlot) : null;
  // Eldritch Blast: the beams of the caster's level, Scorching Ray: the rays of the slot, split between the targets like the darts
  const beamsN = spell?.attack && !area ? spellBeams(spell, sheet?.level ?? 5, castSlot) : null;
  const splitN = dartsN ?? beamsN;
  const unit = dartsN ? 'dart' : 'sugár';
  // the target marked on the map is the default of the spell (one that only helps does not default to an enemy)
  const marked = view.battle.tokens.find((t) => t.id === targetId && !t.dead);
  const preset = useRef<string | null>(null);
  const markedTargets = (): string[] => {
    const helps = !!spell && !spellMark(spell) && (!!spell.heal || (!spell.attack && !spell.save && !spell.damage));
    return !marked || (helps && marked.kind !== token?.kind) ? [] : [marked.id];
  };
  useEffect(() => {
    const was = preset.current;
    preset.current = marked?.id ?? null;
    if (!marked) return setTargets((t) => t.filter((id) => id !== was)); // the mark taken back
    setTargets(markedTargets());
  }, [marked?.id, token?.id, spell?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- once per new mark on the map

  // the action bar asks for a spell: it is chosen, then cast as if the button was pressed
  const wanted = useActionRequest('spell', token?.id);
  const [armed, setArmed] = useState<ActionRequest | null>(null);
  const runArmed = useRef<() => void>(() => {});
  useEffect(() => {
    if (!wanted) return;
    takeRequest(wanted.n);
    setSel(wanted.id);
    // the spell already chosen: what was picked by hand gives way to the target marked on the map
    if (wanted.id === sel && marked) setTargets(markedTargets());
    setArmed(wanted);
  }, [wanted?.n]); // eslint-disable-line react-hooks/exhaustive-deps -- once per request from the map
  useEffect(() => {
    if (!armed || sel !== armed.id) return;
    // the slot, the targets and the dart split settle first
    const t = window.setTimeout(() => {
      setArmed(null);
      runArmed.current();
    }, 80);
    return () => window.clearTimeout(t);
  }, [armed, sel]);

  // a new target, or another slot: the darts are split evenly again (the DM / player can change it per target)
  const targetsKey = targets.join(',');
  useEffect(() => {
    if (!splitN) return setDartSplit({});
    const ids = targetsKey ? targetsKey.split(',') : [];
    const even = splitDarts(splitN, ids.length);
    setDartSplit(Object.fromEntries(ids.slice(0, even.length).map((id, i) => [id, even[i]])));
  }, [splitN, targetsKey]);

  const known = useMemo(() => {
    if (casting) return monsterBlockSpells(casting, spells ?? []);
    const ids = new Set(sheet?.spells ?? []);
    // the spells of the hero's charged items (a Wand of Fireballs) are listed too
    const fromItems = new Set((sheet?.equipment ?? []).flatMap((e) => chargedItem(e.name)?.spells.map((x) => x.name.toLowerCase()) ?? []));
    return (spells ?? []).filter((s) => ids.has(s.id) || fromItems.has(s.name.toLowerCase())).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  }, [spells, sheet?.spells, sheet?.equipment, casting]);

  if (!token || !allowed || (!known.length && !abilities.length && !isDm && !max)) return null;

  const others = view.battle.tokens.filter((t) => !t.dead);
  const feet = view.battle.feetPerHex ?? 5;
  const combat = view.battle.combat;
  const ownTurn = combat.active && combat.turnTokenId === token.id;
  const stuck = !isDm && token.conditions.some((c) => CANNOT_ACT.includes(c));
  const level = sheet?.level ?? 5;
  // Hunter's Mark, Hex: casting marks a creature, the damage comes with the caster's later hits
  const mark = spell ? spellMark(spell) : null;
  // Divine Favor, Fount of Moonlight: the caster's own hits get the dice, the cast hurts nobody
  const rider = spell && !mark ? spellRider(spell, castSlot) : null;
  const choices = rider?.types ?? rider?.modes;
  const chosenType = choices ? (choices.includes(riderType) ? riderType : choices[0]) : '';
  const parts: DamagePart[] =
    mark || rider
      ? []
      : spell?.heal
        ? [{ dice: spellHealDice(spell, castSlot) ?? '', flat: 0, type: 'gyógyítás' }]
        : spell
          ? spellDamage(spell, castSlot, level).map((p, i) => (i === 0 && boost?.flat ? { ...p, flat: p.flat + boost.flat } : p))
          : [];
  // a 2014 smite is cast first: it waits for the next weapon hit, with no target now
  const arming = !!spell && isSmiteSpell(spell) && smiteWaits(spell);
  // War Magic: the spell may take the place of an attack that is still left of the Attack action
  const swapCost = spell && !token.warMagicUsed ? warMagicCost(token.warMagic, spell.level) : 0;
  const warSwap = swapCost > 0 && (token.attacksLeft ?? 0) >= swapCost;
  // War Caster: a spell at the one that left the reach answers the opportunity attack (the server checks it)
  const warCast = !ownTurn && !!token.warCaster && !token.reactionUsed && !!token.opportunity?.length && !spell?.area;
  const needsTarget = !!(spell && !rider && !arming && (spell.attack || spell.save || spell.damage || spell.heal));
  // a spell on creatures that does no damage (Bless, Shield of Faith, Enlarge ...): its targets are picked the same way, as many as its text says
  // a touched weapon's buff (Elemental Weapon, Magic Weapon): its wielder is the one target (none: the caster's own weapon)
  const counted = spell ? (rider?.holder === 'target' && !area ? 1 : spellTargetCount(spell, castSlot)) : null;
  const targetMax = counted !== null && meta?.key === 'twinned' ? counted + 1 : counted; // Twinned Spell: one more
  const buffTargets = !!spell && !needsTarget && !area && !summonOf(spell) && targetMax !== null && reachFeet !== 0;
  const pickTargets = needsTarget || buffTargets;
  const reach = reachFeet;
  // without a picker on screen nothing is targeted (a marked token is not sent along with a spell on the caster)
  const hit = area ? (locked ? inTemplate.filter((x) => !excluded.includes(x.id)).map((x) => x.id) : []) : pickTargets ? targets : [];
  // a touched weapon (Magic Weapon, Elemental Weapon, Holy Weapon): which of the wielder's weapons; only the weapons the viewer may see
  // (their own hero's, or any for the DM); otherwise the server takes the one in hand
  const touchesWeapon = !!rider && rider.holder === 'target' && rider.weaponOnly && !rider.weaponDie;
  const wielder = touchesWeapon ? (view.battle.tokens.find((t) => t.id === hit[0]) ?? token) : null;
  const weaponChoices = (wielder?.handItems ?? []).filter((h) => !h.shield);
  const chosenWeapon = weaponChoices.find((h) => h.id === weaponId) ?? weaponChoices.find((h) => h.held) ?? weaponChoices[0];
  const aimedFar = !!(area && area.origin === 'point' && locked && reach !== null && distance({ q: token.q, r: token.r }, locked) * feet > reach);
  const farTarget =
    !area && pickTargets && spell && reach !== null
      ? targets.map((id) => others.find((t) => t.id === id)).find((t) => t && distance({ q: token.q, r: token.r }, { q: t.q, r: t.r }) * feet > reach)
      : undefined;

  // a feat's free cast may take its own casting time (Pact of the Chain: Find Familiar as an action)
  const usualTime = meta?.key === 'quickened' ? 'bonus' : spell && useFeatFree && fsp?.castAs ? fsp.castAs : spell?.castingTime;
  // a state of the hero (a surge of wild magic) lets a spell of an action go as the bonus action, while that is free
  const castingTime =
    spell && !own && !monsterSpellRef(spell.id) && usualTime === 'action' && ownTurn && !token.bonusUsed && swiftCast(token, spell) ? 'bonus' : usualTime;
  // Arcane Apotheosis: this turn's first one is free
  const metaFree = metamagicGift(token, !!token.features?.some((f) => f.key === 'arcane-apotheosis'), combat);
  const metaCostOf = (o: MetamagicOption) => (spell && !metaFree ? metamagicCost(o, spell, castSlot) : 0);
  const metaCost = meta ? metaCostOf(meta) : 0;
  const pointCost = usePoints && spell ? spell.level + metaCost : 0;
  // a monster ability: spent (Recharge, X/Day), or a legendary one off its turn and paid from the round's pool
  const ref = spell ? monsterSpellRef(spell.id) : null;
  const refAbility = ref ? abilitySpells.find((s) => s.id === spell!.id) : undefined;
  const refLimit = ref && monster ? abilityLimit(monster[ref.section]?.[ref.index]?.name ?? '') : null;
  const legend = monster ? legendaryOf(monster) : null;
  const refLegend = ref?.section === 'legendary' ? legend?.options.find((o) => o.index === ref.index) : undefined;
  const legendLeft = (legend?.uses ?? 0) - (token.legendaryUsed ?? 0);
  const ownFeature = own ? token.features?.find((f) => f.key === own.feature) : undefined;
  const swapsAttack = !!own?.asAttack && (token.attacksLeft ?? 0) > 0; // a breath in place of an attack still left
  let abilityBlock = '';
  if (own && ownFeature && ownFeature.left !== null && ownFeature.left < own.uses)
    abilityBlock = `Nincs több használat (${ownFeature.recharge === 'short' ? 'rövid' : 'hosszú'} pihenőig).`;
  if (ref && refLimit && abilitySpent(refLimit, token.abilityUsed?.[abilityKey(ref.section, ref.index)]))
    abilityBlock = 'Elhasználva (a Szörnyképességek panelen kézzel feltölthető).';
  else if (refLegend && legendaryWindow(view.battle.combat, view.battle.tokens, token))
    abilityBlock = legendaryWindow(view.battle.combat, view.battle.tokens, token);
  else if (refLegend && refLegend.cost > legendLeft) abilityBlock = `${Math.max(0, legendLeft)} legendás akció maradt, ez ${refLegend.cost}-be kerül.`;
  let block = '';
  if (!spell) block = 'Válassz varázslatot.';
  else if (stuck) block = 'Most nem tud varázsolni.';
  else if (abilityBlock) block = abilityBlock;
  else if (usePoints && (sorcery?.left ?? 0) < pointCost) block = `Ehhez ${pointCost} varázslópont kell (${sorcery?.left ?? 0} van).`;
  else if (meta && (sorcery?.left ?? 0) < metaCost) block = `A(z) ${meta.name} ${metaCost} varázslópontba kerül (${sorcery?.left ?? 0} van).`;
  else if (!isDm && isSmiteSpell(spell) && !smiteWaits(spell)) block = 'Sújtó varázslat: a Támadás panelen választod ki a találathoz.';
  else if (fromItem && !fromItem.attuned) block = `A(z) ${fromItem.name} használatához hangolódnod kell rá (a lapon).`;
  else if (fromItem && itemCost === null) block = `A(z) ${fromItem.name} ezen a szinten nem varázsolja.`;
  else if (fromItem && itemCost !== null && fromItem.left < itemCost)
    block = `A(z) ${fromItem.name} ehhez ${itemCost} töltetet kér, ${fromItem.left} van benne.`;
  else if (!isDm && !own && !fromItem && castable && !castable.has(spell.id))
    block = 'Nincs előkészítve (a következő hosszú pihenőnél, vagy ha a DM jóváhagyja).';
  else if (useRitual && combat.active) block = 'Rituálét csak harcon kívül (+10 perc).';
  else if (!isDm && !(spell.level === 0 || fromItem || useFeatFree || useRitual || usePoints || (max && freeSlots(slot) > 0)))
    block = `Nincs szabad ${slot}. szintű helyed.`;
  else if (!isDm && combat.active && castingTime === 'longer') block = 'Csak harcon kívül.';
  else if (own?.special && !locked) block = 'Kattints a térképen a helyre, ahová szánod.';
  else if (own?.noCost) block = aimedFar ? `Túl messze van (hatótáv ${reach} láb).` : '';
  else if (
    (!isDm || ownTurn) &&
    combat.active &&
    castingTime === 'action' &&
    !warCast &&
    !(ownTurn && swapsAttack) &&
    (!ownTurn || (token.actionUsed && !warSwap))
  )
    block = ownTurn ? 'Az akciót már elhasználtad.' : 'Nem a te köröd.';
  else if ((!isDm || ownTurn) && combat.active && castingTime === 'bonus' && (!ownTurn || token.bonusUsed))
    block = ownTurn ? 'A bónusz cselekvést már elhasználtad.' : 'Nem a te köröd.';
  else if (combat.active && (castingTime === 'reaction' || warCast) && token.reactionUsed) block = 'A reakciót már elhasználtad.';
  else if (area && needsTarget && !locked) block = `Kattints a térképen (${describeArea(area)}).`;
  else if (aimedFar) block = `Túl messze van (hatótáv ${reach} láb).`;
  else if (!area && pickTargets && !targets.length) block = 'Válassz célpontot.';
  else if (!area && pickTargets && !splitN && targetMax !== null && targets.length > targetMax)
    block = `Legfeljebb ${targetMax} célpont${targetMax > 1 ? ` (${spell.name})` : ''}.`;
  else if (farTarget) block = `${farTarget.name} túl messze van (hatótáv ${reach} láb).`;
  else if (splitN && targets.length > splitN) block = `Legfeljebb ${splitN} célpont (${splitN} ${unit}).`;
  else if (splitN && targets.reduce((a, id) => a + (dartSplit[id] ?? 0), 0) !== splitN)
    block = `Oszd el mind a ${splitN} ${dartsN ? 'dartot' : 'sugarat'} (most ${targets.reduce((a, id) => a + (dartSplit[id] ?? 0), 0)}).`;

  const cast = async () => {
    if (!spell || block || busy) return;
    setBusy(true);
    try {
      // the dice: the d20 of a spell attack (two with advantage / disadvantage), then the damage / healing dice
      let mode: 'normal' | 'adv' | 'dis' = 'normal';
      if (spell.attack) {
        const t0 = others.find((t) => t.id === hit[0]);
        if (t0) {
          const ft = distance({ q: token.q, r: token.r }, { q: t0.q, r: t0.r }) * feet;
          const m = attackModifiers(
            [...token.conditions, ...(token.helpedBy ? ['helped'] : []), ...exhaustionStates(token.exhaustion)],
            t0.dodging ? [...t0.conditions, 'dodging'] : t0.conditions,
            ft,
            spell.attack === 'melee',
          );
          if (!own && !monsterSpellRef(spell.id) && stateOn(token, CAPSTONE.innate)) m.adv.push(CAPSTONE.innate);
          mode = combineMode(m);
        }
      }
      const needD20 = spell.attack ? (mode === 'normal' ? 1 : 2) : 0;
      const spec: { sides: number; qty: number }[] = needD20 ? [{ sides: 20, qty: needD20 }] : [];
      // Magic Missile: one die a dart, in the order of the targets
      const dartDie = dartsN && parts.length === 1 && parts[0].dice ? parseDice(parts[0].dice) : null;
      if (dartsN && dartDie?.count === 1) spec.push({ sides: dartDie.sides, qty: dartsN });
      // an area that stays rolls its damage when it strikes (at the start of a turn), not now
      else if (!spell.persistent && !dartsN)
        for (const p of parts) {
          const d = p.dice ? parseDice(p.dice) : null;
          if (d) spec.push({ sides: d.sides, qty: d.count });
        }
      let d20: number[] | undefined;
      let dmg: number[][] | undefined;
      if (spec.length) {
        const { groups } = await throwDiceOnTable(spec);
        const pool = new Map(groups.map((g) => [g.sides, [...g.values]]));
        const take = (sides: number, n: number) => (pool.get(sides) ?? []).splice(0, n);
        if (needD20) d20 = take(20, needD20);
        dmg = dartsN
          ? dartDie?.count === 1
            ? [take(dartDie.sides, dartsN)]
            : undefined
          : spell.persistent
            ? undefined
            : parts.map((p) => {
                const d = p.dice ? parseDice(p.dice) : null;
                return d ? take(d.sides, d.count) : [];
              });
      }
      pending.current = view.rolls.at(-1)?.id ?? 0;
      send({
        type: 'cast',
        casterId: token.id,
        spellId: spell.id,
        ...(spell.level > 0 ? { slot: castSlot } : {}),
        ...(useFeatFree ? { featFree: true } : {}),
        ...(usePoints ? { points: true } : {}),
        ...(fromItem ? { itemId: fromItem.id } : {}),
        ...(useRitual ? { ritual: true } : {}),
        ...(chosenType ? { riderType: chosenType } : {}),
        ...(touchesWeapon && chosenWeapon ? { weaponId: chosenWeapon.id } : {}),
        ...(boost?.pushFt && !push ? { noPush: true } : {}),
        ...(meta ? { metamagic: meta.key, ...(meta.key === 'transmuted' ? { metamagicType: metaType } : {}) } : {}),
        ...(summonId && summonOpts.some((o) => o.id === summonId)
          ? { summonId, ...(summonCount > 1 ? { summonCount } : {}), ...(summonVariant && picked?.variants.includes(summonVariant) ? { summonVariant } : {}) }
          : {}),
        targetIds: hit,
        ...(dartsN ? { darts: hit.map((id) => dartSplit[id] ?? 0) } : {}),
        ...(beamsN ? { beams: hit.map((id) => dartSplit[id] ?? 0) } : {}),
        ...(area && locked ? { aim: locked, exclude: excluded } : {}),
        ...(d20 ? { d20 } : {}),
        ...(dmg ? { dmg } : {}),
        ...(isDm && free ? { free: true } : {}),
      });
      if (area && !selfShape) {
        lockAim(null); // the next cast is aimed anew
        if (own) setSel(null); // an ability is used once: the clicks on the map are clicks again
      }
      window.setTimeout(() => {
        if (pending.current !== null) {
          pending.current = null;
          foldTable();
        }
      }, 4000);
    } finally {
      setBusy(false);
    }
  };

  const toggleTarget = (id: string) => setTargets((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id].slice(0, 12)));
  const conditions = getRuleset(view.rulesetId).conditions;
  void conditions;
  const levels = [...new Set(known.map((s) => s.level))];
  // a long list: the chips show one level at a time (null: all)
  const shownLevels = lvl !== null && levels.includes(lvl) ? [lvl] : levels;

  runArmed.current = () => {
    if (!spell) return;
    const marked = view.battle.tokens.find((t) => t.id === targetId && !t.dead);
    // a spell on the caster alone, while somebody else is marked
    if (!area && reach === 0 && marked && marked.id !== token.id)
      return refuse(`${spell.name} csak magadra mondható, a célpont viszont ${marked.name}. Jobb klikk rajta törli a jelölést.`);
    // what has a choice to make is finished in the panel
    const upcast =
      spell.level > 0 && !!(spell.higher || spell.higherDice) && [...Array(9 - spell.level).keys()].some((k) => freeSlots(spell.level + k + 1) > 0);
    const aimIt = !!area && !selfShape && !locked;
    if (aimIt || upcast || summonOf(spell) || choices) {
      showPanel('.spell-panel');
      return refuse(
        aimIt
          ? `${spell.name}: kattints a térképen a ${own?.special ? 'helyre' : 'területre'}, majd ${own ? 'Használom' : 'Kasztolás'} a Varázslatok panelen.`
          : `${spell.name}: válaszd ki a részleteket a Varázslatok panelen, majd Kasztolás.`,
      );
    }
    if (pickTargets && !targets.length && marked && marked.kind !== token.kind)
      return refuse(`${spell.name} segítő varázslat, a célpont viszont ellenség (${marked.name}).`);
    if (pickTargets && !targets.length && !marked)
      return refuse(`${spell.name}: előbb jelölj célpontot (jobb klikk egy tokenen, vagy T; magadat is jelölheted).`);
    if (block) return refuse(`${spell.name}: ${block}`);
    void cast();
  };

  return (
    <section className="panel spell-panel">
      <h3>✨ Varázslatok</h3>
      {token.wild && <p className="muted small">🐾 Állatalakban nem tudsz varázsolni (kivétel: Beast Spells, és a Circle of the Moon saját listája).</p>}
      {max && (
        <div className="slot-row">
          {max.map((n, i) => {
            if (!n) return null;
            // the free slots first (filled), the spent ones after them (hollow): drawn circles, all of one size
            const free = Math.max(0, n - (used[i] ?? 0));
            return (
              <span
                key={i}
                className="slot-lvl"
                title={`${i + 1}. szintű varázshely: ${free} szabad / ${n}`}
                aria-label={`${i + 1}. szint: ${free}/${n} szabad`}
              >
                <b>{i + 1}.</b>
                {Array.from({ length: n }, (_, k) => (
                  <span key={k} className={`slot-pip ${k < free ? '' : 'used'}`} />
                ))}
              </span>
            );
          })}
        </div>
      )}
      {token.concentration && (
        <p className="small">
          🧠 Koncentrál: <b>{token.concentration}</b>
        </p>
      )}
      {levels.length > 1 && (
        <div className="chips" role="group" aria-label="Varázslatszint">
          <button className={`chip ${lvl === null ? 'on' : ''}`} onClick={() => setLvl(null)}>
            Mind
          </button>
          {levels.map((l) => (
            <button
              key={l}
              className={`chip ${lvl === l ? 'on' : ''}`}
              title={levelLabel(l)}
              onClick={() => {
                setLvl(l);
                if (spell && spell.level !== l) setSel(null);
              }}
            >
              {l === 0 ? 'Trükk' : `${l}.`} ({known.filter((s) => s.level === l).length})
            </button>
          ))}
        </div>
      )}
      <label>
        Varázslat
        <select value={sel ?? ''} onChange={(e) => setSel(e.target.value || null)}>
          <option value="">– válassz –</option>
          {abilitySpells.length > 0 && (
            <optgroup label="🐉 Szörnyképességek">
              {abilitySpells.map((s) => {
                const r = monsterSpellRef(s.id)!;
                const lim = abilityLimit(monster?.[r.section]?.[r.index]?.name ?? '');
                const cost = r.section === 'legendary' ? legend?.options.find((o) => o.index === r.index)?.cost : undefined;
                return (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {lim ? ` (${abilityLimitLabel(lim)}${abilitySpent(lim, token.abilityUsed?.[abilityKey(r.section, r.index)]) ? ', elhasználva' : ''})` : ''}
                    {cost ? ` – 👑 legendás, ${cost} akció` : ''}
                  </option>
                );
              })}
            </optgroup>
          )}
          {abilities.length > 0 && (
            <optgroup label="⭐ Képességek">
              {abilities.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </optgroup>
          )}
          {shownLevels.map((l) => (
            <optgroup key={l} label={levelLabel(l)}>
              {known
                .filter((s) => s.level === l)
                .map((s) => {
                  const e = casting ? monsterSpellEntry(casting, s.name) : undefined;
                  const used = e?.use.kind === 'day' ? (token.abilityUsed?.[monsterSpellKey(e)] ?? 0) : 0;
                  return (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.concentration ? ' (konc.)' : ''}
                      {e ? ` – ${monsterSpellUseLabel(e)}${e.upcast && e.upcast > s.level ? `, ${e.upcast}. szinten` : ''}` : ''}
                      {e?.use.kind === 'day' ? ` (${Math.max(0, e.use.per - used)} maradt)` : ''}
                    </option>
                  );
                })}
            </optgroup>
          ))}
        </select>
      </label>
      {isDm && (
        <div className="btn-row">
          <button onClick={() => setAnyOpen(true)}>🔍 Bármely varázslat (DM)…</button>
          {max && (
            <label className="inline small">
              <input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} /> hely nélkül
            </label>
          )}
        </div>
      )}
      {spell && (
        <>
          <details className="dm-edit">
            <summary>
              {spell.name} –{' '}
              {own
                ? `képesség${own.save ? `, ${own.save.ability.toUpperCase()} mentő DC ${own.saveDc}` : ''}${own.area && !own.special ? `, ${describeArea(own.area)}` : ''}, ${own.range}`
                : refAbility
                  ? `szörnyképesség, ${refAbility.save?.ability.toUpperCase()} mentő DC ${refAbility.saveDc}${refAbility.area ? `, ${describeArea(refAbility.area)}` : ''}`
                  : `${levelLabel(spell.level)}, ${castingShort(spell.castingText)}, ${spell.range}`}
            </summary>
            <SpellDetail spell={spell} />
          </details>
          {itemsFor.length > 0 && (
            <label title="Töltetes tárgyból (pálca, bot): nem kell hozzá varázshely, a tárgy töltetét viszi; a mentő DC-je a tárgyé, ha van neki">
              Tárgyból
              <select value={itemId} onChange={(e) => (setItemId(e.target.value), setItemLevel(spell.level))}>
                <option value="">– a saját varázshelyemből –</option>
                {itemsFor.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} ({x.left}/{x.item.max} töltet{x.attuned ? '' : ', nincs hangolva'})
                  </option>
                ))}
              </select>
            </label>
          )}
          {fromItem && itemLevels.length > 1 && (
            <label>
              Szint
              <select value={itemLevel} onChange={(e) => setItemLevel(Number(e.target.value))}>
                {itemLevels.map((l) => (
                  <option key={l} value={l} disabled={(chargeCost(fromItem.item, spell, l) ?? 99) > fromItem.left}>
                    {l}. szint ({chargeCost(fromItem.item, spell, l)} töltet)
                  </option>
                ))}
              </select>
            </label>
          )}
          {fsp?.free && !fromItem && (
            <label
              className="inline small"
              title={`${fsp.feat}: ${fsp.free === 'atwill' ? 'tetszés szerint, hely nélkül' : `hosszú pihenőnként ${fsp.uses ?? 1}× hely nélkül`}`}
            >
              <input type="checkbox" checked={useFeatFree} disabled={!featFreeLeft} onChange={(e) => setFeatFree(e.target.checked)} /> Hely nélkül ({fsp.feat}
              {fsp.free === 'long'
                ? featFreeLeft
                  ? (fsp.uses ?? 1) > 1
                    ? `, még ${freeLeft}/${fsp.uses} a hosszú pihenőig`
                    : ', 1/hosszú pihenő'
                  : ', elhasználva'
                : ', tetszés szerint'}
              )
            </label>
          )}
          {canPoints && (
            <label className="inline small" title="Psionic Sorcery: varázshely helyett a varázslat szintjének megfelelő varázslópontért">
              <input type="checkbox" checked={usePoints} onChange={(e) => setByPoints(e.target.checked)} /> Varázslópontból ({spell.level} pont, hely nélkül)
            </label>
          )}
          {canRitual && (
            <label className="inline small" title="Rituáléként: nem kell hozzá varázshely, de 10 perccel tovább tart, ezért harcban nem megy">
              <input type="checkbox" checked={useRitual} onChange={(e) => setAsRitual(e.target.checked)} /> Rituáléként (hely nélkül, +10 perc)
            </label>
          )}
          {boost?.pushFt ? (
            <label className="inline small" title="Ha a varázslat eltalál valakit, ellöki tőled egyenesen; falnál, másik lénynél vagy a pálya szélén megáll">
              <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} /> Repelling Blast: lökés ({boost.pushFt} láb)
            </label>
          ) : null}
          {summonOpts.length > 0 && (
            <label title="A megidézett lény a bestiary statblokkját kapja (élet, VÉ, sebesség, támadások); a gazdája a saját körében mozgatja és támad vele">
              Lény
              <select value={summonId} onChange={(e) => (setSummonId(e.target.value), setSummonCount(1), setSummonVariant(''))}>
                <option value="">– helyőrző token (a DM állítja be) –</option>
                {summonOpts.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.scales ? `${o.name} (HP és VÉ a hely szintjétől függ)` : `${o.name} (CR ${o.cr}, ${o.hp} HP, VÉ ${o.ac})`}
                  </option>
                ))}
              </select>
            </label>
          )}
          {picked && picked.variants.length > 0 && (
            <label title="A szellem változata: ez adja az alap életerejét és azt, hogy mely támadásai és képességei vannak">
              Változat
              <select value={summonVariant} onChange={(e) => setSummonVariant(e.target.value)}>
                <option value="">– minden változat (a DM szűkíti) –</option>
                {picked.variants.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(summonOpts.find((o) => o.id === summonId)?.maxCount ?? 1) > 1 && (
            <label title="Egy idézéssel ennyi darab fér a varázslat CR-keretébe (CR 2: 1, CR 1: 2, CR 1/2: 4, CR 1/4: 8)">
              Darab
              <select
                value={Math.min(summonCount, summonOpts.find((o) => o.id === summonId)!.maxCount)}
                onChange={(e) => setSummonCount(Number(e.target.value))}
              >
                {Array.from({ length: summonOpts.find((o) => o.id === summonId)!.maxCount }, (_, k) => k + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
          {spell.level > 0 && max && !useFeatFree && !useRitual && !usePoints && !fromItem && (
            <label>
              Hely szintje
              <select value={slot} onChange={(e) => setSlot(Number(e.target.value))}>
                {Array.from({ length: 10 - spell.level }, (_, k) => spell.level + k)
                  .filter((l) => l === spell.level || (max[l - 1] ?? 0) > 0)
                  .map((l) => (
                    <option key={l} value={l}>
                      {l}. szint ({freeSlots(l)} szabad){l > spell.level ? ' – magasabb hely' : ''}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {choices && (
            <label>
              {rider?.modes ? 'Hatás' : 'Sebzéstípus'}
              <select value={chosenType} onChange={(e) => setRiderType(e.target.value)}>
                {choices.map((t) => (
                  <option key={t} value={t}>
                    {t === 'enlarge' ? 'Nagyítás' : t === 'reduce' ? 'Kicsinyítés' : t}
                  </option>
                ))}
              </select>
            </label>
          )}
          {touchesWeapon && weaponChoices.length > 0 && (
            <label title="A varázslat ezt a fegyvert érinti: csak az ezzel tett támadások kapják a bónuszt">
              Fegyver
              <select value={chosenWeapon?.id ?? ''} aria-label="Fegyver" onChange={(e) => setWeaponId(e.target.value)}>
                {weaponChoices.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                    {h.held ? ' (kézben)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {spell && metaFits.length > 0 && (
            <label title={meta ? METAMAGIC_NOTE[meta.key] : 'Metamágia: egy opció varázslópontért (Font of Magic)'}>
              Metamágia ({sorcery?.left ?? 0} pont)
              <select value={meta?.key ?? ''} aria-label="Metamágia" onChange={(e) => setMetaKey(e.target.value)}>
                <option value="">nincs</option>
                {metaFits.map((o) => (
                  <option key={o.key} value={o.key} disabled={(sorcery?.left ?? 0) < metaCostOf(o)}>
                    {o.name} ({metaCostOf(o)} pont)
                  </option>
                ))}
              </select>
              {meta?.key === 'transmuted' && (
                <select value={metaType} aria-label="Új sebzéstípus" onChange={(e) => setMetaType(e.target.value)}>
                  {TRANSMUTABLE.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              )}
            </label>
          )}
          {meta && <p className="muted small">🔮 {METAMAGIC_NOTE[meta.key]}</p>}
          {own?.special && (
            <div className="spell-targets">
              <span className="muted small">
                {locked ? `Hely kijelölve (${distance({ q: token.q, r: token.r }, locked) * feet} láb).` : 'Kattints a térképen a helyre (jobb klikk: újra).'}
              </span>
              {locked && (
                <button className="btn-mini" onClick={() => lockAim(null)}>
                  ↺ Újracélzás
                </button>
              )}
            </div>
          )}
          {area && !own?.special && (needsTarget || !!rider) && (
            <div className="spell-targets">
              <span className="muted small">
                Terület: <b>{describeArea(area)}</b>
                {selfShape
                  ? ' (körülötted)'
                  : locked
                    ? ''
                    : ' – kattints a térképen a ' + (area.origin === 'point' ? 'célpontra' : 'irányra') + ' (jobb klikk: újra)'}
              </span>
              {locked && !selfShape && (
                <button className="btn-mini" onClick={() => lockAim(null)}>
                  ↺ Újracélzás
                </button>
              )}
              {(locked || selfShape) &&
                inTemplate.map((x) => (
                  <label key={x.id} className="inline small">
                    <input
                      type="checkbox"
                      checked={!excluded.includes(x.id)}
                      onChange={() => setExcluded((e) => (e.includes(x.id) ? e.filter((y) => y !== x.id) : [...e, x.id]))}
                    />{' '}
                    {x.name}
                    {x.kind === 'pc' ? ' (társ)' : ''} · {distance({ q: token.q, r: token.r }, { q: x.q, r: x.r }) * feet} láb
                  </label>
                ))}
              {(locked || selfShape) && !inTemplate.length && <span className="muted small">Senki sincs a sablonban.</span>}
            </div>
          )}
          {!area && pickTargets && (
            <div className="spell-targets">
              <span className="muted small">Célpontok{spell.attack || (!spell.save && !spell.heal) ? '' : ' (egy dobás, mindenki külön mentőt dob)'}:</span>
              {others
                .filter((t) => reach === null || distance({ q: token.q, r: token.r }, { q: t.q, r: t.r }) * feet <= reach || targets.includes(t.id))
                .map((t) => {
                  const d = distance({ q: token.q, r: token.r }, { q: t.q, r: t.r }) * feet;
                  return (
                    <label key={t.id} className="inline small">
                      <input type="checkbox" checked={targets.includes(t.id)} onChange={() => toggleTarget(t.id)} /> {t.name} · {d} láb
                      {splitN && targets.includes(t.id) && (
                        <select
                          className="dart-count"
                          aria-label={`${t.name}: ${dartsN ? 'dartok' : 'sugarak'}`}
                          title={`Ennyi ${unit} megy erre a célpontra`}
                          value={dartSplit[t.id] ?? 0}
                          onChange={(e) => setDartSplit((m) => ({ ...m, [t.id]: Number(e.target.value) }))}
                        >
                          {Array.from({ length: splitN }, (_, k) => k + 1).map((n) => (
                            <option key={n} value={n}>
                              {n} {unit}
                            </option>
                          ))}
                        </select>
                      )}
                    </label>
                  );
                })}
            </div>
          )}
          <p className="muted small">
            {spell.attack ? `Varázstámadás (${spell.attack === 'melee' ? 'közel' : 'táv'}). ` : ''}
            {spell.save ? `${spell.save.ability.toUpperCase()} mentő${spell.save.half ? ', siker: fele' : ''}. ` : ''}
            {splitN
              ? `${splitN} ${unit}, mindegyik ${beamsN ? 'külön támadás, ' : ''}${parts.map((p) => `${p.dice}${p.flat ? `+${p.flat}` : ''}${p.type ? ` ${p.type}` : ''}`).join(' + ')}; a célpontok között szétosztható.`
              : mark
                ? `Megjelöli a célpontot: amíg tart, ${mark.weaponOnly ? 'a fegyveres' : 'minden'} találatod +${mark.dice}${mark.type ? ` ${mark.type}` : ''} sebzést okoz neki.`
                : arming
                  ? `Előre elmondott sújtás: a következő ${smiteAllowsRanged(spell!) ? '' : 'közelharci '}fegyveres találatod viszi (+${parts[0] ? `${parts[0].dice}${parts[0].type ? ` ${parts[0].type}` : ''}` : ''}), amíg koncentrálsz.`
                  : rider?.weaponDie
                    ? `Erősítés: amíg tart, a bunkód / furkósbotod közelharci kockája ${rider.weaponDie} (szinttel nő), és a varázsló képességeddel támadsz és sebzel vele${rider.force ? '; a Támadás panelen force sebzést is választhatsz' : ''}.`
                    : rider?.modes
                      ? chosenType === 'reduce'
                        ? `Kicsinyítés: a célpont fegyveres és pusztakezes találata −${rider.dice} sebzést okoz (legalább 1), Erő-mentője hátránnyal megy. Az ellenfél Con-mentőt dob ellene.`
                        : `Nagyítás: a célpont fegyveres és pusztakezes találata +${rider.dice} sebzést okoz, Erő-mentője előnnyel megy. Az ellenfél Con-mentőt dob ellene.`
                      : rider
                        ? `Erősítés: amíg tart, ${rider.holder === 'self' ? '' : rider.weaponOnly ? 'a megérintett fegyver ' : 'a kiválasztott lények '}${rider.meleeOnly ? 'közelharci ' : rider.weaponOnly && rider.holder === 'self' ? 'fegyveres ' : ''}találat${rider.holder === 'self' ? 'od' : 'a'} ${[rider.attackBonus ? `+${rider.attackBonus} a támadásra` : '', rider.dice ? `+${rider.dice}${chosenType || rider.type ? ` ${chosenType || rider.type}` : ''} sebzés` : '', rider.flat ? `+${rider.flat} sebzés` : ''].filter(Boolean).join(', ')}${rider.within ? ` (${rider.within} lábon belül)` : ''}${rider.untilNextTurn ? ', a következő köröd végéig' : ''}.`
                        : parts.length
                          ? `Kockák: ${parts.map((p) => `${p.dice}${p.type ? ` ${p.type}` : ''}`).join(' + ')}.`
                          : ''}
          </p>
        </>
      )}
      <div className="btn-row">
        <button className="primary" disabled={!!block || busy} title={block || 'A kockák az asztalra gurulnak'} onClick={() => void cast()}>
          {busy ? 'Gurul…' : own ? '⭐ Használom' : '✨ Kasztolás'}
        </button>
        {block && <span className="muted small">{block}</span>}
      </div>
      {anyOpen && (
        <SpellPickerModal spells={spells} title="Bármely varázslat" onPick={(s) => (setSel(s.id), setAnyOpen(false))} onClose={() => setAnyOpen(false)} />
      )}
    </section>
  );
}
