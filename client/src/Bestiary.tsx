import { useMemo, useState } from 'react';
import {
  ABILITIES,
  ABILITY_NAMES,
  SIZE_NAMES,
  type ClientMsg,
  type MonsterDef,
  type RoomView,
  type Trait,
  abilityMod,
  fmtMod,
  type EncounterEntry,
} from '@rpg/shared';
import type { Placing } from './RoomScreen';
import { NumInput } from './Panels';
import { CatalogImage } from './CatalogImage';
import { rulesUiFor } from './rules';

type Send = (m: ClientMsg) => void;

function Section({ title, items }: { title: string; items: Trait[] }) {
  if (!items.length) return null;
  return (
    <>
      <h4>{title}</h4>
      {items.map((t, i) => (
        <p key={i} className="sb-entry">
          <b>{t.name}.</b> {t.text}
        </p>
      ))}
    </>
  );
}

const line = (label: string, values: string[]) =>
  values.length ? (
    <p className="sb-line">
      <b>{label}</b> {values.join(', ')}
    </p>
  ) : null;

export function StatBlock({ m }: { m: MonsterDef }) {
  return (
    <div className="statblock">
      {m.image && <CatalogImage file={m.image} size={110} className="sb-img" />}
      <h3>{m.name}</h3>
      <p className="muted small">
        {SIZE_NAMES[m.size] ?? m.size} {m.type} · CR {m.cr} · {m.source}
      </p>
      <p className="sb-line">
        <b>AC</b> {m.ac}
        {m.acNote ? ` (${m.acNote})` : ''} · <b>HP</b> {m.hp}
        {m.hpFormula ? ` (${m.hpFormula})` : ''} · <b>Kezd.</b> {fmtMod(m.initBonus)}
      </p>
      <p className="sb-line">
        <b>Sebesség</b> {m.speedText || '–'}
      </p>
      <div className="sb-abilities">
        {ABILITIES.map((a) => (
          <div key={a}>
            <span className="muted small">{ABILITY_NAMES[a].slice(0, 3)}</span>
            <b>{m.abilities[a]}</b>
            <span className="small">({fmtMod(abilityMod(m, a))})</span>
          </div>
        ))}
      </div>
      {line('Mentők', m.saves)}
      {line('Képzettségek', m.skills)}
      {line('Sebezhetőség', m.vulnerable)}
      {line('Ellenállás', m.resist)}
      {line('Immunitás', m.immune)}
      {line('Állapot-immunitás', m.conditionImmune)}
      {line('Érzékek', [...m.senses, ...(m.passive !== undefined ? [`passzív észlelés ${m.passive}`] : [])])}
      {line('Nyelvek', m.languages)}
      <Section title="Tulajdonságok" items={m.traits} />
      <Section title="Akciók" items={m.actions} />
      <Section title="Bónusz akciók" items={m.bonus} />
      <Section title="Reakciók" items={m.reactions} />
      <Section title="Legendás akciók" items={m.legendary} />
    </div>
  );
}

const CR_RANGES: [string, number, number][] = [
  ['Minden CR', 0, 99],
  ['CR 0–1', 0, 1],
  ['CR 2–4', 2, 4],
  ['CR 5–10', 5, 10],
  ['CR 11–16', 11, 16],
  ['CR 17+', 17, 99],
];

/** The living bestiary monsters on the map by challenge rating (a hero's summon fights for the party), and `extra` more of one. */
export function foesOnMap(
  tokens: RoomView['battle']['tokens'],
  monsters: MonsterDef[],
  extra?: { monster: MonsterDef; count: number },
): { cr: string; count: number }[] {
  const byId = new Map(monsters.map((m) => [m.id, m]));
  const onMap = tokens.flatMap((t) => {
    const m = t.kind === 'npc' && !t.summon && !t.dead && t.hp !== 0 && t.monsterId ? byId.get(t.monsterId) : undefined;
    return m ? [{ cr: m.cr, count: 1 }] : [];
  });
  return extra ? [...onMap, { cr: extra.monster.cr, count: extra.count }] : onMap;
}

