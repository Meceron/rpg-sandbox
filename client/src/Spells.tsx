import { CatalogImage } from './CatalogImage';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  isShadowed,
  BOOK_COPY_CP_PER_LEVEL,
  SPELL_SCHOOLS,
  coinText,
  fromCopper,
  payCoins,
  fitsChoice,
  spellGrants,
  spellOnClassList,
  spellReadiness,
  withSubclass,
  type Catalog,
  type Character,
  type SpellChoice,
  type SpellDef,
} from '@rpg/shared';
import { api } from './api';
import { iconRefUrl } from './iconRef';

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
      {spell.image ? (
        <CatalogImage file={spell.image} size={64} className="big" />
      ) : (
        spell.icon && <img className="big" src={iconRefUrl(spell.icon)} alt="" width={64} height={64} />
      )}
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
  blocked,
  extra,
  onPick,
  onClose,
}: {
  spells: SpellDef[] | null;
  title: string;
  picked?: Set<string>;
  /** Why a spell cannot be taken now ('' = it can). */
  blocked?: (s: SpellDef) => string;
  /** Another way to take a spell (copying it into a spellbook for gold). */
  extra?: (s: SpellDef) => ReactNode;
  onPick: (s: SpellDef) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<number | ''>('');
  const [sel, setSel] = useState<string | null>(null);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    // a spell hidden by a later book of the world is not offered again (one already picked still shows)
    return (spells ?? [])
      .filter((s) => !isShadowed(s) || !!picked?.has(s.id))
      .filter((s) => (level === '' || s.level === level) && (!q || s.name.toLowerCase().includes(q)))
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
      .slice(0, 300);
  }, [spells, query, level, picked]);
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
                  <button className="primary" disabled={!!blocked?.(selected)} onClick={() => onPick(selected)}>
                    {picked?.has(selected.id) ? 'Elvétel' : 'Kiválasztás'}
                  </button>
                  {blocked?.(selected) && <span className="muted small">{blocked(selected)}</span>}
                  {extra?.(selected)}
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

/**
 * The spells a hero may choose to learn, as the level-up window offers them: the class's list in this rulebook, up to the level its slots
 * reach (`maxLevel`, absent: no table, no level limit). A class with no spellcasting learns none (the race, feats and subclass give or let
 * it pick theirs). The DM sees every spell; so does a sheet with no class yet.
 */
export function learnableSpells(
  all: SpellDef[] | null,
  cls: { name: string; spellcasting?: unknown; spellList?: string } | undefined,
  maxLevel: number | undefined,
  dm: boolean,
): SpellDef[] | null {
  if (!all || dm || !cls) return all;
  if (!cls.spellcasting) return [];
  const onList = all.filter((s) => spellOnClassList(s, cls.spellList ?? cls.name));
  return maxLevel === undefined ? onList : onList.filter((s) => s.level <= maxLevel);
}

