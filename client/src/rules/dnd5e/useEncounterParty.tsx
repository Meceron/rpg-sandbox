// Who a fight is measured against: the heroes of the adventure (each can be left out), and by which edition's table.
import { useState, type ReactNode } from 'react';
import { encounterRuleOf, getRuleset, type EncounterDifficulty, type EncounterRule, type RoomView } from '@rpg/shared';

export const DIFFICULTY_LABEL: Record<EncounterRule, Partial<Record<EncounterDifficulty, string>>> = {
  '2014': { trivial: 'Jelentéktelen', low: 'Könnyű', moderate: 'Közepes', high: 'Nehéz', deadly: 'Halálos' },
  '2024': { low: 'Alacsony', moderate: 'Közepes', high: 'Magas', over: 'A magas keret fölött' },
};

export function useEncounterParty(view: RoomView): { rule: EncounterRule; levels: number[]; ruleSelect: ReactNode; heroes: ReactNode } {
  const [rule, setRule] = useState<EncounterRule>(() => encounterRuleOf(getRuleset(view.rulesetId, view.worldId)));
  // a hero can be left out (missed the session), a DM character brought in: they start out of it
  const [flipped, setFlipped] = useState<string[]>([]);
  const npc = (id: string) => !!view.party.find((m) => m.characterId === id)?.npc;
  const takesPart = (id: string) => npc(id) === flipped.includes(id);
  return {
    rule,
    levels: view.characters.filter((c) => takesPart(c.id)).map((c) => c.level),
    ruleSelect: (
      <select aria-label="Melyik szabály szerint" value={rule} onChange={(e) => setRule(e.target.value as EncounterRule)}>
        <option value="2014">2014</option>
        <option value="2024">2024</option>
      </select>
    ),
    heroes: view.characters.length > 0 && (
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
    ),
  };
}
