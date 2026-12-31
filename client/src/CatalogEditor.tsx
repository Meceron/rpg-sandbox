import { useEffect, useMemo, useState } from 'react';
import {
  ABILITIES,
  ENVIRONMENT_NAMES,
  editableSources,
  heroSources,
  ITEM_CATEGORIES,
  RARITIES,
  SIZE_NAMES,
  SPELL_SCHOOLS,
  type Ability,
  type BackgroundDef,
  type FeatDef,
  type ItemDef,
  type MonsterDef,
  type RaceDef,
  type SpellDef,
} from '@rpg/shared';
import { api, type EditableKind as Kind, type PicturedKind } from './api';
import { CatalogImage } from './CatalogImage';
import { ListField, NumField, TraitEditor } from './FormFields';
import { BackgroundForm, FeatForm, RaceForm, blankBackground, blankFeat, blankRace } from './HeroForms';
import { clearSpellCache } from './Spells';
import { blankSpell, SpellForm } from './SpellForm';

/** Change some fields of the entry being edited (items and monsters share the form plumbing). */
type Patch = (p: Record<string, unknown>) => void;
type Pictured = ItemDef | MonsterDef | SpellDef;
type Entry = Pictured | RaceDef | BackgroundDef | FeatDef;
const NEW_NAME: Record<Kind, string> = {
  items: 'Új tárgy',
  monsters: 'Új szörny',
  spells: 'Új varázslat',
  races: 'Új faj',
  backgrounds: 'Új háttér',
  feats: 'Új feat',
};
const pictured = (kind: Kind): kind is PicturedKind => kind === 'items' || kind === 'monsters' || kind === 'spells';
/** The short remark after a name in the list. */
const REMARK: Record<Kind, (e: never) => string> = {
  items: (e: ItemDef) => ITEM_CATEGORIES[e.category],
  monsters: (e: MonsterDef) => `CR ${e.cr}`,
  spells: (e: SpellDef) => `${e.level ? `${e.level}.` : 'trükk'} · ${SPELL_SCHOOLS[e.school] ?? e.school}`,
  races: (e: RaceDef) => e.source,
  backgrounds: (e: BackgroundDef) => e.source,
  feats: (e: FeatDef) => e.source,
};

const blankItem = (): ItemDef => ({
  id: '',
  name: '',
  source: 'WoW',
  category: 'gear',
  kind: 'item',
  rarity: '',
  dexCap: null,
  properties: [],
  mastery: [],
  text: '',
});
const blankMonster = (): MonsterDef => ({
  id: '',
  name: '',
  source: 'WoW',
  size: 'M',
  type: 'humanoid',
  cr: '1',
  crNum: 1,
  ac: 12,
  hp: 20,
  speed: 30,
  speedText: '30 ft.',
  abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  initBonus: 0,
  saves: [],
  skills: [],
  senses: [],
  languages: [],
  resist: [],
  immune: [],
  vulnerable: [],
  conditionImmune: [],
  traits: [],
  actions: [],
  bonus: [],
  reactions: [],
  legendary: [],
});

const BLANK: Record<Kind, () => Entry> = {
  items: blankItem,
  monsters: blankMonster,
  spells: blankSpell,
  races: blankRace,
  backgrounds: blankBackground,
  feats: blankFeat,
};

const ABILITY_NAMES: Record<Ability, string> = { str: 'ERŐ', dex: 'ÜGY', con: 'ÁLL', int: 'INT', wis: 'BÖL', cha: 'KAR' };

