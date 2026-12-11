import {
  ABILITY_SECTIONS,
  abilityBaseName,
  abilityKey,
  abilityLimit,
  abilityLimitLabel as limitLabel,
  abilitySpent,
  legendaryOf,
  monsterAbilitySpell,
  parseMonsterAttack,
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
  if (!limited.length && !legend) return null;

  const combat = view.battle.combat;
  const ownTurn = combat.active && combat.turnTokenId === token.id;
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
          {ownTurn && <p className="small muted">A saját körében nem; más lény körének végén használható.</p>}
          <ul className="plain">
            {legend.options.map((o) => {
              const entry = monster.legendary[o.index];
              const afford = o.cost <= legendLeft && !ownTurn;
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