export function BestiaryModal({
  view,
  monsters,
  send,
  onPlace,
  onPick,
  onClose,
}: {
  view: RoomView;
  monsters: MonsterDef[] | null;
  send: Send;
  /** Put the chosen one where the DM clicks on the map next. */
  onPlace?: (p: Exclude<Placing, string | null>) => void;
  /** Only choosing, for a list (a scene's enemies): nothing goes on the map. */
  onPick?: (e: EncounterEntry) => void;
  onClose: () => void;
}) {
  const Encounter = rulesUiFor(view.rulesetId).Encounter;
  const [query, setQuery] = useState('');
  const [range, setRange] = useState(0);
  const [type, setType] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [count, setCount] = useState(1);
  const [hidden, setHidden] = useState(false);
  const [rollHp, setRollHp] = useState(false);
  const [added, setAdded] = useState('');

  const types = useMemo(() => [...new Set((monsters ?? []).map((m) => m.type))].sort(), [monsters]);
  const list = useMemo(() => {
    const [, lo, hi] = CR_RANGES[range];
    const q = query.trim().toLowerCase();
    return (monsters ?? [])
      .filter((m) => m.crNum >= lo && m.crNum <= hi && (!type || m.type === type) && (!q || m.name.toLowerCase().includes(q)))
      .sort((a, b) => a.crNum - b.crNum || a.name.localeCompare(b.name));
  }, [monsters, query, range, type]);
  const selected = (monsters ?? []).find((m) => m.id === selectedId) ?? null;

  const spawn = () => {
    if (!selected) return;
    send({ type: 'spawnMonster', monsterId: selected.id, count, hidden, rollHp });
    setAdded(`${count}× ${selected.name} hozzáadva${hidden ? ' (rejtve)' : ''}`);
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>👹 Bestiary</h2>
          <button onClick={onClose}>✕ Bezár</button>
        </div>
        <div className="modal-body">
          <nav className="char-list">
            <input placeholder="Keresés…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <select value={range} onChange={(e) => setRange(Number(e.target.value))}>
              {CR_RANGES.map(([label], i) => (
                <option key={label} value={i}>
                  {label}
                </option>
              ))}
            </select>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Minden típus</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            {monsters === null && <p className="muted small">Betöltés…</p>}
            {monsters !== null && !monsters.length && <p className="muted small">A bestiary üres. Futtasd az importert (README).</p>}
            {list.map((m) => (
              <button key={m.id} className={`char-item ${selectedId === m.id ? 'sel' : ''}`} onClick={() => setSelectedId(m.id)}>
                <b>
                  <CatalogImage file={m.image} size={22} className="inline" />
                  {m.name}
                </b>
                <span className="muted small">
                  CR {m.cr} · {m.type} · {SIZE_NAMES[m.size] ?? m.size}
                </span>
              </button>
            ))}
            {monsters !== null && !!monsters.length && !list.length && <p className="muted small">Nincs találat.</p>}
          </nav>
          <div className="char-editor">
            {selected ? (
              <>
                <StatBlock m={selected} />
                {Encounter && !onPick && (
                  <>
                    <h4>
                      A pályán lévő ellenfelek és {count}× {selected.name}
                    </h4>
                    <Encounter view={view} foes={foesOnMap(view.battle.tokens, monsters ?? [], { monster: selected, count })} />
                  </>
                )}
                <div className="btn-row sticky">
                  <label className="inline">
                    Darab <NumInput width={50} value={count} min={1} max={20} onCommit={(n) => setCount(Math.min(20, Math.max(1, n)))} />
                  </label>
                  <label className="inline">
                    <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> rejtett
                  </label>
                  {onPick ? (
                    <button
                      className="primary"
                      onClick={() => {
                        onPick({ monsterId: selected.id, count, hidden });
                        setAdded(`${count}× ${selected.name} a jelenetben`);
                      }}
                    >
                      + A jelenethez
                    </button>
                  ) : (
                    <>
                      <label className="inline" title={selected.hpFormula}>
                        <input type="checkbox" checked={rollHp} onChange={(e) => setRollHp(e.target.checked)} /> HP dobás
                      </label>
                      {onPlace && (
                        <button
                          className="primary"
                          title="Az ablak bezárul, és a térképen arra a mezőre kerül, amelyikre kattintasz"
                          onClick={() => onPlace({ monsterId: selected.id, name: selected.name, count, hidden, rollHp })}
                        >
                          📍 Leteszem a térképre
                        </button>
                      )}
                      <button onClick={spawn} title="A csapat oldalán jelenik meg, onnan odébb húzhatod">
                        👹 A pályára
                      </button>
                    </>
                  )}
                  {added && <span className="muted small">{added}</span>}
                </div>
              </>
            ) : (
              <p className="muted">Válassz egy szörnyet a listából.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
