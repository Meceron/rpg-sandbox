import {
  ABILITY_SECTIONS,
  abilityBaseName,
  abilityKey,
  abilityLimit,
  abilityLimitLabel as limitLabel,
  abilitySpent,
  legendaryOf,
  legendaryWindow,
  legendaryResistanceOf,
  lairActionsOf,
  lairWindow,
  monsterAbilitySpell,
  monsterAuras,
  monsterSpellcasting,
  monsterAllyAuras,
  monsterShapes,
  monsterSwallow,
  monsterSpellKey,
  monsterSpellUseLabel,
  monsterTouchAuras,
  parseMonsterAttack,
  resistancePerDay,
  type ClientMsg,
  type RoomView,
  type TokenView,
} from '@rpg/shared';
import { useMonster } from '../../monsterStore';

type Send = (m: ClientMsg) => void;

/**
 * The DM's view of a monster's limited abilities (Recharge 5–6, X/Day, after a rest: ready or spent, set by hand too) and of its legendary
 * actions (the pool of the round; an attack option is made here against the chosen target, a saving-throw one is aimed in the spell panel).
 */
export function MonsterPanel({ view, send, token, targetId }: { view: RoomView; send: Send; token: TokenView | null; targetId: string | null }) {
  const isDm = view.you.role === 'dm';
  const monster = useMonster(view.code, token?.monsterId, isDm);
  if (!isDm || !token || !monster) return null;
  const limited = ABILITY_SECTIONS.flatMap((section) =>
    (monster[section] ?? []).flatMap((entry, index) => {
      const limit = abilityLimit(entry.name);
      return limit ? [{ section, index, entry, limit, key: abilityKey(section, index) }] : [];
    }),
  );
  const legend = legendaryOf(monster, token.inLair);
  const resist = legendaryResistanceOf(monster);
  const casting = monsterSpellcasting(monster);
  const auras = monsterAuras(monster);
  const touches = monsterTouchAuras(monster);
  const allies = monsterAllyAuras(monster);
  const lair = lairActionsOf(monster);
  const lairy = !!lair || !!legend?.lairUses || resist?.lair !== undefined;
  const swallow = monsterSwallow(monster);
  const shapes = monsterShapes(monster);
  if (!limited.length && !legend && !resist && !casting && !auras.length && !touches.length && !allies.length && !lair && !swallow && !shapes) return null;
  const resistPer = resist ? resistancePerDay(resist, token.inLair) : 0;
  const resistLeft = Math.max(0, resistPer - (token.resistUsed ?? 0));
  const setResist = (change: { resistArmed?: boolean; resistUsed?: number; inLair?: boolean }) =>
    send({ type: 'rule', action: 'monsterUses', payload: { id: token.id, ...change } });

  const combat = view.battle.combat;
  // a legendary action goes right after another creature's turn (#36)
  const legendWhy = legendaryWindow(combat, view.battle.tokens, token);
  const legendLeft = legend ? Math.max(0, legend.uses - (token.legendaryUsed ?? 0)) : 0;
  const target = view.battle.tokens.find((t) => t.id === targetId && t.id !== token.id && !t.dead);
  const setUses = (key: string, used: number) => send({ type: 'rule', action: 'monsterUses', payload: { id: token.id, key, used } });
  const setLegendary = (used: number) => send({ type: 'rule', action: 'monsterUses', payload: { id: token.id, legendaryUsed: used } });
  // how an entry is used: a saving throw in the spell panel, an attack in the attack panel
  const howToUse = (section: (typeof ABILITY_SECTIONS)[number], index: number): string =>
    monsterAbilitySpell(monster, section, index)
      ? '✨ a Varázslatok panelen célozd'
      : monster[section]?.[index] && parseMonsterAttack(monster[section]![index], index)
        ? '⚔ a Támadás panelen'
        : 'leírás szerint';

  return (
    <section className="panel monster-panel">
      <h3>🐉 Szörnyképességek</h3>
      {lairy && (
        <label className="inline small" title="Odújában: odú-akciók a 20-as kezdeményezésnél, és ahol a statblokk mondja, több legendás akció / ellenállás">
          <input type="checkbox" checked={!!token.inLair} onChange={(e) => setResist({ inLair: e.target.checked })} /> 🏰 az odújában harcol
        </label>
      )}
      {casting && (
        <details className="monster-casting">
          <summary>
            <b>🔮 Varázslás</b>{' '}
            <span className="small">
              {casting.saveDc !== undefined ? `DC ${casting.saveDc}` : ''}
              {casting.attackBonus !== undefined ? `, ${casting.attackBonus >= 0 ? '+' : ''}${casting.attackBonus} találat` : ''}
              {casting.casterLevel ? `, ${casting.casterLevel}. szintű` : ''}
            </span>
          </summary>
          <ul className="plain small">
            {casting.spells.map((sp) => {
              const used = sp.use.kind === 'day' ? (token.abilityUsed?.[monsterSpellKey(sp)] ?? 0) : 0;
              return (
                <li key={sp.key}>
                  {sp.name}
                  {sp.upcast ? ` (${sp.upcast}. szinten)` : ''} – {monsterSpellUseLabel(sp)}
                  {sp.use.kind === 'day' && <span className={used >= sp.use.per ? 'muted' : ''}> ({Math.max(0, sp.use.per - used)} maradt)</span>}
                  {sp.note ? <span className="muted"> – {sp.note}</span> : null}
                </li>
              );
            })}
          </ul>
          <p className="small muted">A Varázslatok panelen mondod el: a használat és a helyek maguktól fogynak.</p>
        </details>
      )}
      {(auras.length > 0 || touches.length > 0 || allies.length > 0) && (
        <div className="monster-auras small">
          <b>🔥 Aurák</b>{' '}
          <label className="inline">
            <input
              type="checkbox"
              checked={!token.aurasOff}
              onChange={(e) => send({ type: 'rule', action: 'monsterUses', payload: { id: token.id, aurasOff: !e.target.checked } })}
            />{' '}
            működnek
          </label>
          <ul className="plain">
            {auras.map((a) => (
              <li key={a.index} title={monster.traits[a.index]?.text}>
                {a.name}: {a.rangeFt} láb,{' '}
                {a.trigger === 'enter' ? 'aki ott kezdi a körét' : a.trigger === 'ownStart' ? 'a szörny köre elején' : 'a szörny köre végén'}
                {a.save ? `, ${a.save.ability.toUpperCase()} DC ${a.save.dc}` : ''}
                {a.enemiesOnly ? ', csak az ellenségeire' : ''}
              </li>
            ))}
            {touches.map((a) => (
              <li key={`t${a.index}`} title={monster.traits[a.index]?.text}>
                {a.name}: aki közelharcban eltalálja, megsérül
              </li>
            ))}
            {allies.map((a) => (
              <li key={`a${a.index}`} title={monster.traits[a.index]?.text}>
                {a.name}: {a.rangeFt} láb, {a.type ? `${a.type} ` : ''}szövetségesei{a.self ? ' és ő' : ''} előnnyel{' '}
                {[a.attacks ? 'támadnak' : '', a.saves ? (a.turningOnly ? 'mentenek az élőholt-űzés ellen' : 'mentenek') : ''].filter(Boolean).join(' és ')}
              </li>
            ))}
          </ul>
        </div>
      )}
      {shapes && (
        <div className="monster-shapes small" title={monster[shapes.section]?.[shapes.index]?.text}>
          <b>🐺 {shapes.name}</b>{' '}
          <select
            className="small"
            value={token.form ?? shapes.trueForm}
            onChange={(e) => send({ type: 'rule', action: 'shape', payload: { id: token.id, form: e.target.value } })}
          >
            {shapes.forms.map((f) => (
              <option key={f} value={f}>
                {f === shapes.trueForm ? `${f} (eredeti)` : f}
              </option>
            ))}
          </select>{' '}
          <span className="muted">({shapes.cost === 'bonus' ? 'bónusz akció' : 'akció'} a körében; a „… Form Only” támadások csak abban az alakban)</span>
        </div>
      )}
      {swallow && (
        <div className="monster-swallow small" title={monster[swallow.section]?.[swallow.index]?.text}>
          <b>🫦 {swallow.name}</b>{' '}
          <span className="muted">
            {swallow.kind === 'attack'
              ? `(a Támadás panelen: „${swallow.name}”, egy megragadott lényre)`
              : swallow.kind === 'auto'
                ? '(egy megragadott lényre, kézzel)'
                : '(a sikertelen mentő magától elnyeli)'}
          </span>
          {(() => {
            const inside = view.battle.tokens.filter((t) => t.swallowedBy?.by === token.id);
            return (
              <div>
                {inside.length > 0 && <span>Bent: {inside.map((t) => t.name).join(', ')} </span>}
                <button
                  className="small"
                  disabled={!target || !!target.swallowedBy}
                  title={target ? `Elnyeli: ${target.name}` : 'Válassz célpontot'}
                  onClick={() => send({ type: 'rule', action: 'swallow', payload: { id: token.id, targetId: target!.id } })}
                >
                  🫦 Elnyeli{target ? `: ${target.name}` : ''}
                </button>{' '}
                {inside.length > 0 && (
                  <button className="small" onClick={() => send({ type: 'rule', action: 'swallow', payload: { id: token.id, release: true } })}>
                    Kiöklendezi
                  </button>
                )}
              </div>
            );
          })()}
        </div>
      )}
      {lair && (
        <div className="monster-lair small">
          <b>🏰 Odú-akciók</b> <span className="muted">(kezdeményezés 20, körönként egy)</span>
          <ul className="plain">
            {lair.map((o) => {
              const why = lairWindow(combat, token, o.index);
              return (
                <li key={o.index} title={monster.lair?.[o.index]?.text}>
                  <b>{o.name}</b>{' '}
                  {o.save ? (
                    <span className="muted">✨ a Varázslatok panelen</span>
                  ) : (
                    <button
                      className="small"
                      disabled={!!why}
                      title={why || 'Elkönyveli az odú-akciót (a hatását a DM intézi)'}
                      onClick={() => send({ type: 'rule', action: 'monsterUses', payload: { id: token.id, lairUsed: o.index } })}
                    >
                      használ
                    </button>
                  )}
                  <div className="muted">{(monster.lair?.[o.index]?.text ?? '').slice(0, 160)}</div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {limited.length > 0 && (
        <ul className="plain">
          {limited.map(({ section, index, entry, limit, key }) => {
            const used = token.abilityUsed?.[key] ?? 0;
            const spent = abilitySpent(limit, used);
            return (
              <li key={key} title={entry.text}>
                <b>{abilityBaseName(entry.name)}</b> <span className="small">({limitLabel(limit)})</span>{' '}
                {limit.kind === 'day' ? (
                  <span className={spent ? 'muted' : ''}>
                    {Math.max(0, limit.per - used)}/{limit.per} maradt
                  </span>
                ) : spent ? (
                  <span className="muted">elhasználva</span>
                ) : (
                  <span>✓ kész</span>
                )}{' '}
                {used > 0 ? (
                  <button className="small" title="Újra használható (a DM döntése)" onClick={() => setUses(key, 0)}>
                    ↺ feltölt
                  </button>
                ) : (
                  <button className="small" title="Elhasználtnak jelöli (kézzel dobott használat)" onClick={() => setUses(key, 1)}>
                    elhasznál
                  </button>
                )}
                <div className="small muted">{howToUse(section, index)}</div>
              </li>
            );
          })}
        </ul>
      )}
      {resist && (
        <div className="monster-resist">
          <div className="slot-row" title="A sikertelen mentő sikeressé tehető; hosszú pihenővel jön vissza">
            <span className="slot-lvl">
              <b>🐲 Legendary Resistance</b>
              {Array.from({ length: resistPer }, (_, k) => (
                <span key={k} className={`slot-pip ${k < resistLeft ? '' : 'used'}`} />
              ))}
            </span>
            <span className="small">
              {resistLeft}/{resistPer}
            </span>
            {(token.resistUsed ?? 0) > 0 && (
              <button className="small" title="Mind visszaállít" onClick={() => setResist({ resistUsed: 0 })}>
                ↺
              </button>
            )}
          </div>
          <div className="btn-row">
            <button disabled={!token.resistArmed && resistLeft <= 0} onClick={() => setResist({ resistArmed: !token.resistArmed })}>
              {token.resistArmed ? 'Leveszem' : '🛡 Élesítem'}
            </button>
            {resist.lair !== undefined && <span className="small muted">az odújában {resist.lair}/nap</span>}
          </div>
          <p className="small muted">
            {token.resistArmed
              ? 'Élesítve: a következő sikertelen mentője sikeres lesz.'
              : 'Sikertelen mentő után a játék megkérdez; élesítve kérdés nélkül megy el.'}
          </p>
        </div>
      )}
      {legend && (
        <>
          <div className="slot-row" title="A szörny saját körének elején töltődnek vissza">
            <span className="slot-lvl">
              <b>👑 Legendás</b>
              {Array.from({ length: legend.uses }, (_, k) => (
                <span key={k} className={`slot-pip ${k < legendLeft ? '' : 'used'}`} />
              ))}
            </span>
            <span className="small">
              {legendLeft}/{legend.uses}
            </span>
            {(token.legendaryUsed ?? 0) > 0 && (
              <button className="small" title="Mind visszaállít" onClick={() => setLegendary(0)}>
                ↺
              </button>
            )}
          </div>
          {legendWhy && <p className="small muted">{legendWhy}</p>}
          <ul className="plain">
            {legend.options.map((o) => {
              const entry = monster.legendary[o.index];
              const afford = o.cost <= legendLeft && !legendWhy;
              const attack = o.ownAttack || !!o.attack;
              return (
                <li key={o.index} title={entry?.text}>
                  <b>{o.name}</b>
                  {o.cost > 1 ? <span className="small"> ({o.cost} akció)</span> : null}{' '}
                  {attack ? (
                    <button
                      disabled={!afford || !target}
                      title={target ? `${o.attack ?? o.name} → ${target.name}` : 'Válassz célpontot (a Támadás panelen vagy a térképen)'}
                      onClick={() => send({ type: 'attack', attackerId: token.id, targetId: target!.id, legendary: o.index })}
                    >
                      ⚔ {target ? `→ ${target.name}` : 'célpont?'}
                    </button>
                  ) : o.save ? (
                    <span className="small muted">✨ a Varázslatok panelen</span>
                  ) : (
                    <button
                      className="small"
                      disabled={!afford}
                      title="Elkönyveli a legendás akciót"
                      onClick={() => setLegendary((token.legendaryUsed ?? 0) + o.cost)}
                    >
                      használ
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
