import { useState } from 'react';
import { distance, slotPointCost, type ClientMsg, type FeatureView, type RoomView, type TokenView } from '@rpg/shared';

import { requestAction } from './actionRequest';
import { featureBlock, type FeatureState } from './featureBlock';
import { WildShapeControls } from './WildShape';

type Send = (m: ClientMsg) => void;

const CANNOT_ACT = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];
const COST = { action: 'akció', bonus: 'bónusz', free: 'szabad', none: '' } as const;

/** The class features of the selected hero that do something (Second Wind, Rage, Lay on Hands ...). The rests are in RestPanel. */
export function FeaturePanel({ view, send, token }: { view: RoomView; send: Send; token: TokenView | null }) {
  const [target, setTarget] = useState(''); // the ally of a Bardic Inspiration
  const [touchId, setTouchId] = useState(''); // the one Lay on Hands touches ('' = the hero itself)
  const [amount, setAmount] = useState('');
  const [spark, setSpark] = useState('heal'); // Divine Spark: heal, or radiant / necrotic damage
  const [modes, setModes] = useState<Record<string, string>>({}); // the choice made for a feature that has some (which beast, how many dice ...)
  const [fontMode, setFontMode] = useState<'toPoints' | 'toSlot'>('toPoints'); // Font of Magic: a slot into points, or points into a slot
  const [fontSlot, setFontSlot] = useState(0);
  const combat = view.battle.combat;
  const isDm = view.you.role === 'dm';
  if (!token || token.kind !== 'pc' || token.dead || !(isDm || token.ownerId === view.you.playerId)) return null;
  const features = token.features ?? [];
  const hitDice = token.hitDice;
  if (!features.length && !hitDice) return null;

  const ownTurn = combat.active && combat.turnTokenId === token.id;
  const stuck = !isDm && token.conditions.some((c) => CANNOT_ACT.includes(c));
  const feet = view.battle.feetPerHex ?? 5;
  const others = view.battle.tokens.filter((t) => t.id !== token.id && t.kind === 'pc' && !t.dead);
  // the creatures this hero summoned (Health Funnel feeds them)
  const mine = view.battle.tokens.filter((t) => t.summon?.by === token.id && !t.dead);
  // any creature within the feature's range (Divine Spark: 30 feet), the hero included
  const near = (range: number) => view.battle.tokens.filter((t) => !t.dead && distance({ q: t.q, r: t.r }, { q: token.q, r: token.r }) * feet <= range);
  const touch = view.battle.tokens.filter((t) => t.kind === 'pc' && !t.dead && distance({ q: t.q, r: t.r }, { q: token.q, r: token.r }) <= 1);

  const state: FeatureState = { isDm, stuck, combatActive: combat.active, ownTurn, bonusUsed: !!token.bonusUsed, actionUsed: !!token.actionUsed };
  const block = (f: FeatureView): string => featureBlock(f, state);
  const run = (key: string, extra: Record<string, unknown> = {}) => send({ type: 'rule', action: 'feature', payload: { id: token.id, key, ...extra } });
  const heroic = (kind: 'heroic' | 'resourceful', op: 'use' | 'give' | 'grant', targetId?: string) =>
    send({ type: 'rule', action: 'heroic', payload: { id: token.id, kind, op, ...(targetId ? { targetId } : {}) } });
  /** A point of inspiration: the DM's Heroic Inspiration, or a 2024 Human's Resourceful point (one of each at most). */
  const inspirationRow = (kind: 'heroic' | 'resourceful') => {
    const has = kind === 'heroic' ? !!token.heroicInspiration : !!token.resourceful;
    // who could take it: another living hero without one of this kind (a summon is no hero)
    const takers = others.filter((t) => !t.summon && !(kind === 'heroic' ? t.heroicInspiration : t.resourceful));
    const name = kind === 'heroic' ? 'Hősi ihlet' : 'Resourceful-pont';
    return (
      <div key={kind} className="feature-row heroic-row">
        <span
          className="grow small"
          title={
            kind === 'heroic'
              ? 'Hősi ihlet: egy kockát újradobhatsz. A DM adja, és átadható egy társadnak.'
              : 'Resourceful (2024-es ember): minden hosszú pihenővel egy hősi ihlet-pont, a DM-étől külön; ugyanúgy újradobásra, átadható.'
          }
        >
          {kind === 'heroic' ? '✨' : '🌟'} {name}: <b>{has ? 'van' : 'nincs'}</b>
        </span>
        {has && <button onClick={() => heroic(kind, 'use')}>Felhasználás</button>}
        {has && takers.length > 0 && (
          <select value="" aria-label={`${name} átadása`} onChange={(e) => e.target.value && heroic(kind, 'give', e.target.value)}>
            <option value="">Átadás…</option>
            {takers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
        {has && !takers.length && (
          <span className="muted small" title="Átadni egy másik hősnek lehet, akinél még nincs ilyen pont">
            Átadás: nincs kinek (nincs a pályán társ, akinél még nincs)
          </span>
        )}
        {isDm && <button onClick={() => heroic(kind, 'grant')}>{has ? 'Elvétel' : 'Adás'}</button>}
      </div>
    );
  };
  const cunning = (kind: 'dash' | 'disengage' | 'hide') => send({ type: 'turnAction', id: token.id, kind, bonus: true });

  const cost = (f: FeatureView) => (f.cost === 'none' ? '' : ` · ${COST[f.cost]}`);
  const uses = (f: FeatureView) =>
    f.max === null ? '' : ` · ${f.left}/${f.max}${f.key === 'lay-on-hands' ? ' pont' : ''} ${f.recharge === 'short' ? '☕' : '🛏'}`;

  const layTarget = touch.find((t) => t.id === (touchId || token.id)) ?? token;
  const missing = Math.max(0, (layTarget.maxHp ?? 0) - (layTarget.hp ?? 0));

  // Font of Magic: the slot levels it can work on now (a free slot to turn into points; a spent one of 1st-5th level to fill)
  const slotsMax = token.slotsMax ?? [];
  const slotsUsed = token.slotsUsed ?? [];
  const fontLevels = slotsMax
    .map((n, i) => i + 1)
    .filter((lv) => (fontMode === 'toPoints' ? (slotsMax[lv - 1] ?? 0) - (slotsUsed[lv - 1] ?? 0) > 0 : slotPointCost(lv) > 0 && (slotsUsed[lv - 1] ?? 0) > 0));
  const fontLevel = fontLevels.includes(fontSlot) ? fontSlot : (fontLevels[0] ?? 0);

  const autos = features.filter((f) => f.auto && f.key !== 'cunning-action');
  return (
    <section className="panel feature-panel">
      <h3>⚔ Képességek</h3>
      {(token.raging || token.inspiration || token.flurry) && (
        <p className="small">
          {token.raging ? '😡 Dühöng  ' : ''}
          {token.inspiration ? `🎶 Inspirációs kocka: d${token.inspiration}  ` : ''}
          {token.flurry ? `👊 Ütéssorozat: még ${token.flurry} ütés` : ''}
        </p>
      )}
      {inspirationRow('heroic')}
      {(token.resourceful || isDm) && inspirationRow('resourceful')}
      {features
        .filter((f) => !f.auto)
        .map((f) => {
          const wild = f.key.startsWith('wild-shape');
          const why = wild ? '' : block(f);
          const picks =
            f.target === 'ally' ? others : f.target === 'touch' ? touch : f.target === 'summon' ? mine : f.target === 'creature' ? near(f.range ?? 30) : [];
          const chosen = f.choices?.some((c) => c.value === modes[f.key]) ? modes[f.key] : (f.choices?.[0]?.value ?? '');
          // aimed on the map: its abilities are among the spells
          const aimed = f.aimed ? (token.abilities ?? []).filter((a) => a.feature === f.key) : [];
          const summonId = f.target === 'summon' ? (picks.some((t) => t.id === target) ? target : (picks[0]?.id ?? '')) : '';
          const diceLeft = hitDice?.left ?? 0;
          return (
            // one feature at a time opens (Robi: the list gets long); an active one (a rage) stays open
            <details key={f.key} className="feature-row" open={f.active || undefined}>
              <summary className="feature-head">
                <b>{f.name}</b>
                <span className="muted small">
                  {cost(f)}
                  {uses(f)}
                  {f.active ? ' · aktív' : ''}
                </span>
              </summary>
              <p className="muted small">{f.summary}</p>
              {wild && <WildShapeControls view={view} send={send} token={token} feature={f} state={state} />}
              {f.aimed && (
                <div className="btn-row">
                  {aimed.map((a) => (
                    <button
                      key={a.id}
                      disabled={!!why && !a.noCost && !a.asAttack}
                      title={why || 'A Varázslatok panelen, a térképre kattintva célzod meg'}
                      onClick={() => requestAction({ tokenId: token.id, kind: 'spell', id: a.id })}
                    >
                      🎯 {a.name}
                    </button>
                  ))}
                  {!aimed.length && <span className="muted small">Most nem használható.</span>}
                </div>
              )}
              {!wild && !f.aimed && (
                <div className="btn-row">
                  {f.target === 'ally' && (
                    <select value={target} onChange={(e) => setTarget(e.target.value)}>
                      <option value="">Kit?</option>
                      {picks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} · {distance({ q: t.q, r: t.r }, { q: token.q, r: token.r }) * feet} láb
                        </option>
                      ))}
                    </select>
                  )}
                  {f.target === 'creature' && (
                    <>
                      <select value={target} aria-label="Kire?" onChange={(e) => setTarget(e.target.value)}>
                        <option value="">Kire?</option>
                        {picks.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} · {distance({ q: t.q, r: t.r }, { q: token.q, r: token.r }) * feet} láb
                          </option>
                        ))}
                      </select>
                      {f.key === 'divine-spark' && (
                        <select value={spark} aria-label="Gyógyít vagy sebez?" onChange={(e) => setSpark(e.target.value)}>
                          <option value="heal">gyógyít</option>
                          <option value="radiant">radiant sebzés</option>
                          <option value="necrotic">necrotic sebzés</option>
                        </select>
                      )}
                    </>
                  )}
                  {f.choices && (
                    <select value={chosen} aria-label={`${f.name}: melyik?`} onChange={(e) => setModes((m) => ({ ...m, [f.key]: e.target.value }))}>
                      {!f.choices.length && <option value="">Nincs miből választani</option>}
                      {f.choices.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  )}
                  {f.key === 'font-of-magic' && (
                    <>
                      <select value={fontMode} aria-label="Merre alakítasz?" onChange={(e) => setFontMode(e.target.value as 'toPoints' | 'toSlot')}>
                        <option value="toPoints">varázshely → pontok</option>
                        <option value="toSlot">pontok → varázshely</option>
                      </select>
                      <select value={fontLevel} aria-label="A hely szintje" onChange={(e) => setFontSlot(Number(e.target.value))}>
                        {!fontLevels.length && <option value={0}>{fontMode === 'toPoints' ? 'Nincs szabad helyed' : 'Nincs elhasznált helyed'}</option>}
                        {fontLevels.map((lv) => (
                          <option key={lv} value={lv}>
                            {lv}. szint{fontMode === 'toSlot' ? ` (${slotPointCost(lv)} pont)` : ` (+${lv} pont)`}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                  {f.target === 'summon' && (
                    <>
                      <select value={summonId} aria-label="Melyik idézett lény?" onChange={(e) => setTarget(e.target.value)}>
                        {!picks.length && <option value="">Nincs idézett lényed</option>}
                        {picks.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                            {t.tempHp ? ` (+${t.tempHp} ideiglenes)` : ''}
                          </option>
                        ))}
                      </select>
                      <input
                        className="feature-amount"
                        type="number"
                        min={1}
                        max={diceLeft}
                        aria-label="Életerő-kockák"
                        placeholder={`kocka (${diceLeft})`}
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    </>
                  )}
                  {f.target === 'touch' && (
                    <>
                      <select value={touchId} onChange={(e) => setTouchId(e.target.value)}>
                        <option value="">Magamat</option>
                        {picks
                          .filter((t) => t.id !== token.id)
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                              {t.maxHp ? ` (${t.hp}/${t.maxHp})` : ''}
                            </option>
                          ))}
                      </select>
                      <input
                        className="feature-amount"
                        type="number"
                        min={1}
                        placeholder={`pont (${Math.min(f.left ?? 0, missing)})`}
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    </>
                  )}
                  <button
                    disabled={
                      !!why ||
                      (f.key === 'font-of-magic' && (!fontLevel || (fontMode === 'toSlot' && (f.left ?? 0) < slotPointCost(fontLevel)))) ||
                      ((f.target === 'ally' || f.target === 'creature') && !picks.some((t) => t.id === target)) ||
                      (!!f.choices && !chosen) ||
                      (f.target === 'summon' && (!summonId || diceLeft <= 0))
                    }
                    title={why || f.summary}
                    onClick={() =>
                      run(
                        f.key,
                        f.key === 'font-of-magic'
                          ? { mode: fontMode, slot: fontLevel }
                          : f.target === 'ally'
                            ? { targetId: target }
                            : f.target === 'creature'
                              ? { targetId: target, ...(f.key === 'divine-spark' ? { mode: spark } : chosen ? { mode: chosen } : {}) }
                              : f.target === 'summon'
                                ? { targetId: summonId, amount: Math.max(1, Math.min(diceLeft, Number(amount) || 1)) }
                                : f.target === 'touch'
                                  ? { ...(touchId ? { targetId: touchId } : {}), amount: Number(amount) || Math.min(f.left ?? 1, missing) }
                                  : chosen
                                    ? { mode: chosen }
                                    : {},
                      )
                    }
                  >
                    {f.key.startsWith('indomitable') || f.key === 'destructive-wrath'
                      ? f.active
                        ? 'Leveszem'
                        : '🛡 Élesítem'
                      : f.active
                        ? '😮‍💨 Vége'
                        : 'Használom'}
                  </button>
                </div>
              )}
              {!why && f.revive && <p className="muted small">Elfogyott: most {f.revive} az ára.</p>}
              {why && <p className="muted small">{why}</p>}
            </details>
          );
        })}
      {features.some((f) => f.key === 'cunning-action') && combat.active && (
        <div className="feature-row">
          <div className="feature-head">
            <b>Ravasz akció</b>
            <span className="muted small"> · bónusz</span>
          </div>
          <div className="btn-row">
            {(
              [
                ['dash', '🏃 Rohanás'],
                ['disengage', '🛡 Kitérés'],
                ['hide', '🫥 Elbújás'],
              ] as const
            ).map(([kind, label]) => (
              <button key={kind} disabled={isDm ? ownTurn && !!token.bonusUsed : !ownTurn || !!token.bonusUsed || stuck} onClick={() => cunning(kind)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {autos.length > 0 && (
        <details className="feature-row">
          <summary className="feature-head">
            <b>Automatikus képességek</b>
            <span className="muted small"> ({autos.length})</span>
          </summary>
          {autos.map((f) => (
            <p key={f.key} className="muted small">
              <b>{f.name}:</b> {f.summary}
            </p>
          ))}
        </details>
      )}
    </section>
  );
}
