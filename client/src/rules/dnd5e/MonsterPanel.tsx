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
  monsterAbilitySpell,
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
  const legend = legendaryOf(monster);
  const resist = legendaryResistanceOf(monster);
  if (!limited.length && !legend && !resist) return null;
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
      : parseMonsterAttack(monster[section][index], index)
        ? '⚔ a Támadás panelen'
        : 'leírás szerint';

  return (
    <section className="panel monster-panel">
      <h3>🐉 Szörnyképességek</h3>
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
            {resist.lair !== undefined && (
              <label className="inline small">
                <input type="checkbox" checked={!!token.inLair} onChange={(e) => setResist({ inLair: e.target.checked })} /> az odújában ({resist.lair}
                /nap)
              </label>
            )}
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
