import { refuse, takeRequest, useActionRequest, type ActionRequest } from './actionRequest';
import { choicesAfter, strikeResult, type Carried } from './strikePlan';
import { useAttackOptions } from './useAttackOptions';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  acOf,
  ATTACK_LIMITS,
  attackModifiers,
  castableSpells,
  combineMode,
  distance,
  getRuleset,
  isSmiteSpell,
  MANEUVERS,
  superiorityDie,
  smiteWaits,
  parseDamageExpr,
  parseDice,
  smiteAllowsRanged,
  spellDamage,
  withRiders,
  type AttackOption,
  type ClientMsg,
  type DamagePart,
  type RollMode,
  type RoomView,
  type TokenView,
  exhaustionStates,
} from '@rpg/shared';
import type { Session } from '../../api';
import { foldTable, showBubble, throwDiceOnTable } from '../../diceTable';
import { useCatalog, useSpells } from '../../Spells';

type Send = (m: ClientMsg) => void;

const CANNOT_ACT = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];
export const sign = (n: number) => (n < 0 ? `${n}` : `+${n}`);
export const partText = (p: DamagePart) => `${p.dice}${p.flat ? (p.dice ? sign(p.flat) : `${p.flat}`) : ''}${p.type ? ` ${p.type}` : ''}`.trim();

interface Props {
  view: RoomView;
  send: Send;
  session: Session;
  token: TokenView | null;
  targetId: string | null;
  setTargetId: (id: string | null) => void;
  picking: boolean;
  setPicking: (v: boolean) => void;
}

