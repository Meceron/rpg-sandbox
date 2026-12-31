// Suggested fights for the party: the DM says how hard it should be, and picks one of three.
import { useMemo, useState } from 'react';
import { BIOMES, TOWN, suggestEncounters, type EncounterEntry, type EncounterWish } from '@rpg/shared';
import type { EncounterIdeasProps } from '..';
import { PartySize } from '../../PartySize';
import { DIFFICULTY_LABEL, useEncounterParty } from './useEncounterParty';

const LANDS = [...BIOMES.map(({ id, icon, name }) => ({ id, icon, name })), { id: TOWN, icon: '🏘', name: 'Település' }];

export function EncounterIdeas({ view, monsters, already, land: mapLand, action, onAccept }: EncounterIdeasProps) {
  const { rule, levels, ruleSelect, heroes } = useEncounterParty(view);
  const [wanted, setWanted] = useState<EncounterWish['difficulty']>('moderate');
  const [type, setType] = useState('');
  const [land, setLand] = useState(LANDS.some((l) => l.id === mapLand) ? mapLand! : '');
  const [size, setSize] = useState({ heroes: 4, level: 1 }); // while nobody has joined yet
  const [turn, setTurn] = useState(0); // another three
  const types = useMemo(() => [...new Set(monsters.map((m) => m.type))].sort((a, b) => a.localeCompare(b)), [monsters]);
  const difficulties = (rule === '2014' ? ['low', 'moderate', 'high', 'deadly'] : ['low', 'moderate', 'high']) as EncounterWish['difficulty'][];
  const difficulty = difficulties.includes(wanted) ? wanted : 'high';
  const party = view.characters.length ? levels : Array<number>(size.heroes).fill(size.level);
  const key = JSON.stringify([party, already]);
  const ideas = useMemo(
    () => suggestEncounters(monsters, { rule, levels: party, difficulty, already, type, land }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the party and the ones already there; `turn` asks for another three
    [monsters, rule, difficulty, type, land, key, turn],
  );

  return (
    <div className="encounter-ideas">
      <div className="btn-row">
        {difficulties.map((d) => (
          <button key={d} className={`chip ${difficulty === d ? 'on' : ''}`} aria-pressed={difficulty === d} onClick={() => setWanted(d)}>
            {DIFFICULTY_LABEL[rule][d]}
          </button>
        ))}
        <select aria-label="Milyen tájon" value={land} onChange={(e) => setLand(e.target.value)}>
          <option value="">Bármilyen táj</option>
          {LANDS.map((l) => (
            <option key={l.id} value={l.id}>
              {l.icon} {l.name}
              {l.id === mapLand ? ' (ez a pálya)' : ''}
            </option>
          ))}
        </select>
        <select aria-label="Milyen lények" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Minden típus</option>
          {types.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        {ruleSelect}
      </div>
      {heroes || <PartySize value={size} onChange={setSize} />}
      {already.length > 0 && <p className="muted small">A már ott álló ellenfelekkel együtt lesz ilyen nehéz.</p>}
      <ul className="idea-list">
        {ideas.map((i) => (
          <li key={i.foes.map((f) => `${f.count}${f.monsterId}`).join()}>
            <span>
              <b>{i.foes.map((f) => `${f.count}× ${f.name}`).join(', ')}</b>
              <span className="muted small">
                {i.foes.map((f) => `CR ${monsters.find((m) => m.id === f.monsterId)?.cr}`).join(', ')} · {i.rating.xp.toLocaleString('hu-HU')} XP
              </span>
            </span>
            <button
              className="primary"
              onClick={() => onAccept(i.foes.map((f): EncounterEntry => ({ monsterId: f.monsterId, count: f.count, hidden: false })))}
            >
              {action}
            </button>
          </li>
        ))}
      </ul>
      {!ideas.length && (
        <p className="muted">
          {party.length ? 'Ilyen nehézségű harc nem jön ki ezekből a lényekből. Próbálj más nehézséget, tájat vagy típust.' : 'Nincs hős, akihez mérni lehet.'}
        </p>
      )}
      <button disabled={!ideas.length} onClick={() => setTurn(turn + 1)}>
        🎲 Másik ajánlatok
      </button>
    </div>
  );
}