/** World editors' lists of items, monsters, spells, races, backgrounds and feats (all rulebooks): search, edit, create, delete, reset to the imported original. */
export function CatalogEditor({ kind }: { kind: Kind }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [edited, setEdited] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Entry | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');

  const sources = pictured(kind) ? editableSources() : heroSources();
  const picture = draft && pictured(kind) ? (draft as Pictured).image : undefined;

  const load = () =>
    api
      .worldEntries<Entry>(kind)
      .then((r) => {
        clearSpellCache(); // the sheets and the tables of this browser ask for the changed books again
        setEntries(r.entries);
        setEdited(r.edited);
      })
      .catch((e: Error) => setError(e.message));

  useEffect(() => {
    setEntries(null);
    setSelected(null);
    setDraft(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loaded again only when the edited kind or world changes
  }, [kind]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (entries ?? []).filter((e) => !q || e.name.toLowerCase().includes(q)).slice(0, 250);
  }, [entries, query]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pick = (e: Entry) => {
    setSelected(e.id);
    setDraft(structuredClone(e));
    setInfo('');
  };
  const create = () => {
    setSelected(null);
    const blank = BLANK[kind]();
    setDraft(sources.includes(blank.source) ? blank : { ...blank, source: sources[0] ?? blank.source });
    setInfo('');
  };
  const save = () =>
    run(async () => {
      if (!draft) return;
      const saved = await api.saveWorldEntry<Entry>(kind, draft, draft.id || undefined);
      await load();
      setSelected(saved.id);
      setDraft(structuredClone(saved));
      setInfo('Mentve.');
    });
  const upload = (file: File) =>
    run(async () => {
      if (!draft?.id || !pictured(kind)) return;
      const r = await api.uploadWorldImage(kind, draft.id, file);
      setDraft((d) => (d ? ({ ...d, image: r.image } as Entry) : d));
      await load();
      setInfo('A kép feltöltve.');
    });
  const removeImage = () =>
    run(async () => {
      if (!draft?.id || !pictured(kind)) return;
      await api.deleteWorldImage(kind, draft.id);
      setDraft((d) => {
        if (!d) return d;
        const { image: _drop, ...rest } = d as Pictured;
        return rest as Entry;
      });
      await load();
    });
  const remove = () =>
    run(async () => {
      if (
        !draft?.id ||
        !confirm(
          `Törlöd: ${draft.name}?${edited.includes(draft.id) ? '' : ' (Az importált bejegyzés elrejtődik, az „Eredeti visszaállítása” hozza vissza.)'}${pictured(kind) ? '' : ' A hősök, akik ezt választották, elveszítik.'}`,
        )
      )
        return;
      await api.deleteWorldEntry(kind, draft.id);
      setSelected(null);
      setDraft(null);
      await load();
    });
  const reset = () =>
    run(async () => {
      if (!draft?.id) return;
      const r = await api.resetWorldEntry(kind, draft.id);
      await load();
      if (r.restored) {
        const back = (await api.worldEntries<Entry>(kind)).entries.find((e) => e.id === draft.id);
        if (back) setDraft(structuredClone(back));
        setInfo('Az eredeti visszaállt.');
      } else {
        setSelected(null);
        setDraft(null);
      }
    });

  const patch: Patch = (p) => setDraft((d) => (d ? ({ ...d, ...p } as Entry) : d));

  return (
    <div className="modal-body">
      <div className="side-list">
        <div className="btn-row">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Keresés…" />
          <button className="primary" onClick={create} title={NEW_NAME[kind]}>
            +
          </button>
        </div>
        {entries === null && <p className="muted small">Betöltés…</p>}
        <ul className="list">
          {shown.map((e) => (
            <li key={e.id} className={`init-row ${e.id === selected ? 'sel' : ''}`} onClick={() => pick(e)}>
              {pictured(kind) && <CatalogImage file={(e as Pictured).image} size={24} />}
              <span className="grow ellipsis">{e.name}</span>
              {edited.includes(e.id) && (
                <span className="chip small" title="A szerkesztők módosították vagy készítették">
                  ✎
                </span>
              )}
              <span className="muted small">{REMARK[kind](e as never)}</span>
            </li>
          ))}
        </ul>
        {entries && shown.length === 250 && <p className="muted small">Az első 250 találat látszik, szűkíts a kereséssel.</p>}
      </div>

      <div className="editor-pane">
        {error && <p className="error">{error}</p>}
        {!draft && <p className="muted">Válassz egy bejegyzést a listából, vagy készíts újat a + gombbal.</p>}
        {draft && (
          <div className="map-editor">
            <div className="row">
              <label className="grow">
                Neve
                <input value={draft.name} onChange={(e) => patch({ name: e.target.value })} />
              </label>
              {!draft.id ? (
                <label>
                  Szabálykönyv
                  <select value={draft.source} onChange={(e) => patch({ source: e.target.value })}>
                    {sources.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <span className="chip">{draft.source}</span>
              )}
            </div>
            {pictured(kind) && (
              <div className="btn-row image-row">
                {picture ? <CatalogImage file={picture} size={96} className="big" /> : <span className="muted small">Nincs kép.</span>}
                {draft.id ? (
                  <>
                    <label className="primary-btn small-btn">
                      {picture ? 'Kép cseréje' : 'Kép feltöltése'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/gif,image/webp"
                        hidden
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void upload(f);
                        }}
                      />
                    </label>
                    {picture && (
                      <button disabled={busy} onClick={removeImage}>
                        Kép törlése
                      </button>
                    )}
                    <span className="muted small">PNG / JPG / GIF / WebP, legfeljebb 2 MB.</span>
                  </>
                ) : (
                  <span className="muted small">A képet az első mentés után töltheted fel.</span>
                )}
              </div>
            )}
            {kind === 'items' ? (
              <ItemForm d={draft as ItemDef} patch={patch} />
            ) : kind === 'spells' ? (
              <SpellForm d={draft as SpellDef} patch={patch} />
            ) : kind === 'monsters' ? (
              <MonsterForm d={draft as MonsterDef} patch={patch} />
            ) : kind === 'races' ? (
              <RaceForm d={draft as RaceDef} patch={patch} />
            ) : kind === 'backgrounds' ? (
              <BackgroundForm d={draft as BackgroundDef} patch={patch} />
            ) : (
              <FeatForm d={draft as FeatDef} patch={patch} />
            )}
            <div className="btn-row">
              <button className="primary" disabled={busy || !draft.name.trim()} onClick={save}>
                {draft.id ? 'Mentés' : 'Létrehozás'}
              </button>
              {draft.id && (
                <button className="danger" disabled={busy} onClick={remove}>
                  Törlés
                </button>
              )}
              {draft.id && edited.includes(draft.id) && (
                <button disabled={busy} onClick={reset} title="Elveti a módosításokat (egy saját bejegyzést töröl)">
                  Eredeti visszaállítása
                </button>
              )}
              {info && <span className="muted small">{info}</span>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ItemForm({ d, patch }: { d: ItemDef; patch: Patch }) {
  const armor = d.kind === 'armor' || d.kind === 'shield';
  return (
    <>
      <div className="row">
        <label>
          Kategória
          <select value={d.category} onChange={(e) => patch({ category: e.target.value as ItemDef['category'] })}>
            {Object.entries(ITEM_CATEGORIES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          A lapon
          <select value={d.kind} onChange={(e) => patch({ kind: e.target.value as ItemDef['kind'] })}>
            <option value="item">sima tárgy</option>
            <option value="armor">páncél (alap AC)</option>
            <option value="shield">pajzs (AC bónusz)</option>
          </select>
        </label>
        <label>
          Ritkaság
          <select value={d.rarity} onChange={(e) => patch({ rarity: e.target.value })}>
            {RARITIES.map((r) => (
              <option key={r} value={r}>
                {r || 'hétköznapi'}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row">
        <NumField label="Súly (lb)" value={d.weight} min={0} onChange={(n) => patch({ weight: n })} />
        <NumField label="Ár (rézben)" value={d.valueCp} min={0} width={110} onChange={(n) => patch({ valueCp: n })} />
        {armor && <NumField label={d.kind === 'shield' ? 'AC bónusz' : 'Alap AC'} value={d.ac} min={0} max={40} onChange={(n) => patch({ ac: n })} />}
        {d.kind === 'armor' && (
          <>
            <NumField
              label="Ügyesség korlát (üres = nincs)"
              value={d.dexCap ?? undefined}
              min={0}
              max={10}
              width={110}
              onChange={(n) => patch({ dexCap: n ?? null })}
            />
            <NumField label="Min. Erő" value={d.strength} min={0} max={30} onChange={(n) => patch({ strength: n })} />
          </>
        )}
      </div>
      <div className="row">
        <label className="grow">
          Sebzés
          <input value={d.damage ?? ''} placeholder="1d8 slashing" onChange={(e) => patch({ damage: e.target.value })} />
        </label>
        <label className="grow">
          Bónusz
          <input value={d.bonus ?? ''} placeholder="+1 attack/damage" onChange={(e) => patch({ bonus: e.target.value })} />
        </label>
        <label className="grow">
          Összhang (attunement)
          <input value={d.attune ?? ''} placeholder="üres = nem kell" onChange={(e) => patch({ attune: e.target.value })} />
        </label>
      </div>
      <ListField label="Tulajdonságok (vesszővel)" value={d.properties} onChange={(v) => patch({ properties: v })} />
      <ListField label="Mesteri képesség (mastery)" value={d.mastery} onChange={(v) => patch({ mastery: v })} />
      <label>
        Leírás
        <textarea rows={6} value={d.text} onChange={(e) => patch({ text: e.target.value })} />
      </label>
    </>
  );
}

function MonsterForm({ d, patch }: { d: MonsterDef; patch: Patch }) {
  return (
    <>
      <div className="row">
        <label>
          Méret
          <select value={d.size} onChange={(e) => patch({ size: e.target.value })}>
            {Object.entries(SIZE_NAMES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Típus
          <input style={{ width: 120 }} value={d.type} onChange={(e) => patch({ type: e.target.value })} />
        </label>
        <label>
          CR
          <input style={{ width: 60 }} value={d.cr} onChange={(e) => patch({ cr: e.target.value })} />
        </label>
        <NumField label="AC" value={d.ac} min={0} max={40} width={70} onChange={(n) => patch({ ac: n ?? 10 })} />
        <label>
          AC megjegyzés
          <input style={{ width: 130 }} value={d.acNote ?? ''} onChange={(e) => patch({ acNote: e.target.value })} />
        </label>
        <NumField label="HP" value={d.hp} min={1} max={9999} width={80} onChange={(n) => patch({ hp: n ?? 1 })} />
        <label>
          HP képlet
          <input style={{ width: 120 }} value={d.hpFormula ?? ''} placeholder="2d8 + 2" onChange={(e) => patch({ hpFormula: e.target.value })} />
        </label>
      </div>
      <div className="row">
        <NumField label="Sebesség (láb)" value={d.speed} min={0} max={400} onChange={(n) => patch({ speed: n ?? 0 })} />
        <label className="grow">
          Mozgás szövege
          <input value={d.speedText} onChange={(e) => patch({ speedText: e.target.value })} />
        </label>
        <NumField label="Kezdeményezés" value={d.initBonus} min={-10} max={30} width={80} onChange={(n) => patch({ initBonus: n ?? 0 })} />
      </div>
      <div className="row">
        {ABILITIES.map((a) => (
          <NumField
            key={a}
            label={ABILITY_NAMES[a]}
            value={d.abilities[a]}
            min={1}
            max={30}
            width={60}
            onChange={(n) => patch({ abilities: { ...d.abilities, [a]: n ?? 10 } })}
          />
        ))}
      </div>
      <ListField label="Mentők (vesszővel)" value={d.saves} onChange={(v) => patch({ saves: v })} />
      <ListField label="Képzettségek" value={d.skills} onChange={(v) => patch({ skills: v })} />
      <ListField label="Érzékek" value={d.senses} onChange={(v) => patch({ senses: v })} />
      <ListField label="Nyelvek" value={d.languages} onChange={(v) => patch({ languages: v })} />
      <div>
        <span className="muted small">Hol él? (ha üres, a nevéből és a típusából derül ki)</span>
        <div className="btn-row">
          {Object.entries(ENVIRONMENT_NAMES).map(([id, name]) => {
            const at = d.environment ?? [];
            const on = at.includes(id);
            return (
              <button
                key={id}
                type="button"
                className={`chip ${on ? 'on' : ''}`}
                aria-pressed={on}
                onClick={() => patch({ environment: on ? at.filter((x) => x !== id) : [...at, id] })}
              >
                {name}
              </button>
            );
          })}
        </div>
      </div>
      <ListField label="Ellenállás" value={d.resist} onChange={(v) => patch({ resist: v })} />
      <ListField label="Immunitás" value={d.immune} onChange={(v) => patch({ immune: v })} />
      <ListField label="Sebezhetőség" value={d.vulnerable} onChange={(v) => patch({ vulnerable: v })} />
      <ListField label="Állapot-immunitás" value={d.conditionImmune} onChange={(v) => patch({ conditionImmune: v })} />
      <TraitEditor label="Különleges tulajdonságok" value={d.traits} onChange={(v) => patch({ traits: v })} />
      <TraitEditor label="Akciók" value={d.actions} onChange={(v) => patch({ actions: v })} />
      <TraitEditor label="Bónusz akciók" value={d.bonus} onChange={(v) => patch({ bonus: v })} />
      <TraitEditor label="Reakciók" value={d.reactions} onChange={(v) => patch({ reactions: v })} />
      <TraitEditor label="Legendás akciók" value={d.legendary} onChange={(v) => patch({ legendary: v })} />
    </>
  );
}