/** Attack with the selected token: pick one of its attacks and a target; the 3D dice decide, the server applies the result. */
export function AttackPanel({ view, send, session, token, targetId, setTargetId, picking, setPicking }: Props) {
  const isDm = view.you.role === 'dm';
  const me = view.you.playerId;
  const allowed = !!token && (isDm || token.ownerId === me);
  const [attackId, setAttackId] = useState('custom');
  const [custom, setCustom] = useState({ name: 'Támadás', bonus: '5', damage: '1d8+3', type: '', rangeFt: '5' });
  const [manual, setManual] = useState<RollMode>('normal');
  const [busy, setBusy] = useState(false);
  const [reaction, setReaction] = useState(false); // an attack out of turn: a reaction
  const [forgo, setForgo] = useState(false); // Pact of the Chain / the Legion: the familiar attacks in place of one of its master's attacks
  const [smite, setSmite] = useState(0); // Divine Smite: the level of the slot to spend on the next hit (0 = none)
  // a smite spell cast with this hit (Searing Smite, Shining Smite ...) and its slot level
  const [smiteSpell, setSmiteSpell] = useState('');
  const [smiteSlot, setSmiteSlot] = useState(0);
  const [power, setPower] = useState(false); // Great Weapon Master / Sharpshooter (2014): -5 to hit, +10 damage
  const [maneuver, setManeuver] = useState(''); // a Battle Master's maneuver on the next attack
  const [push, setPush] = useState(true); // the Push mastery: the hit pushes the creature 10 ft
  // a free extra attack: Cleave's second one, or the Light property's with the other Light weapon (Nick: part of the Attack action)
  // Horde Breaker's attack at a creature next to the first target, the 2014 Frenzy's bonus-action attack
  const [extra, setExtra] = useState<'' | 'cleave' | 'offhand' | 'horde' | 'frenzy' | 'crossbow' | `bonus:${string}`>('');
  const [onHit, setOnHit] = useState<string[]>([]); // what the next hit brings (Psionic Strike, Open Hand Technique ...)
  const [order, setOrder] = useState<'command' | 'forgo'>('command'); // a Beast Master's beast: how its strike is paid
  const [preyId, setPreyId] = useState(''); // 2024 Superior Hunter's Prey: the second creature ('' = none)
  const [reckless, setReckless] = useState(false); // Reckless Attack, with the turn's first attack
  const spells = useSpells(view.rulesetId, view.worldId);
  const catalog = useCatalog(view.rulesetId, view.worldId);
  const sheet = token?.characterId ? view.characters.find((c) => c.id === token.characterId) : undefined;
  const smiteSpells = useMemo(() => {
    if (!sheet || !spells || !catalog) return [];
    const castable = castableSpells(sheet, { ...catalog, spells });
    return spells
      .filter((s) => (castable ? castable.has(s.id) : sheet.spells?.includes(s.id)) && isSmiteSpell(s) && !smiteWaits(s))
      .sort((a, b) => a.level - b.level);
  }, [sheet, spells, catalog]);
  const [note, setNote] = useState('');
  const pending = useRef<number | null>(null); // id of the newest throw before ours: the result is the first one after it

  // the token's own attacks (a bestiary entry's, a character's weapons): the first one is chosen
  const options = useAttackOptions(view, session, token, allowed);
  useEffect(() => setAttackId(options[0]?.id ?? 'custom'), [options]);

  // the action bar asks for an attack: it is chosen, then thrown as if the button was pressed
  const wanted = useActionRequest('attack', token?.id);
  const [armed, setArmed] = useState<ActionRequest | null>(null);
  const runArmed = useRef<() => void>(() => {});
  useEffect(() => {
    if (!wanted) return;
    takeRequest(wanted.n);
    setAttackId(wanted.id);
    setArmed(wanted);
  }, [wanted?.n]); // eslint-disable-line react-hooks/exhaustive-deps -- once per request from the map
  useEffect(() => {
    if (!armed || attackId !== armed.id) return;
    const t = window.setTimeout(() => {
      setArmed(null);
      runArmed.current();
    }, 80);
    return () => window.clearTimeout(t);
  }, [armed, attackId]);

  const targets = view.battle.tokens.filter((t) => t.id !== token?.id);
  const target = targets.find((t) => t.id === targetId) ?? null;
  const feet = view.battle.feetPerHex ?? 5;
  /** Feet to a token; for an opportunity attack (the reaction box ticked) to the cell the mover left. */
  const feetTo = (tg: { id: string; q: number; r: number }): number => {
    const off = reaction ? token?.opportunity?.find((o) => o.id === tg.id) : undefined;
    return distance({ q: token!.q, r: token!.r }, off ? { q: off.q, r: off.r } : { q: tg.q, r: tg.r }) * feet;
  };
  const ft = token && target ? feetTo(target) : null;

  const opt: AttackOption | null = useMemo(() => {
    if (attackId !== 'custom') return options.find((o) => o.id === attackId) ?? null;
    const dmg = parseDamageExpr(custom.damage, custom.type);
    const bonus = Number(custom.bonus);
    if (!dmg || !Number.isFinite(bonus)) return null;
    return {
      id: 'custom',
      name: custom.name.trim() || 'Támadás',
      bonus: Math.round(bonus),
      damage: [dmg],
      reach: Math.max(5, Math.round(Number(custom.rangeFt) || 5)),
      range: null,
      source: 'custom',
    };
  }, [attackId, options, custom]);

  const hasFeature = (key: string) => !!token?.features?.some((f) => f.key === key);
  const sharp = hasFeature('sharpshooter') || hasFeature('sharpshooter-power');
  const superiority = token?.features?.find((f) => f.key === 'superiority');
  /** The -5 / +10 of Great Weapon Master (a heavy melee weapon) or Sharpshooter (a ranged weapon), 2014: may this attack take it? */
  const powerFits = (o: AttackOption, melee: boolean): boolean =>
    o.source === 'weapon' && (melee ? hasFeature('gwm-power') && !!o.heavy : hasFeature('sharpshooter-power') && !!o.rangedWeapon);
  // the same rules the server applies: reach or range, then advantage / disadvantage from the conditions
  const rulesOf = (o: AttackOption, tg: typeof target = target) => {
    if (!token || !tg) return null;
    const ftg = feetTo(tg);
    let melee = false;
    let far = false;
    let problem = '';
    if (o.reach !== null && ftg <= Math.max(o.reach, feet))
      melee = true; // at least the next hex
    else if (o.range && ftg <= o.range[1]) far = ftg > o.range[0] && !(o.source === 'weapon' && sharp);
    else problem = `Túl messze van (${ftg} láb, ${o.range ? `max ${o.range[1]}` : `hatótáv ${o.reach ?? 0}`} láb).`;
    const m = attackModifiers([...token.conditions, ...exhaustionStates(token.exhaustion)], tg.conditions, ftg <= feet ? Math.min(ftg, 5) : ftg, melee);
    const names = getRuleset(view.rulesetId).conditions;
    const nm = (id: string) => names.find((c) => c.id === id)?.name ?? (id === 'exhausted' ? 'Kimerültség' : id);
    const mode = combineMode({ ...m, dis: far ? [...m.dis, 'far'] : m.dis }, manual);
    return { melee, mode, problem, adv: m.adv.map(nm), dis: [...m.dis.map(nm), ...(far ? ['nagy távolság'] : [])], autoCrit: m.autoCrit };
  };
  const rules = opt ? rulesOf(opt) : null; // cheap: worked out on every render, so it never lags behind the map
  const viewRef = useRef(view);
  viewRef.current = view; // a sequence of attacks reads the table as it is NOW, not as it was when it started

  // the result comes back as the DM's notification entry of the throw: show it on the table
  useEffect(() => {
    if (pending.current === null) return;
    const mine = view.rolls.find((r) => r.id > pending.current! && r.purpose.startsWith('Támadás') && (isDm ? r.playerId === null : r.playerId === me));
    if (mine) {
      pending.current = null;
      showBubble(mine.purpose, mine.text, 9000);
    }
  }, [view.rolls, isDm, me]);

  // the target is one that left the reach (picked from the alert above the map): the attack is the reaction
  const offered = view.battle.combat.turnTokenId !== token?.id && !!token?.opportunity?.some((o) => o.id === targetId);
  useEffect(() => {
    if (offered) setReaction(true);
  }, [offered, token?.id, targetId]);

  if (!token || !allowed) return null;

  const stuck = !isDm ? token.conditions.find((c) => CANNOT_ACT.includes(c)) : undefined;
  const inCombat = view.battle.combat.active;
  const ownTurn = inCombat && view.battle.combat.turnTokenId === token.id;
  // a familiar in its master's turn: it may attack in place of one of the master's attacks (Pact of the Chain / the Legion; the server checks the pact)
  const summoner = inCombat && token.summon ? view.battle.tokens.find((t) => t.id === token.summon!.by && t.id === view.battle.combat.turnTokenId) : undefined;
  // a Beast Master's beast strikes when it is told to: for the bonus action, or in place of one of the ranger's attacks
  const isBeast = token.summon?.spell === 'Primal Companion';
  const ranger = isBeast ? summoner : undefined;
  const master = isBeast ? undefined : summoner;
  const forgoing = !!master && forgo;
  // out of turn an attack is a reaction (an opportunity attack): the player has to say so
  const asReaction = inCombat && !ownTurn && (reaction || forgoing);
  const fist = !!token.flurry && opt?.source === 'unarmed'; // a strike of the Flurry of Blows costs no action
  const turnKey = inCombat ? `${view.battle.combat.round}:${view.battle.combat.turnTokenId}` : null;
  const beastStrikes = ranger?.command?.turn === turnKey ? ranger.command.strikes : 0; // strikes still left of the last command
  // Cleave: after a hit with a Cleave weapon, its second attack at a creature next to the first (same turn)
  const cleaveOpen = !!token.cleave && token.cleave.turn === turnKey;
  // the Light property: after an Attack action with a Light weapon, the extra attack with the other one (once a turn)
  const lightOpen =
    !!opt?.light &&
    opt.source === 'weapon' &&
    (!inCombat || (ownTurn && token.lightOn?.turn === turnKey && token.lightOn.equipmentId !== opt.equipmentId && token.offhandOn !== turnKey));
  // Superior Hunter's Prey: the target is under the hero's Hunter's Mark; the mark's dice may hurt one more creature within 30 feet of it
  const preyOpen = hasFeature('superior-hunters-prey') && !!target && token.mark?.targetId === target.id && /hunter's mark/i.test(token.mark.spell);
  const feetHex = view.battle.feetPerHex ?? 5;
  const preyChoices = preyOpen
    ? view.battle.tokens.filter((t) => t.id !== target!.id && t.id !== token.id && !t.dead && distance(t, target!) * feetHex <= 30)
    : [];
  const hordeOpen = !!token.horde && token.horde.turn === turnKey && ownTurn && hasFeature('horde-breaker');
  const frenzyOpen = inCombat && ownTurn && hasFeature('frenzy-2014') && !!token.frenzy && !!token.raging && token.rageOn !== turnKey && !token.bonusUsed;
  // Crossbow Expert (2014): a bonus-action shot with a hand crossbow after the Attack action
  const crossbowOpen =
    inCombat &&
    ownTurn &&
    hasFeature('crossbow-expert-2014') &&
    opt?.source === 'weapon' &&
    opt.crossbow === 'hand' &&
    !!token.actionUsed &&
    token.attackedOn === turnKey &&
    !token.bonusUsed;
  // Reckless Attack: offered before the turn's first attack (once chosen it holds for the turn)
  const recklessOpen = hasFeature('reckless-attack') && !token.reckless && (!inCombat || (ownTurn && token.attackedOn !== turnKey));
  // a subclass's bonus attack (War Priest, War Magic ...) and what a hit may bring: the server says what is open now
  const bonusAttack = token.bonusAttacks?.find((x) => extra === `bonus:${x.key}`);
  const hitOptions = token.hitOptions ?? [];
  const hitGroups = [...new Set(hitOptions.map((o) => o.group ?? o.key))].map((g) => hitOptions.filter((o) => (o.group ?? o.key) === g));
  const brings = onHit.filter((k) => hitOptions.some((o) => o.key === k));
  /** One of a group (or none of it). */
  const bring = (group: typeof hitOptions, key: string) => setOnHit((now) => [...now.filter((k) => !group.some((o) => o.key === k)), ...(key ? [key] : [])]);
  const extraOn =
    !!bonusAttack ||
    (extra === 'cleave' && cleaveOpen) ||
    (extra === 'offhand' && lightOpen) ||
    (extra === 'horde' && hordeOpen) ||
    (extra === 'frenzy' && frenzyOpen) ||
    (extra === 'crossbow' && crossbowOpen);
  const spent = ownTurn && !token.attacksLeft && !fist && !!token.actionUsed && !extraOn && !opt?.bonusAction; // the butt end of a polearm is the bonus action
  const notYourTurn = !isDm && inCombat && !ownTurn && !reaction && !forgoing && !ranger;
  const block = notYourTurn
    ? 'Nem a te köröd (lehetőségi támadáshoz jelöld a reakciót).'
    : asReaction && token.reactionUsed
      ? 'A reakciót már elhasználtad.'
      : ranger && !reaction && !beastStrikes && order === 'command' && ranger.bonusUsed
        ? `${ranger.name} bónusz cselekvése már elfogyott.`
        : ranger && !reaction && !beastStrikes && order === 'forgo' && ranger.actionUsed && !ranger.attacksLeft
          ? `${ranger.name} akciója már elfogyott.`
          : forgoing && master!.actionUsed && !master!.attacksLeft
            ? `${master!.name} akciója már elfogyott.`
            : spent // the DM too, in the token's own turn (#36)
              ? 'Az akciót már elhasználtad (Multiattack: nincs több támadás).'
              : stuck
                ? `${token.name} most nem tud támadni.`
                : !target
                  ? 'Válassz célpontot.'
                  : !opt
                    ? 'Hiányos támadás (bónusz, sebzés).'
                    : rules?.problem || '';

  const sSpell = smiteSpells.find((x) => x.id === smiteSpell) ?? null;

  /**
   * One attack: the 3D dice, the message; resolves with the server's result (null: it refused or did not answer).
   * `goes`: whether the choices for the next hit, and the maneuver, still go with this one of the series.
   */
  const swing = async (
    listed: AttackOption,
    r: NonNullable<ReturnType<typeof rulesOf>>,
    tg: NonNullable<typeof target>,
    asReact: boolean,
    goes: Carried,
  ): Promise<ReturnType<typeof strikeResult> | null> => {
    // a bonus attack may have its own die (the second Psychic Blade: 1d4)
    const o = bonusAttack?.dice ? { ...listed, damage: listed.damage.map((p, i) => (i === 0 ? { ...p, dice: bonusAttack.dice! } : p)) } : listed;
    const needD20 = r.mode === 'normal' ? 1 : 2;
    const spec = [{ sides: 20, qty: needD20 }];
    for (const p of o.damage) {
      const d = p.dice ? parseDice(p.dice) : null;
      if (d) spec.push({ sides: d.sides, qty: d.count });
    }
    const { groups } = await throwDiceOnTable(spec);
    // hand each part its dice, in the order they were asked for
    const pool = new Map(groups.map((g) => [g.sides, [...g.values]]));
    const take = (sides: number, n: number) => (pool.get(sides) ?? []).splice(0, n);
    const d20 = take(20, needD20);
    const dmg = o.damage.map((p) => {
      const d = p.dice ? parseDice(p.dice) : null;
      return d ? take(d.sides, d.count) : [];
    });
    const before = viewRef.current.rolls.at(-1)?.id ?? 0;
    pending.current = before;
    send({
      type: 'attack',
      attackerId: token!.id,
      targetId: tg.id,
      ...(o.id === 'custom'
        ? { custom: { name: o.name, bonus: o.bonus, damage: custom.damage, type: custom.type, rangeFt: o.reach ?? 5 } }
        : { attackId: o.id }),
      ...(manual !== 'normal' ? { mode: manual } : {}),
      ...(asReact ? { reaction: true } : {}),
      ...(asReact && forgoing ? { forgo: true } : {}),
      ...(ranger && !asReact && !beastStrikes ? { [order]: true } : {}),
      ...(bonusAttack ? { bonusAttack: bonusAttack.key } : {}),
      ...(goes.hit && brings.length ? { onHit: brings } : {}),
      ...(goes.hit && smite && o.source === 'weapon' && r.melee ? { smite } : {}),
      ...(power && powerFits(o, r.melee) ? { power: true } : {}),
      ...(goes.maneuver && maneuver && (o.source === 'weapon' || o.source === 'unarmed') ? { maneuver } : {}),
      ...((o.mastery ?? '').toLowerCase() === 'push' && !push ? { noPush: true } : {}),
      ...(extra === 'cleave' && cleaveOpen ? { cleave: true } : {}),
      ...(extra === 'offhand' && lightOpen ? { offhand: true } : {}),
      ...(extra === 'horde' && hordeOpen ? { horde: true } : {}),
      ...(preyOpen && preyId && preyChoices.some((t) => t.id === preyId) ? { preyTarget: preyId } : {}),
      ...(extra === 'frenzy' && frenzyOpen ? { frenzy: true } : {}),
      ...(extra === 'crossbow' && crossbowOpen ? { crossbow: true } : {}),
      ...(reckless && recklessOpen ? { reckless: true } : {}),
      ...(goes.hit && sSpell && (o.source === 'weapon' || o.source === 'unarmed') && (r.melee || smiteAllowsRanged(sSpell))
        ? { smiteSpell: sSpell.id, smiteSlot: Math.max(sSpell.level, smiteSlot) }
        : {}),
      d20,
      dmg,
    });
    if (smite) setSmite(0); // it belongs to this one attack
    if (reckless) setReckless(false); // chosen once: the token keeps it for the turn
    if (extra) setExtra(''); // so does a Cleave or the extra attack
    if (brings.length) setOnHit([]); // and what the hit was to bring
    if (maneuver) setManeuver(''); // and a maneuver
    if (sSpell) setSmiteSpell(''); // so does a smite spell (spent on a hit; on a miss it may be chosen again)
    // wait for the result entry of the throw: none within a few seconds = the server refused it (its message shows as an error)
    for (let i = 0; i < 40; i++) {
      await new Promise((r2) => window.setTimeout(r2, 100));
      const result = strikeResult(viewRef.current.rolls, before, isDm ? null : me);
      if (result) return result;
    }
    if (pending.current !== null) {
      pending.current = null;
      foldTable();
    }
    return null;
  };

  const attack = async () => {
    if (!opt || !target || !rules || block || busy) return;
    setBusy(true);
    setNote('');
    try {
      // a whole action (Multiattack, Extra Attack): every attack of the plan in turn, against the same target
      const plan = (opt.steps ?? [opt.id]).map((id) => (id === opt.id ? opt : options.find((o) => o.id === id))).filter((o): o is AttackOption => !!o);
      // out of turn it is one attack, a reaction; in a started action only what is left of it
      const steps = asReaction || extraOn ? plan.slice(0, 1) : ownTurn && token.attacksLeft ? plan.slice(0, token.attacksLeft) : plan;
      const diceLeft = () => viewRef.current.battle.tokens.find((x) => x.id === token.id)?.features?.find((f) => f.key === 'superiority')?.left ?? 0;
      let goes: Carried = { hit: true, maneuver: true };
      for (let i = 0; i < steps.length; i++) {
        const tg = viewRef.current.battle.tokens.find((x) => x.id === target.id);
        if (!tg || tg.dead) {
          setNote('A célpont kiesett: a sorozat megáll.');
          break;
        }
        const r = rulesOf(steps[i], tg);
        if (!r || r.problem) {
          setNote(r?.problem ?? 'A sorozat megáll.');
          break;
        }
        if (steps.length > 1) setNote(`${i + 1}. támadás a(z) ${steps.length}-ból…`);
        const dice = diceLeft();
        const result = await swing(steps[i], r, tg, asReaction, goes);
        if (!result) {
          setNote('');
          break;
        }
        goes = choicesAfter(goes, result.text, diceLeft() < dice);
        if (i < steps.length - 1) await new Promise((r2) => window.setTimeout(r2, 1400)); // the table shows the result before the next throw
      }
      if (steps.length > 1) setNote((n) => (/megáll/.test(n) ? n : ''));
    } finally {
      setBusy(false);
    }
  };

  runArmed.current = () => {
    if (block) return refuse(`${opt?.name ?? 'Támadás'}: ${block}`);
    void attack();
  };

  // opportunity attacks on offer: somebody left this token's reach and its reaction is free
  const offers =
    inCombat && !token.reactionUsed
      ? (token.opportunity ?? [])
          .map((o) => ({ o, mover: view.battle.tokens.find((x) => x.id === o.id) }))
          .filter((x): x is { o: typeof x.o; mover: NonNullable<typeof x.mover> } => !!x.mover && !x.mover.dead)
      : [];
  const takeOffer = (moverId: string) => {
    setTargetId(moverId);
    setReaction(true);
    const melee = options.find((o) => o.reach !== null && !o.steps && o.id !== 'multi');
    setAttackId(melee ? melee.id : 'custom');
  };

  return (
    <section className="panel attack-panel">
      <h3>⚔ Támadás</h3>
      {offers.map(({ o, mover }) => (
        <div key={o.id} className="opportunity">
          <span>
            ⚠ <b>{o.riposte ? 'Riposte' : o.react ? 'Támadás reakcióval' : 'Lehetőségi támadás'}</b> {mover.name} ellen (reakció
            {o.riposte ? ', fölénykockával' : ''}).
          </span>
          <button className="primary" onClick={() => takeOffer(mover.id)} title="Beállítja a célpontot és a reakciót; a támadást ezután te indítod">
            ⚔ Támadok
          </button>
          <button onClick={() => send({ type: 'rule', action: 'passOpportunity', payload: { id: token.id, moverId: o.id } })}>Nem élek vele</button>
        </div>
      ))}
      <label>
        Mivel? <span className="muted small">({token.name})</span>
        <select value={attackId} onChange={(e) => setAttackId(e.target.value)}>
          {options.map((o) => {
            // with the buffs on the hits (Magic Weapon on this weapon, Divine Favor ...)
            const w = withRiders(o, token.riders);
            return (
              <option key={o.id} value={o.id}>
                {o.name} ({sign(w.bonus)}; {w.damage.map(partText).join(' + ')}
                {o.style ? `; ${o.style}` : ''}
                {o.untrained ? '; nem jártas' : ''}
                {w.spells.length ? `; ✨ ${w.spells.join(', ')}` : ''})
              </option>
            );
          })}
          <option value="custom">Egyedi támadás…</option>
        </select>
      </label>
      {attackId === 'custom' && (
        <div className="attack-custom">
          <input placeholder="Név" maxLength={ATTACK_LIMITS.name} value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
          <label>
            Találat
            <input
              type="number"
              min={-ATTACK_LIMITS.bonus}
              max={ATTACK_LIMITS.bonus}
              value={custom.bonus}
              onChange={(e) => setCustom({ ...custom, bonus: e.target.value })}
            />
          </label>
          <label>
            Sebzés
            <input placeholder="1d8+3" value={custom.damage} onChange={(e) => setCustom({ ...custom, damage: e.target.value })} />
          </label>
          <label>
            Típus
            <input placeholder="slashing" maxLength={20} value={custom.type} onChange={(e) => setCustom({ ...custom, type: e.target.value })} />
          </label>
          <label>
            Hatótáv (láb)
            <input type="number" min={5} max={600} step={5} value={custom.rangeFt} onChange={(e) => setCustom({ ...custom, rangeFt: e.target.value })} />
          </label>
        </div>
      )}
      <label>
        Célpont
        <span className="row">
          <select
            className="grow"
            value={targetId ?? ''}
            title="A térképen: jobb klikk a tokenre, vagy T, amíg fölötte az egér"
            onChange={(e) => setTargetId(e.target.value || null)}
          >
            <option value="">– válassz –</option>
            {targets.map((t) => {
              const d = distance({ q: token.q, r: token.r }, { q: t.q, r: t.r }) * feet;
              return (
                <option key={t.id} value={t.id}>
                  {t.name} · {d} láb{t.hp !== undefined ? ` · ${t.hp}/${t.maxHp} HP` : ''}
                  {t.ac !== undefined ? ` · AC ${acOf(t)}` : ''}
                </option>
              );
            })}
          </select>
          <button className={picking ? 'primary' : ''} title="Kattints a célpontra a térképen" onClick={() => setPicking(!picking)}>
            🎯
          </button>
        </span>
      </label>
      <div className="chips">
        {(['normal', 'adv', 'dis'] as const).map((m) => (
          <button key={m} className={`chip ${manual === m ? 'on' : ''}`} onClick={() => setManual(m)} title="Ezt az állapotok mellé kéred">
            {m === 'normal' ? 'Normál' : m === 'adv' ? 'Előny' : 'Hátrány'}
          </button>
        ))}
      </div>
      {token.features?.some((f) => f.key === 'divine-smite') && (
        <label
          className="inline small"
          title="Közelharci fegyveres találatnál a hely elhasználódik, és sugárzó extra sebzést kapsz (2d8, szintenként +1d8, legfeljebb 5d8)"
        >
          ✨ Isteni sújtás:{' '}
          <select value={smite} onChange={(e) => setSmite(Number(e.target.value))}>
            <option value={0}>nincs</option>
            {(token.slotsMax ?? []).flatMap((max, i) =>
              (token.slotsUsed?.[i] ?? 0) < max ? [<option key={i} value={i + 1}>{`${i + 1}. szintű hely (${Math.min(5, i + 2)}d8)`}</option>] : [],
            )}
          </select>
        </label>
      )}
      {(hasFeature('gwm-power') || hasFeature('sharpshooter-power')) && (
        <label
          className="inline small"
          title="Great Weapon Master (nehéz közelharci fegyver) / Sharpshooter (távolsági fegyver), 2014: −5 a találatra, +10 a sebzésre"
        >
          <input type="checkbox" checked={power} onChange={(e) => setPower(e.target.checked)} /> 💪 −5 / +10
          {power && opt && rules && !powerFits(opt, rules.melee) && <span className="muted"> (ennél a támadásnál nem jár)</span>}
        </label>
      )}
      {superiority && (
        <label className="inline small" title="Battle Master: egy fölénykocka erre a támadásra (a Precision csak mellé-dobásnál fogy, a többi találatnál)">
          ⚔ Manőver:{' '}
          <select value={maneuver} aria-label="Manőver" onChange={(e) => setManeuver(e.target.value)} disabled={!superiority.left}>
            <option value="">
              nincs ({superiority.left ?? 0} kocka, d{superiorityDie(sheet?.level ?? 1)})
            </option>
            {MANEUVERS.filter((m) => !m.reaction).map((m) => (
              <option key={m.key} value={m.key} title={m.summary}>
                {m.name} – {m.summary}
              </option>
            ))}
          </select>
        </label>
      )}
      {(opt?.mastery ?? '').toLowerCase() === 'push' && (
        <label className="inline small" title="Push: találatnál 10 lábbal egyenesen hátralöki a lényt (Nagy vagy kisebb)">
          <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} /> ⚒ ellöki (Push)
        </label>
      )}
      {cleaveOpen && (
        <label
          className="inline small"
          title="Cleave: egy második támadás ugyanazzal a fegyverrel egy lényre, amely az első célpont mellett áll; akció nélkül, a sebzéshez nem jár a képességmódosító"
        >
          <input
            type="checkbox"
            checked={extra === 'cleave'}
            onChange={(e) => {
              setExtra(e.target.checked ? 'cleave' : '');
              if (e.target.checked) setAttackId(token.cleave!.attackId);
            }}
          />{' '}
          ⚒ Cleave-támadás
        </label>
      )}
      {lightOpen && inCombat && (
        <label
          className="inline small"
          title="A könnyű fegyver plusz támadása a másik könnyű fegyverrel: bónusz cselekvés (Nick-kel az Attack akció része); a sebzéshez csak Two-Weapon Fightinggal jár a képességmódosító"
        >
          <input type="checkbox" checked={extra === 'offhand'} onChange={(e) => setExtra(e.target.checked ? 'offhand' : '')} /> 🗡 plusz támadás a másik könnyű
          fegyverrel{(opt?.mastery ?? '').toLowerCase() === 'nick' ? ' (Nick: nem bónusz cselekvés)' : ' (bónusz cselekvés)'}
        </label>
      )}
      {crossbowOpen && (
        <label className="inline small" title="Crossbow Expert: az Attack akció után bónusz cselekvésként lőhetsz a kézi számszeríjjal">
          <input type="checkbox" checked={extra === 'crossbow'} onChange={(e) => setExtra(e.target.checked ? 'crossbow' : '')} /> 🏹 bónusz lövés (Crossbow
          Expert)
        </label>
      )}
      {recklessOpen && (
        <label
          className="inline small"
          title="Reckless Attack: a kör első támadásától ebben a körben előnnyel támadsz Erővel (2014: közelharci fegyverrel), de a következő körödig ellened is előnnyel támadnak"
        >
          <input type="checkbox" checked={reckless} onChange={(e) => setReckless(e.target.checked)} /> 😤 vakmerő támadás
        </label>
      )}
      {token.reckless && <p className="muted small">😤 Vakmerő: ebben a körben előnnyel támadsz Erővel; ellened is előnnyel támadnak.</p>}
      {hordeOpen && (
        <label
          className="inline small"
          title="Horde Breaker: körönként egyszer még egy támadás ugyanazzal a fegyverrel egy másik lényre, amely az első célpont mellett áll"
        >
          <input
            type="checkbox"
            checked={extra === 'horde'}
            onChange={(e) => {
              setExtra(e.target.checked ? 'horde' : '');
              if (e.target.checked) setAttackId(token.horde!.attackId);
            }}
          />{' '}
          🏹 Horde Breaker-támadás
        </label>
      )}
      {preyOpen && preyChoices.length > 0 && (
        <label
          className="small"
          title="Superior Hunter's Prey: körönként egyszer a Hunter's Mark többletsebzése egy második lényt is ér, a megjelölt 30 lábos körzetében"
        >
          🏹 A jel sebzése még őt is éri:{' '}
          <select value={preyId} aria-label="Superior Hunter's Prey célpont" onChange={(e) => setPreyId(e.target.value)}>
            <option value="">– senkit –</option>
            {preyChoices.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {frenzyOpen && (
        <label className="inline small" title="Frenzy (2014): dühöngés közben egy közelharci fegyveres támadás bónusz cselekvésként">
          <input type="checkbox" checked={extra === 'frenzy'} onChange={(e) => setExtra(e.target.checked ? 'frenzy' : '')} /> 😡 Frenzy-támadás (bónusz
          cselekvés)
        </label>
      )}
      {(token.bonusAttacks ?? []).map((x) => (
        <label key={x.key} className="inline small" title={`${x.name}: ez a támadás bónusz cselekvés`}>
          <input type="checkbox" checked={extra === `bonus:${x.key}`} onChange={(e) => setExtra(e.target.checked ? `bonus:${x.key}` : '')} /> ➕ {x.name}{' '}
          (bónusz cselekvés)
        </label>
      ))}
      {hitGroups.map((group) =>
        group.length === 1 ? (
          <label key={group[0].key} className="inline small" title="A következő találat ezt is hozza (csak találatnál fogy)">
            <input type="checkbox" checked={onHit.includes(group[0].key)} onChange={(e) => bring(group, e.target.checked ? group[0].key : '')} /> 💥{' '}
            {group[0].name}
          </label>
        ) : (
          <label key={group[0].group} className="inline small" title="A következő találat ezt is hozza (csak találatnál fogy); egyszerre az egyik">
            💥 Találatkor:{' '}
            <select
              value={group.find((o) => onHit.includes(o.key))?.key ?? ''}
              aria-label={`Találatkor: ${group[0].name}`}
              onChange={(e) => bring(group, e.target.value)}
            >
              <option value="">–</option>
              {group.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        ),
      )}
      {token.smiteReady && (
        <p className="muted small" title="Az előre elmondott (2014-es) sújtás: a következő fegyveres találatod viszi">
          ✨ {token.smiteReady.spell} vár a következő találatra ({token.smiteReady.slot}. szintű hely).
        </p>
      )}
      {smiteSpells.length > 0 && (
        <label
          className="inline small"
          title="Találatkor a hely és a bónusz cselekvés elhasználódik, és a varázslat extra sebzése a találathoz adódik; mellé nem költ semmit"
        >
          ✨ Sújtás:{' '}
          <select
            value={smiteSpell}
            aria-label="Sújtó varázslat"
            onChange={(e) => {
              setSmiteSpell(e.target.value);
              setSmiteSlot(spells?.find((s) => s.id === e.target.value)?.level ?? 0);
            }}
          >
            <option value="">nincs</option>
            {smiteSpells.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({spellDamage(s, s.level, sheet?.level ?? 1)[0]?.dice})
              </option>
            ))}
          </select>
          {sSpell && (
            <select value={Math.max(sSpell.level, smiteSlot)} aria-label="A sújtás helye" onChange={(e) => setSmiteSlot(Number(e.target.value))}>
              {(token.slotsMax ?? []).flatMap((max, i) =>
                i + 1 >= sSpell.level && (token.slotsUsed?.[i] ?? 0) < max
                  ? [<option key={i} value={i + 1}>{`${i + 1}. szintű hely (${spellDamage(sSpell, i + 1, sheet?.level ?? 1)[0]?.dice})`}</option>]
                  : [],
              )}
            </select>
          )}
        </label>
      )}
      {rules && !rules.problem && (
        <p className="muted small">
          {ft} láb · {rules.melee ? 'közelharc' : 'távolsági'} · <b>{rules.mode === 'adv' ? 'ELŐNY' : rules.mode === 'dis' ? 'HÁTRÁNY' : 'normál dobás'}</b>
          {rules.adv.length > 0 && ` (előny: ${rules.adv.join(', ')})`}
          {rules.dis.length > 0 && ` (hátrány: ${rules.dis.join(', ')})`}
          {rules.autoCrit && ' · a találat kritikus lesz'}
        </p>
      )}
      <div className="btn-row">
        <button className="primary" disabled={!!block || busy} title={block || 'A kockák az asztalra gurulnak'} onClick={() => void attack()}>
          {busy
            ? 'Gurul…'
            : `${opt?.steps && !extraOn ? `⚔ Támadássor (${opt.steps.length})` : '⚔ Támadás'}!${inCombat ? (asReaction ? ' (reakció)' : extraOn ? (extra === 'cleave' ? ' (Cleave)' : extra === 'horde' ? ' (Horde Breaker)' : extra === 'frenzy' ? ' (Frenzy)' : bonusAttack ? ' (bónusz)' : ' (plusz támadás)') : token.attacksLeft ? ` (még ${token.attacksLeft})` : fist ? ` (ütéssorozat, még ${token.flurry})` : ownTurn ? ' (akció)' : '') : ''}`}
        </button>
        {ranger && !reaction && (
          <label className="inline small" title="A bestia parancsra támad: bónusz cselekvésért, vagy a gazdája Attack akciójának egy támadása helyett">
            🐾 Parancs:{' '}
            {beastStrikes ? (
              `kiadva, még ${beastStrikes} ütés`
            ) : (
              <select value={order} aria-label="A bestia parancsa" onChange={(e) => setOrder(e.target.value as 'command' | 'forgo')}>
                <option value="command">{ranger.name} bónusz cselekvésért</option>
                <option value="forgo">{ranger.name} egy támadása helyett</option>
              </select>
            )}
          </label>
        )}
        {master && (
          <label
            className="inline small"
            title={`Pact of the Chain / the Legion: ${master.name} Attack akciójából egy támadás helyett ez a lény támad, a reakciójával`}
          >
            <input type="checkbox" checked={forgo} onChange={(e) => setForgo(e.target.checked)} /> {master.name} támadása helyett
          </label>
        )}
        {inCombat && !ownTurn && !forgoing && (
          <label className="inline small" title="Lehetőségi támadás vagy más körön kívüli támadás: a reakciódat használja">
            <input type="checkbox" checked={reaction} onChange={(e) => setReaction(e.target.checked)} /> reakció
          </label>
        )}
        {block && <span className="muted small">{block}</span>}
      </div>
      {note && <p className="error small">{note}</p>}
    </section>
  );
}
