import { useState } from 'react';
import { encounterRuleOf, getRuleset, rateEncounter, type EncounterDifficulty, type EncounterRule } from '@rpg/shared';
import type { EncounterProps } from '..';

const LABEL: Record<EncounterRule, Partial<Record<EncounterDifficulty, string>>> = {
  '2014': { trivial: 'Jelentéktelen', low: 'Könnyű', moderate: 'Közepes', high: 'Nehéz', deadly: 'Halálos' },
  '2024': { low: 'Alacsony', moderate: 'Közepes', high: 'Magas', over: 'A magas keret fölött' },
};
const LIMITS: Record<EncounterRule, string[]> = { '2014': ['könnyű', 'közepes', 'nehéz', 'halálos'], '2024': ['alacsony', 'közepes', 'magas'] };
const xp = (n: number) => n.toLocaleString('hu-HU');

/** How hard a list of monsters is for the party (the DM picks who takes part and by which edition's table). */
export function EncounterMeter({ view, foes }: EncounterProps) {
  const [rule, setRule] = useState<EncounterRule>(() => encounterRuleOf(getRuleset(view.rulesetId, view.worldId)));
  // a hero can be left out (missed the session), a DM character brought in: they start out of it
  const [flipped, setFlipped] = useState<string[]>([]);
  const npc = (id: string) => !!view.party.find((m) => m.characterId === id)?.npc;
  const takesPart = (id: string) => npc(id) === flipped.includes(id);
  const levels = view.characters.filter((c) => takesPart(c.id)).map((c) => c.level);
  const r = rateEncounter(rule, levels, foes);

  return (
    <div className="encounter-meter">
      <div className="btn-row">
        <b>⚖ Nehézség:</b>
        {r.difficulty ? (
          <span className={`chip difficulty ${r.difficulty}`}>{LABEL[rule][r.difficulty]}</span>
        ) : (
          <span className="muted small">{!levels.length ? 'nincs hős, akihez mérni lehet' : 'nincs ellenfél'}</span>
        )}
        <span className="small">
          {xp(r.xp)} XP
          {r.multiplier !== 1 && ` × ${String(r.multiplier).replace('.', ',')} (${r.monsters} ellenfél) = ${xp(r.adjusted)}`}
        </span>
        <select aria-label="Melyik szabály szerint" value={rule} onChange={(e) => setRule(e.target.value as EncounterRule)}>
          <option value="2014">2014</option>
          <option value="2024">2024</option>
        </select>
      </div>
      {levels.length > 0 && <p className="muted small">A csapat keretei: {r.limits.map((l, i) => `${LIMITS[rule][i]} ${xp(l)}`).join(' · ')} XP</p>}
      {view.characters.length > 0 && (
        <div className="chips">
          {view.characters.map((c) => (
            <button
              key={c.id}
              className={`chip ${takesPart(c.id) ? 'on' : ''}`}
              aria-pressed={takesPart(c.id)}
              title="Számít-e a nehézségbe"
              onClick={() => setFlipped((f) => (f.includes(c.id) ? f.filter((x) => x !== c.id) : [...f, c.id]))}
            >
              {c.name} · {c.level}. szint
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
