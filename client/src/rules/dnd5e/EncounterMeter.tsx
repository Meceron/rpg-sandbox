import { rateEncounter, type EncounterRule } from '@rpg/shared';
import type { EncounterProps } from '..';
import { DIFFICULTY_LABEL, useEncounterParty } from './useEncounterParty';

const LIMITS: Record<EncounterRule, string[]> = { '2014': ['könnyű', 'közepes', 'nehéz', 'halálos'], '2024': ['alacsony', 'közepes', 'magas'] };
const xp = (n: number) => n.toLocaleString('hu-HU');

/** How hard a list of monsters is for the party (the DM picks who takes part and by which edition's table). */
export function EncounterMeter({ view, foes }: EncounterProps) {
  const { rule, levels, ruleSelect, heroes } = useEncounterParty(view);
  const r = rateEncounter(rule, levels, foes);

  return (
    <div className="encounter-meter">
      <div className="btn-row">
        <b>⚖ Nehézség:</b>
        {r.difficulty ? (
          <span className={`chip difficulty ${r.difficulty}`}>{DIFFICULTY_LABEL[rule][r.difficulty]}</span>
        ) : (
          <span className="muted small">{!levels.length ? 'nincs hős, akihez mérni lehet' : 'nincs ellenfél'}</span>
        )}
        <span className="small">
          {xp(r.xp)} XP
          {r.multiplier !== 1 && ` × ${String(r.multiplier).replace('.', ',')} (${r.monsters} ellenfél) = ${xp(r.adjusted)}`}
        </span>
        {ruleSelect}
      </div>
      {levels.length > 0 && <p className="muted small">A csapat keretei: {r.limits.map((l, i) => `${LIMITS[rule][i]} ${xp(l)}`).join(' · ')} XP</p>}
      {heroes}
    </div>
  );
}
