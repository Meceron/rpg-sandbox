import { useEffect, useMemo, useState } from 'react';
import {
  SPELL_SCHOOLS,
  fitsChoice,
  spellGrants,
  spellOnClassList,
  withSubclass,
  type Catalog,
  type Character,
  type SpellChoice,
  type SpellDef,
} from '@rpg/shared';
import { api } from './api';

// ---------- the spells of a ruleset (loaded once per ruleset) ----------

const cache = new Map<string, Promise<SpellDef[]>>();

/** The books of a world changed (world editor): ask for the spells again. */
export const clearSpellCache = (): void => {
  cache.clear();
  catalogs.clear();
};

export function useSpells(rulesetId: string, worldId?: string): SpellDef[] | null {
  const [spells, setSpells] = useState<SpellDef[] | null>(null);
  useEffect(() => {
    let live = true;
    const key = `${rulesetId}|${worldId ?? ''}`;
    if (!cache.has(key))
      cache.set(
        key,
        api.spells(rulesetId, worldId).catch(() => []),
      );
    void cache.get(key)!.then((s) => live && setSpells(s));
    return () => {
      live = false;
    };
  }, [rulesetId, worldId]);
  return spells;
}

// ---------- the catalog of a ruleset (races, classes, feats; loaded once per ruleset) ----------

const catalogs = new Map<string, Promise<Catalog | null>>();

export function useCatalog(rulesetId: string, worldId?: string): Catalog | null {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => {
    let live = true;
    const key = `${rulesetId}|${worldId ?? ''}`;
    if (!catalogs.has(key))
      catalogs.set(
        key,
        api.catalog(rulesetId, worldId).catch(() => {
          catalogs.delete(key);
          return null;
        }),
      );
    void catalogs.get(key)!.then((c) => live && setCatalog(c));
    return () => {
      live = false;
    };
  }, [rulesetId, worldId]);
  return catalog;
}

/** The casting time short enough for a row ("1 reakció, which you take when ..." -> "1 reakció"); the full text goes into a tooltip. */
export const castingShort = (text: string): string => {
  const first = text.split(',')[0].trim();
  return first.length > 24 ? first.slice(0, 23) + '…' : first;
};

export const levelLabel = (l: number): string => (l === 0 ? 'Trükk' : `${l}. szint`);

/** One spell in full: how it is cast and what it says. */
export function SpellDetail({ spell }: { spell: SpellDef }) {
  return (
    <div className="spell-detail">
      <p className="muted small">
        {levelLabel(spell.level)} · {SPELL_SCHOOLS[spell.school] ?? spell.school}
        {spell.ritual ? ' · rituálé' : ''}
        {spell.concentration ? ' · koncentráció' : ''} · {spell.source}
      </p>
      <p className="small">
        <b>Kasztolás:</b> {spell.castingText} · <b>Hatótáv:</b> {spell.range} · <b>Összetevők:</b> {spell.components} · <b>Időtartam:</b> {spell.duration}
      </p>
      <p className="pre small">{spell.text}</p>
      {spell.higher && <p className="pre small muted">{spell.higher}</p>}
    </div>
  );
}