/** The spell book on a character sheet: the cantrips and spells the hero knows, and the ones its race, feats and subclass give. */
export function SpellBook({
  draft,
  onChange,
  catalog,
  dm,
  creating,
}: {
  draft: Character;
  onChange: (p: Partial<Character>) => void;
  catalog: Catalog;
  dm?: boolean;
  /** In the character wizard: no copying into a spellbook for gold (the hero has no purse yet). */
  creating?: boolean;
}) {
  const all = useSpells(draft.rulesetId, draft.worldId);
  const plain = catalog.classes.find((k) => k.id === draft.classId);
  const cls = plain && withSubclass(plain, draft.subclassId);
  const grants = useMemo(() => (all ? spellGrants(draft, { ...catalog, spells: all }) : []), [draft, catalog, all]);
  // the class's spell table: how many cantrips / spells, which are prepared, what waits for a long rest (null: no table, no limit)
  const ready = useMemo(() => (all ? spellReadiness(draft, { ...catalog, spells: all }) : null), [draft, catalog, all]);
  // the picker offers what the hero can learn, as the level-up window does: the spells of the class's list in this rulebook, up to the level its
  // slots reach (the DM sees every spell). A class with no spellcasting learns none: its spells come from the race, the feats and the subclass.
  const noSpells = !!cls && !cls.spellcasting && !ready && !dm;
  const spells = useMemo(() => learnableSpells(all, cls, ready?.maxLevel, !!dm), [all, cls, ready, dm]);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const known = new Set(draft.spells ?? []);
  // the spells a hero learns are chosen in the wizard and in the level-up window; on the sheet a player only prepares them (a cleric's
  // pool stays free: it prepares from the whole class list), and a wizard copies spells into the book for gold. The DM edits anything.
  const levelAtOpen = useRef<{ id: string; level: number } | null>(null);
  if (levelAtOpen.current?.id !== draft.id) levelAtOpen.current = { id: draft.id, level: draft.level ?? 1 };
  const locked = !dm && !creating && !!ready && (draft.level ?? 1) <= levelAtOpen.current.level;
  const lockedSpell = (s: SpellDef) => locked && (s.level === 0 || ready!.prep.mode !== 'list');
  const picks = draft.spellPicks ?? {};
  // where a spell comes from, when it is not the class list: fixed ones are not taken off, picked ones are taken off in their own place
  const fixedBy = new Map(grants.flatMap((g) => g.spells.map((id) => [id, g.label] as const)));
  const pickedBy = new Map(grants.flatMap((g) => g.choices.flatMap((c) => (picks[`${g.key}|${c.key}`] ?? []).map((id) => [id, g.label] as const))));
  const mine = (all ?? []).filter((s) => known.has(s.id) || fixedBy.has(s.id)).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const full = (s: SpellDef): string => {
    if (!ready || known.has(s.id)) return '';
    if (lockedSpell(s)) return 'új varázslatot szintlépéskor tanulsz (a DM bármikor adhat)';
    // above the level the hero's slots reach (the DM may give one anyway)
    if (!dm && s.level > ready.maxLevel) return ready.maxLevel ? `legfeljebb ${ready.maxLevel}. szintű varázslat` : 'még csak trükköt vehetsz fel';
    const l = ready.limits;
    if (s.level === 0) return l.cantrips !== undefined && ready.cantrips.length >= l.cantrips ? `a trükkök száma betelt (${l.cantrips})` : '';
    const max = ready.prep.mode === 'known' ? l.spells : ready.prep.mode === 'book' ? l.book : undefined;
    return max !== undefined && ready.leveled.length - ready.copies.length >= max
      ? `${ready.prep.mode === 'book' ? 'a varázskönyv' : 'az ismert varázslatok száma'} betelt (${max})`
      : '';
  };
  // a full spellbook: a spell found may be copied in for gold (50 GP a level); it does not raise the prepared limit
  const copyButton = (s: SpellDef) => {
    if (ready?.prep.mode !== 'book' || s.level === 0 || known.has(s.id) || !full(s) || (!dm && s.level > ready.maxLevel)) return null;
    const cost = fromCopper(s.level * BOOK_COPY_CP_PER_LEVEL);
    const purse = payCoins(draft.coins, cost);
    return (
      <button
        disabled={!purse}
        title={purse ? 'A varázskönyvbe másolod; az ára lekerül az erszényből' : 'Nincs elég pénzed'}
        onClick={() => purse && onChange({ spells: [...known, s.id], bookCopies: [...ready.copies, s.id], coins: purse })}
      >
        📜 Bemásolás ({coinText(cost)})
      </button>
    );
  };
  // the prepared list asked for: it takes effect at the next long rest. A sheet with no list yet takes its first one at once: until then its
  // spells count as prepared up to the limit (what the server keeps of them)
  const keeps = !!ready && ready.prep.mode !== 'known';
  // the sheet came without a list (a new hero, an old sheet): its first list is set here, the save takes it at once. Written into both fields:
  // if the server has a list by now after all, the same list waits for the long rest there
  const opened = useRef<{ id: string; first: boolean; level: number; learned: Set<string> } | null>(null);
  if (opened.current?.id !== draft.id)
    opened.current = { id: draft.id, first: !draft.prepared, level: draft.level ?? 1, learned: new Set(ready?.leveled ?? draft.spells ?? []) };
  const firstList = opened.current.first;
  const wish = !ready
    ? new Set<string>()
    : (ready.pending ?? (!draft.prepared && keeps ? new Set(ready.leveled.slice(0, ready.limits.spells ?? ready.leveled.length)) : ready.prepared));
  const room = (n: number) => ready?.limits.spells === undefined || n < ready.limits.spells;
  // a known caster (Bard, Sorcerer, Warlock ...) swaps a learned spell only on a level up (the Szintlépés window); the DM may any time
  const swapLocked = (s: SpellDef) =>
    (lockedSpell(s) && known.has(s.id)) ||
    (!dm && ready?.prep.mode === 'known' && s.level > 0 && (draft.level ?? 1) <= opened.current!.level && opened.current!.learned.has(s.id));
  const toggle = (s: SpellDef) => {
    if (full(s) || swapLocked(s)) return;
    if (known.has(s.id)) return onChange({ spells: [...known].filter((x) => x !== s.id) });
    // a new spell of a sheet with no list yet is prepared while there is room
    const prepare = keeps && firstList && s.level > 0 && room(wish.size);
    onChange({ spells: [...known, s.id], ...(prepare ? { prepared: [...wish, s.id], pendingPrepared: [...wish, s.id] } : {}) });
  };
  const togglePrepared = (id: string) => {
    if (!ready) return;
    const on = wish.has(id);
    if (!on && !room(wish.size)) return;
    const next = on ? [...wish].filter((x) => x !== id) : [...wish, id];
    onChange(firstList ? { prepared: next, pendingPrepared: next } : { pendingPrepared: next });
  };
  const approve = () => onChange({ prepared: [...wish], pendingPrepared: undefined });
  const added = !firstList && ready?.pending ? [...ready.pending].filter((id) => !ready.prepared.has(id)) : [];
  const dropped = !firstList && ready?.pending ? [...ready.prepared].filter((id) => !ready.pending!.has(id)) : [];
  const nameOf = (id: string) => (all ?? []).find((x) => x.id === id)?.name ?? id;
  /** The state of a spell: always ready (given), prepared, or not; the wish shows where it differs. */
  const state = (s: SpellDef): { cls: string; title: string; click?: () => void } => {
    const from = fixedBy.get(s.id) ?? pickedBy.get(s.id);
    if (from) return { cls: 'always', title: `Mindig előkészítve – ${from} adja${pickedBy.has(s.id) ? ' (ott választottad, ott cserélheted)' : ''}` };
    if (s.level === 0 || !ready) return { cls: 'on', title: s.level === 0 ? 'Trükk: mindig kész' : 'Felvett varázslat' };
    if (!keeps) return { cls: 'on', title: 'Ismert varázslat: mindig előkészítve' };
    const now = firstList ? wish.has(s.id) : ready.prepared.has(s.id);
    const wanted = wish.has(s.id);
    const title =
      now === wanted
        ? `${now ? 'Előkészítve' : 'Nincs előkészítve'} – kattints a cseréhez${firstList ? '' : ' (a következő hosszú pihenőnél lép életbe)'}`
        : wanted
          ? 'A következő hosszú pihenőnél előkészíted – kattints a visszavonáshoz'
          : 'A következő hosszú pihenőnél leveszed – kattints a visszavonáshoz';
    return { cls: `${wanted ? 'on' : 'off'}${now !== wanted ? ' pending' : ''}`, title, click: () => togglePrepared(s.id) };
  };
  const counters =
    ready &&
    [
      ready.limits.cantrips !== undefined && `Trükkök ${ready.cantrips.length}/${ready.limits.cantrips}`,
      ready.prep.mode === 'book' &&
        ready.limits.book !== undefined &&
        `Varázskönyv ${ready.leveled.length - ready.copies.length}/${ready.limits.book}${ready.copies.length ? ` +${ready.copies.length} másolt` : ''}`,
      ready.limits.spells !== undefined &&
        (keeps ? `Előkészítve ${wish.size}/${ready.limits.spells}` : `Ismert ${ready.leveled.length}/${ready.limits.spells}`),
    ].filter(Boolean);
  return (
    <>
      <h4>Varázslatok {counters && counters.length > 0 && <span className="muted small">({counters.join(' · ')})</span>}</h4>
      {(added.length > 0 || dropped.length > 0) && (
        <p className="small pending-prep">
          A következő hosszú pihenőnél: {added.length > 0 && <>előkészíted: {added.map(nameOf).join(', ')}</>}
          {added.length > 0 && dropped.length > 0 && '; '}
          {dropped.length > 0 && <>leveszed: {dropped.map(nameOf).join(', ')}</>}.{' '}
          {dm && (
            <button className="primary" onClick={approve}>
              ✔ Jóváhagyás most
            </button>
          )}
        </p>
      )}
      <div className="equip">
        {[...new Set(mine.map((s) => s.level))].map((l) => {
          const group = mine.filter((s) => s.level === l);
          return (
            <details key={l} className="spell-level" open>
              <summary>
                <b>{levelLabel(l)}</b> <span className="muted small">({group.length})</span>
              </summary>
              {group.map((s) => {
                const st = state(s);
                return (
                  <div key={s.id} className="equip-row">
                    <button
                      type="button"
                      className={`prep-state ${st.cls}`}
                      title={st.title}
                      aria-label={`${s.name}: ${st.title}`}
                      disabled={!st.click}
                      onClick={st.click}
                    />
                    <b className="grow">{s.name}</b>
                    <span className="muted small nowrap" title={s.castingText}>
                      {levelLabel(s.level)}
                      {s.concentration ? ' · konc.' : ''} · {castingShort(s.castingText)}
                    </span>
                    <button className="info-btn" title="Részletek" onClick={() => setDetail(detail === s.id ? null : s.id)}>
                      ⓘ
                    </button>
                    {!fixedBy.has(s.id) && !pickedBy.has(s.id) && (
                      <button
                        className="danger"
                        disabled={swapLocked(s)}
                        title={swapLocked(s) ? 'A lapon nem cserélhetsz: szintlépéskor teheted (a DM bármikor)' : 'Levétel a lapról'}
                        onClick={() => toggle(s)}
                      >
                        ✕
                      </button>
                    )}
                    {detail === s.id && (
                      <div className="equip-detail">
                        <SpellDetail spell={s} />
                      </div>
                    )}
                  </div>
                );
              })}
            </details>
          );
        })}
        {!mine.length && <p className="muted small">Még nincs felvett varázslat. A kasztolásnál csak a felvett varázslatokat használhatod.</p>}
        <GrantChoices draft={draft} catalog={catalog} onChange={onChange} locked={locked} />
        {noSpells && (
          <p className="muted small">
            A(z) {cls!.name} osztály nem használ varázslatot. A fajod, a featjeid és az alosztályod adta varázslatokat fent választhatod.
          </p>
        )}
        {!noSpells && (!locked || ready?.prep.mode !== 'known') && (
          <button onClick={() => setOpen(true)}>{locked && ready?.prep.mode === 'book' ? '📜 Bemásolás a varázskönyvbe…' : '✨ Varázslat felvétele…'}</button>
        )}
        {locked && (
          <p className="muted small">
            {ready?.prep.mode === 'list'
              ? 'Trükköt szintlépéskor tanulsz; a varázslatokat itt veszed fel és készíted elő.'
              : 'Új varázslatot és trükköt a Szintlépés ablakban tanulsz (a DM bármikor adhat).'}
          </p>
        )}
      </div>
      {open && (
        <SpellPickerModal
          spells={spells}
          title={`${cls?.spellcasting ? `Varázslatok: ${cls.name}` : 'Varázslatok'}${counters?.length ? ` (${counters.join(' · ')})` : ''}`}
          picked={known}
          blocked={full}
          extra={creating ? undefined : copyButton}
          onPick={toggle}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/**
 * The spells the race, the subclass and the feats let the hero choose (Magic Initiate, Fey Touched ...): how many of which are picked, and a
 * picker for each. `only` keeps the grants of some sources (the level-up window: the feat taken now).
 */
export function GrantChoices({
  draft,
  catalog,
  onChange,
  only,
  locked,
}: {
  draft: Character;
  catalog: Catalog;
  onChange: (p: Partial<Character>) => void;
  only?: (grantKey: string) => boolean;
  /** The sheet without a level up: the picks only show (the wizard, the level-up window and the DM choose them). */
  locked?: boolean;
}) {
  const all = useSpells(draft.rulesetId, draft.worldId);
  const grants = useMemo(() => (all ? spellGrants(draft, { ...catalog, spells: all }) : []), [draft, catalog, all]);
  const [choosing, setChoosing] = useState<{ key: string; label: string; choice: SpellChoice } | null>(null);
  const known = new Set(draft.spells ?? []);
  const picks = draft.spellPicks ?? {};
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
  const shown = grants.filter((g) => !only || only(g.key));
  return (
    <>
      {shown.flatMap((g) =>
        g.choices.map((c) => {
          const key = `${g.key}|${c.key}`;
          return (
            <p key={key} className="small">
              <b>{g.label}:</b> {choiceText(c)} – {(picks[key] ?? []).length}/{c.count} kiválasztva{' '}
              {locked ? (
                <span className="muted">(szintlépéskor vagy a DM választhat)</span>
              ) : c.oneList ? (
                <span className="muted">(előbb válaszd ki a feat osztályát: minden varázslata annak a listájáról jön)</span>
              ) : (
                <button onClick={() => setChoosing({ key, label: g.label, choice: c })}>Választás…</button>
              )}
            </p>
          );
        }),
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
