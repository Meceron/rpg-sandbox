import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ATTACK_LIMITS,
  attackModifiers,
  combineMode,
  distance,
  getRuleset,
  parseDamageExpr,
  parseDice,
  type AttackOption,
  type ClientMsg,
  type DamagePart,
  type RollMode,
  type RoomView,
  type TokenView,
} from '@rpg/shared';
import type { Session } from '../../api';
import { closeTable, showBubble, throwDiceOnTable } from '../../diceTable';

type Send = (m: ClientMsg) => void;

const CANNOT_ACT = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];
const sign = (n: number) => (n < 0 ? `${n}` : `+${n}`);
const partText = (p: DamagePart) => `${p.dice}${p.flat ? (p.dice ? sign(p.flat) : `${p.flat}`) : ''}${p.type ? ` ${p.type}` : ''}`.trim();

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
  const [options, setOptions] = useState<AttackOption[]>([]);
  const [attackId, setAttackId] = useState('custom');
  const [custom, setCustom] = useState({ name: 'Támadás', bonus: '5', damage: '1d8+3', type: '', rangeFt: '5' });
  const [manual, setManual] = useState<RollMode>('normal');
  const [busy, setBusy] = useState(false);
  const [reaction, setReaction] = useState(false); // an attack out of turn: a reaction
  const [note, setNote] = useState('');
  const pending = useRef<number | null>(null); // id of the newest throw before ours: the result is the first one after it

  // the token's own attacks (a bestiary entry's, a character's weapons)
  useEffect(() => {
    setOptions([]);
    setAttackId('custom');
    if (!token || !allowed) return;
    let live = true;
    fetch(`/api/rooms/${encodeURIComponent(session.code)}/tokens/${encodeURIComponent(token.id)}/attacks`, { headers: { Authorization: `Bearer ${session.token}` } })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: AttackOption[]) => {
        if (!live) return;
        setOptions(list);
        if (list.length) setAttackId(list[0].id);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [token?.id, token?.name, allowed, session.code, session.token]); // eslint-disable-line react-hooks/exhaustive-deps

  const targets = view.battle.tokens.filter((t) => t.id !== token?.id);
  const target = targets.find((t) => t.id === targetId) ?? null;
  const feet = view.battle.feetPerHex ?? 5;
  const ft = token && target ? distance({ q: token.q, r: token.r }, { q: target.q, r: target.r }) * feet : null;

  const opt: AttackOption | null = useMemo(() => {
    if (attackId !== 'custom') return options.find((o) => o.id === attackId) ?? null;
    const dmg = parseDamageExpr(custom.damage, custom.type);
    const bonus = Number(custom.bonus);
    if (!dmg || !Number.isFinite(bonus)) return null;
    return { id: 'custom', name: custom.name.trim() || 'Támadás', bonus: Math.round(bonus), damage: [dmg], reach: Math.max(5, Math.round(Number(custom.rangeFt) || 5)), range: null, source: 'custom' };
  }, [attackId, options, custom]);

  // the same rules the server applies: reach or range, then advantage / disadvantage from the conditions
  const rules = useMemo(() => {
    if (!token || !target || !opt || ft === null) return null;
    let melee = false;
    let far = false;
    let problem = '';
    if (opt.reach !== null && ft <= opt.reach) melee = true;
    else if (opt.range && ft <= opt.range[1]) far = ft > opt.range[0];
    else problem = `Túl messze van (${ft} láb, ${opt.range ? `max ${opt.range[1]}` : `hatótáv ${opt.reach ?? 0}`} láb).`;
    const m = attackModifiers(token.conditions, target.conditions, ft, melee);
    const names = getRuleset(view.rulesetId).conditions;
    const nm = (id: string) => names.find((c) => c.id === id)?.name ?? id;
    const mode = combineMode({ ...m, dis: far ? [...m.dis, 'far'] : m.dis }, manual);
    return { melee, mode, problem, adv: m.adv.map(nm), dis: [...m.dis.map(nm), ...(far ? ['nagy távolság'] : [])], autoCrit: m.autoCrit };
  }, [token, target, opt, ft, manual, view.rulesetId]);

  // the result comes back as the DM's notification entry of the throw: show it on the table
  useEffect(() => {
    if (pending.current === null) return;
    const mine = view.rolls.find((r) => r.id > pending.current! && r.purpose.startsWith('Támadás') && (isDm ? r.playerId === null : r.playerId === me));
    if (mine) {
      pending.current = null;
      showBubble(mine.purpose, mine.text, 9000);
    }
  }, [view.rolls, isDm, me]);

  if (!token || !allowed) return null;

  const stuck = !isDm ? token.conditions.find((c) => CANNOT_ACT.includes(c)) : undefined;
  const inCombat = view.battle.combat.active;
  const ownTurn = inCombat && view.battle.combat.turnTokenId === token.id;
  // out of turn an attack is a reaction (an opportunity attack): the player has to say so
  const asReaction = inCombat && !ownTurn && reaction;
  const spent = ownTurn && !token.attacksLeft && !!token.actionUsed;
  const notYourTurn = !isDm && inCombat && !ownTurn && !reaction;
  const block = notYourTurn ? 'Nem a te köröd (lehetőségi támadáshoz jelöld a reakciót).' : !isDm && asReaction && token.reactionUsed ? 'A reakciót már elhasználtad.' : !isDm && spent ? 'Az akciót már elhasználtad (Multiattack: nincs több támadás).' : stuck ? `${token.name} most nem tud támadni.` : !target ? 'Válassz célpontot.' : !opt ? 'Hiányos támadás (bónusz, sebzés).' : rules?.problem || '';

  const attack = async () => {
    if (!opt || !target || !rules || block || busy) return;
    setBusy(true);
    setNote('');
    try {
      const needD20 = rules.mode === 'normal' ? 1 : 2;
      const spec = [{ sides: 20, qty: needD20 }];
      for (const p of opt.damage) {
        const d = p.dice ? parseDice(p.dice) : null;
        if (d) spec.push({ sides: d.sides, qty: d.count });
      }
      const { groups } = await throwDiceOnTable(spec);
      // hand each part its dice, in the order they were asked for
      const pool = new Map(groups.map((g) => [g.sides, [...g.values]]));
      const take = (sides: number, n: number) => (pool.get(sides) ?? []).splice(0, n);
      const d20 = take(20, needD20);
      const dmg = opt.damage.map((p) => {
        const d = p.dice ? parseDice(p.dice) : null;
        return d ? take(d.sides, d.count) : [];
      });
      pending.current = view.rolls.at(-1)?.id ?? 0;
      send({
        type: 'attack',
        attackerId: token.id,
        targetId: target.id,
        ...(attackId === 'custom' ? { custom: { name: opt.name, bonus: opt.bonus, damage: custom.damage, type: custom.type, rangeFt: opt.reach ?? 5 } } : { attackId }),
        ...(manual !== 'normal' ? { mode: manual } : {}),
        ...(asReaction ? { reaction: true } : {}),
        d20,
        dmg,
      });
      // no answer = the server refused it (its message shows as an error): do not leave the table open
      window.setTimeout(() => {
        if (pending.current !== null) {
          pending.current = null;
          closeTable();
        }
      }, 4000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel attack-panel">
      <h3>⚔ Támadás</h3>
      <label>
        Mivel? <span className="muted small">({token.name})</span>
        <select value={attackId} onChange={(e) => setAttackId(e.target.value)}>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} ({sign(o.bonus)}; {o.damage.map(partText).join(' + ')})
            </option>
          ))}
          <option value="custom">Egyedi támadás…</option>
        </select>
      </label>
      {attackId === 'custom' && (
        <div className="attack-custom">
          <input placeholder="Név" maxLength={ATTACK_LIMITS.name} value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
          <label>
            Találat
            <input type="number" min={-ATTACK_LIMITS.bonus} max={ATTACK_LIMITS.bonus} value={custom.bonus} onChange={(e) => setCustom({ ...custom, bonus: e.target.value })} />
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
          <select className="grow" value={targetId ?? ''} onChange={(e) => setTargetId(e.target.value || null)}>
            <option value="">– válassz –</option>
            {targets.map((t) => {
              const d = distance({ q: token.q, r: token.r }, { q: t.q, r: t.r }) * feet;
              return (
                <option key={t.id} value={t.id}>
                  {t.name} · {d} láb{t.hp !== undefined ? ` · ${t.hp}/${t.maxHp} HP` : ''}
                  {t.ac !== undefined ? ` · AC ${t.ac}` : ''}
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
      {rules && !rules.problem && (
        <p className="muted small">
          {ft} láb · {rules.melee ? 'közelharc' : 'távolsági'} ·{' '}
          <b>{rules.mode === 'adv' ? 'ELŐNY' : rules.mode === 'dis' ? 'HÁTRÁNY' : 'normál dobás'}</b>
          {rules.adv.length > 0 && ` (előny: ${rules.adv.join(', ')})`}
          {rules.dis.length > 0 && ` (hátrány: ${rules.dis.join(', ')})`}
          {rules.autoCrit && ' · a találat kritikus lesz'}
        </p>
      )}
      <div className="btn-row">
        <button className="primary" disabled={!!block || busy} title={block || 'A kockák az asztalra gurulnak'} onClick={() => void attack()}>
          {busy ? 'Gurul…' : `⚔ Támadás!${inCombat ? (asReaction ? ' (reakció)' : token.attacksLeft ? ` (még ${token.attacksLeft})` : ownTurn ? ' (akció)' : '') : ''}`}
        </button>
        {inCombat && !ownTurn && (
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
