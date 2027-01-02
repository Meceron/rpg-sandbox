// The marks of a creature on the battle map (its hit points, conditions, death saves, turn), as pieces of an svg around a disc of radius `R`, and
// the chips in the map's corner: drawn alike on the top-down and on the isometric map.
import { useState } from 'react';
import { AMBIENTS, type BattleView, type TokenView } from '@rpg/shared';
import { iconPath } from './icons';

/** One bloody claw scratch (three parallel slashes with a drip), the mark of a failed death save. */
function Claw({ x, R, fresh, delay }: { x: number; R: number; fresh: boolean; delay: number }) {
  return (
    <g transform={`translate(${x} 0) rotate(-22)`} className={`claw${fresh ? ' fresh' : ''}`}>
      {[-5, 0, 5].map((dx, i) => (
        <path
          key={dx}
          d={`M${dx} ${-R * 0.95} Q${dx + 4} ${-R * 0.1} ${dx - 1} ${R * 0.95}`}
          strokeWidth={i === 1 ? 2.6 : 1.8}
          pathLength={1}
          style={{ animationDelay: `${delay + i * 70}ms` }}
        />
      ))}
      <circle cx="-6" cy={R * 0.95 + 3} r="1.6" className="drip" />
    </g>
  );
}

/** A dying hero: a claw mark for every failed death save, a pip for every success. */
export function DeathSaves({ t, R, delay }: { t: TokenView; R: number; delay: number }) {
  const fails = t.deathSaves?.failures ?? 0;
  const wins = t.deathSaves?.successes ?? 0;
  const [atFirst] = useState(fails); // the marks made since the token is on screen are drawn stroke by stroke
  if (t.kind !== 'pc' || t.dead || !t.down || t.stable) return null;
  return (
    <>
      {Array.from({ length: Math.min(3, fails) }, (_, k) => (
        <Claw key={k} x={(k - 1) * R * 0.55} R={R} fresh={k >= atFirst} delay={delay} />
      ))}
      <g transform={`translate(0 ${R + 12})`}>
        {[0, 1, 2].map((k) => (
          <circle key={k} cx={(k - 1) * 8} r="3" className={k < wins ? 'pip-win' : 'pip-empty'} />
        ))}
      </g>
    </>
  );
}

/** The hit points, when the viewer may know them; its top is at `y`. */
export function HpBar({ t, R, y }: { t: TokenView; R: number; y: number }) {
  if (t.hp === undefined || !t.maxHp) return null;
  const part = Math.max(0, Math.min(1, t.hp / t.maxHp));
  return (
    <g transform={`translate(${-R * 0.8} ${y})`}>
      <rect width={R * 1.6} height="4" rx="2" fill="#000a" />
      <rect className="hp-fill" width={R * 1.6 * part} height="4" rx="2" fill={part > 0.5 ? '#5cb85c' : part > 0.25 ? '#e6a23c' : '#e0524d'} />
    </g>
  );
}

/** The economy of the turn: action, bonus action, reaction as three dots at the right (the token whose turn it is; a spent reaction of the others). */
export function Economy({ t, turn, R }: { t: TokenView; turn: boolean; R: number }) {
  if (t.dead || (!turn && !t.reactionUsed)) return null;
  return (
    <g transform={`translate(${R + 6} ${-6})`}>
      {turn && <circle cy={-6} r="2.6" className={t.actionUsed && !t.attacksLeft ? 'eco-dot used' : 'eco-dot action'} />}
      {turn && <circle cy={0} r="2.6" className={t.bonusUsed ? 'eco-dot used' : 'eco-dot bonus'} />}
      <circle cy={6} r="2.6" className={t.reactionUsed ? 'eco-dot used' : 'eco-dot reaction'} />
    </g>
  );
}

/** The light it carries. */
export function Carried({ t, R }: { t: TokenView; R: number }) {
  if (!t.carries) return null;
  return (
    <g transform={`translate(${-R * 0.86} ${R * 0.5})`} className="tok-light" data-carries={t.carries}>
      <circle r="7" />
      <path d={iconPath('flame')} transform="scale(.5) translate(-12 -11.5)" />
    </g>
  );
}

/** What is shown of a token's state: its conditions, and what it does this round. */
export function conditionsOf(t: TokenView, all: { id: string; icon: string }[]): { id: string; icon: string }[] {
  const states = [
    t.wild && { id: 'wild', icon: '🐾' },
    t.dodging && { id: 'dodging', icon: '🌀' },
    t.disengaged && { id: 'disengaged', icon: '🛡' },
    t.helpedBy && { id: 'helped', icon: '🤝' },
  ].filter(Boolean) as { id: string; icon: string }[];
  return [...all.filter((c) => t.conditions.includes(c.id)), ...states].slice(0, 6);
}

/** The conditions: a badge each in a row at `y`, with the turns left when timed. */
export function Conditions({ t, all, y }: { t: TokenView; all: { id: string; icon: string }[]; y: number }) {
  const conds = conditionsOf(t, all);
  return (
    <>
      {conds.map((c, i) => {
        const left = t.conditionTurns?.[c.id];
        return (
          <g key={c.id} transform={`translate(${(i - (conds.length - 1) / 2) * 15} ${y})`}>
            <circle r="7.5" fill="#111d" stroke="#fff7" strokeWidth=".7" />
            <text className="cond-icon" dy=".36em" textAnchor="middle">
              {c.icon}
            </text>
            {left !== undefined && (
              <g transform="translate(5.5 5.5)">
                <circle r="4.2" fill="#c9a227" stroke="#000" strokeWidth=".6" />
                <text className="cond-left" dy=".36em" textAnchor="middle">
                  {left}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </>
  );
}

/** The chips that say how things are: the round, the fog, the light, the distance to the pointer. */
export function MapChips({ battle, dist, feet }: { battle: BattleView; dist: number | null; feet: number }) {
  const { combat } = battle;
  return (
    <>
      {combat.active && <span className="chip">{combat.round}. kör</span>}
      {battle.fog && (
        <span className="chip" title="Köd: a játékosok csak azt látják, amit a kalandozóik látnak, és emlékeznek a már felfedezettre.">
          🌫 köd
        </span>
      )}
      {battle.ambient && (
        <span
          className="chip"
          title="A tüzek és lámpák világítanak. Sötétben a játékosok csak azt látják, ami meg van világítva, vagy amit egy kalandozó sötétlátása elér."
        >
          🌙 {AMBIENTS[battle.ambient].toLowerCase()}
        </span>
      )}
      {dist !== null && (
        <span className="chip">
          {dist} mező · {dist * feet} láb
        </span>
      )}
    </>
  );
}

export function AnimButton({ on, toggle }: { on: boolean; toggle: () => void }) {
  return (
    <button
      className={`chip btn-mini anim-toggle ${on ? '' : 'off'}`}
      aria-pressed={on}
      onClick={toggle}
      title={on ? 'Animációk kikapcsolása' : 'Animációk bekapcsolása'}
    >
      ✨
    </button>
  );
}