/** Choose spells from the catalog (a search and a level filter); `onPick` is called for every click. */
export function SpellPickerModal({
  spells,
  title,
  picked,
  onPick,
  onClose,
}: {
  spells: SpellDef[] | null;
  title: string;
  picked?: Set<string>;
  onPick: (s: SpellDef) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<number | ''>('');
  const [sel, setSel] = useState<string | null>(null);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (spells ?? [])
      .filter((s) => (level === '' || s.level === level) && (!q || s.name.toLowerCase().includes(q)))
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
      .slice(0, 300);
  }, [spells, query, level]);
  const selected = (spells ?? []).find((s) => s.id === sel) ?? null;
  return (
    <div className="modal-back top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal small-modal">
        <div className="modal-head">
          <h2>✨ {title}</h2>
          <button onClick={onClose}>✕ Bezár</button>
        </div>
        <div className="modal-body">
          <nav className="char-list">
            <input placeholder="Keresés…" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
            <select value={level} onChange={(e) => setLevel(e.target.value === '' ? '' : Number(e.target.value))}>
              <option value="">Minden szint</option>
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => (
                <option key={l} value={l}>
                  {levelLabel(l)}
                </option>
              ))}
            </select>
            {spells === null && <p className="muted small">Betöltés…</p>}
            {spells !== null && !spells.length && <p className="muted small">Nincs varázslat a katalógusban. Futtasd az importert (README: import:5etools).</p>}
            {list.map((s) => (
              <button key={s.id} className={`char-item ${sel === s.id ? 'sel' : ''}`} onClick={() => setSel(s.id)}>
                <b>
                  {picked?.has(s.id) ? '✔ ' : ''}
                  {s.name}
                </b>
                <span className="muted small">
                  {levelLabel(s.level)} · {SPELL_SCHOOLS[s.school] ?? s.school}
                  {s.concentration ? ' · konc.' : ''}
                </span>
              </button>
            ))}
          </nav>
          <div className="char-editor">
            {selected ? (
              <>
                <h3>{selected.name}</h3>
                <SpellDetail spell={selected} />
                <div className="btn-row">
                  <button className="primary" onClick={() => onPick(selected)}>
                    {picked?.has(selected.id) ? 'Elvétel' : 'Kiválasztás'}
                  </button>
                </div>
              </>
            ) : (
              <p className="muted">Válassz egy varázslatot a listából.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The spell book on a character sheet: the cantrips and spells the hero knows, and the ones its race, feats and subclass give. */
export function SpellBook({ draft, onChange, catalog }: { draft: Character; onChange: (p: Partial<Character>) => void; catalog: Catalog }) {
  const all = useSpells(draft.rulesetId, draft.worldId);
  const plain = catalog.classes.find((k) => k.id === draft.classId);
  const cls = plain && withSubclass(plain, draft.subclassId);
  // the picker offers the spells of the class's list in this rulebook (the sheet drops the others when it is saved)
  const spells = useMemo(() => (all && cls?.spellcasting ? all.filter((s) => spellOnClassList(s, cls.spellList ?? cls.name)) : all), [all, cls]);
  const grants = useMemo(() => (all ? spellGrants(draft, { ...catalog, spells: all }) : []), [draft, catalog, all]);
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState<{ key: string; label: string; choice: SpellChoice } | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const known = new Set(draft.spells ?? []);
  const picks = draft.spellPicks ?? {};
  // where a spell comes from, when it is not the class list: fixed ones are not taken off, picked ones are taken off in their own place
  const fixedBy = new Map(grants.flatMap((g) => g.spells.map((id) => [id, g.label] as const)));
  const pickedBy = new Map(grants.flatMap((g) => g.choices.flatMap((c) => (picks[`${g.key}|${c.key}`] ?? []).map((id) => [id, g.label] as const))));
  const mine = (all ?? []).filter((s) => known.has(s.id) || fixedBy.has(s.id)).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const toggle = (s: SpellDef) => onChange({ spells: known.has(s.id) ? [...known].filter((x) => x !== s.id) : [...known, s.id] });
  const togglePick = (key: string, choice: SpellChoice, s: SpellDef) => {
    const now = picks[key] ?? [];
    const on = now.includes(s.id);
    if (!on && now.length >= choice.count) return;
    const next = on ? now.filter((x) => x !== s.id) : [...now, s.id];
    onChange({
      spellPicks: { ...picks, [key]: next },
      spells: on ? [...known].filter((x) => x !== s.id) : [...new Set([...known, s.id])],
    });
  };
  const choiceText = (c: SpellChoice) =>
    `${c.count} ${c.level ? `${c.level}. szintű varázslat` : 'trükk'}${c.lists ? ` (${c.lists.join(', ')})` : ''}${c.schools ? ` (${c.schools.map((x) => SPELL_SCHOOLS[x]).join(', ')})` : ''}`;
  return (
    <>
      <h4>Varázslatok</h4>
      <div className="equip">
        {mine.map((s) => (
          <div key={s.id} className="equip-row">
            <b className="grow">{s.name}</b>
            <span className="muted small nowrap" title={s.castingText}>
              {levelLabel(s.level)}
              {s.concentration ? ' · konc.' : ''} · {castingShort(s.castingText)}
            </span>
            <button className="info-btn" title="Részletek" onClick={() => setDetail(detail === s.id ? null : s.id)}>
              ⓘ
            </button>
            {fixedBy.has(s.id) ? (
              <span className="chip" title="Ez adja, nem vehető le">
                {fixedBy.get(s.id)}
              </span>
            ) : pickedBy.has(s.id) ? (
              <span className="chip" title="Ennél választottad; ott cserélheted">
                {pickedBy.get(s.id)}
              </span>
            ) : (
              <button className="danger" onClick={() => toggle(s)}>
                ✕
              </button>
            )}
            {detail === s.id && (
              <div className="equip-detail">
                <SpellDetail spell={s} />
              </div>
            )}
          </div>
        ))}
        {!mine.length && <p className="muted small">Még nincs felvett varázslat. A kasztolásnál csak a felvett varázslatokat használhatod.</p>}
        {grants.flatMap((g) =>
          g.choices.map((c) => {
            const key = `${g.key}|${c.key}`;
            return (
              <p key={key} className="small">
                <b>{g.label}:</b> {choiceText(c)} – {(picks[key] ?? []).length}/{c.count} kiválasztva{' '}
                <button onClick={() => setChoosing({ key, label: g.label, choice: c })}>Választás…</button>
              </p>
            );
          }),
        )}
        <button onClick={() => setOpen(true)}>✨ Varázslat felvétele…</button>
      </div>
      {open && (
        <SpellPickerModal
          spells={spells}
          title={cls?.spellcasting ? `Varázslatok: ${cls.name}` : 'Varázslatok'}
          picked={known}
          onPick={toggle}
          onClose={() => setOpen(false)}
        />
      )}
      {choosing && (
        <SpellPickerModal
          spells={(all ?? []).filter((s) => fitsChoice(s, choosing.choice))}
          title={`${choosing.label}: ${choiceText(choosing.choice)}`}
          picked={new Set(picks[choosing.key] ?? [])}
          onPick={(s) => togglePick(choosing.key, choosing.choice, s)}
          onClose={() => setChoosing(null)}
        />
      )}
    </>
  );
}
