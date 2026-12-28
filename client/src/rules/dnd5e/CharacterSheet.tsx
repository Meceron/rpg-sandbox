import { useMemo, useState } from 'react';
import { canLevelUp, deriveStats } from '@rpg/shared';
import { SpellBook } from '../../Spells';
import { History } from '../../History';
import type { SheetProps } from '..';
import { LevelUpModal } from './LevelUp';
import { SheetEdit } from './SheetEdit';
import { SheetHero } from './SheetHero';

const TABS = [
  ['hero', 'Karakter'],
  ['spells', 'Varázskönyv'],
  ['features', 'Képességek'],
  ['story', 'Történet'],
  ['edit', 'Szerkesztés'],
] as const;
type Tab = (typeof TABS)[number][0];

/** The character sheet (shared by the account's character library and the in-adventure sheet): the hero first, the rest on the tabs below. */
export function CharacterSheet({ draft, saved, catalog, items, onChange, onCommit, onPortrait, onFigure, dm, view, actions, purse }: SheetProps) {
  const [tab, setTab] = useState<Tab>('hero');
  // the features are folded; "all open / all closed" sets them together (a new key makes each entry start again from it)
  const [featuresOpen, setFeaturesOpen] = useState({ open: false, gen: 0 });
  const d = useMemo(() => deriveStats(draft, catalog), [draft, catalog]);
  const [levelling, setLevelling] = useState(false);
  const [levelled, setLevelled] = useState<string | null>(null);

  // every page stays in place while another is open: the spell book keeps what the sheet was opened with
  return (
    <div className="cs">
      <div className="cs-page" hidden={tab !== 'hero'}>
        <SheetHero key={draft.id} draft={draft} d={d} items={items} onChange={onChange} onFigure={onFigure} dm={dm} view={view} purse={purse} />
      </div>
      <div className="cs-page" hidden={tab !== 'spells'}>
        <SpellBook draft={draft} onChange={onChange} catalog={catalog} dm={dm} />
      </div>
      <div className="cs-page" hidden={tab !== 'features'}>
        <div className="features-head">
          <h4>Képességek és tulajdonságok</h4>
          {d.features.length > 0 && (
            <span className="btn-row">
              <button className="small" onClick={() => setFeaturesOpen((s) => ({ open: true, gen: s.gen + 1 }))}>
                ▾ Mind kinyit
              </button>
              <button className="small" onClick={() => setFeaturesOpen((s) => ({ open: false, gen: s.gen + 1 }))}>
                ▸ Mind becsuk
              </button>
            </span>
          )}
        </div>
        {d.features.length ? (
          <ul className="features">
            {d.features.map((f, i) => (
              <li key={`${i}-${featuresOpen.gen}`}>
                <details open={featuresOpen.open}>
                  <summary>
                    <b>{f.name}</b>{' '}
                    <span className="muted small">
                      {f.source}
                      {f.level ? ` · ${f.level}. szint` : ''}
                    </span>
                  </summary>
                  {f.text ? <div className="small">{f.text}</div> : <div className="muted small">Nincs leírása.</div>}
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Válassz fajt és osztályt, és itt megjelennek a tulajdonságaik.</p>
        )}
      </div>
      <div className="cs-page" hidden={tab !== 'story'}>
        <h4>Előtörténet</h4>
        <textarea aria-label="Előtörténet" rows={9} maxLength={4000} value={draft.backstory ?? ''} onChange={(e) => onChange({ backstory: e.target.value })} />
        <h4>Jegyzetek</h4>
        <textarea
          aria-label="Jegyzetek"
          rows={7}
          value={draft.notes}
          onChange={(e) => onChange({ notes: e.target.value })}
          placeholder="Célok, kapcsolatok, emlékeztetők…"
        />
        <History entries={draft.history} />
      </div>
      <div className="cs-page" hidden={tab !== 'edit'}>
        <SheetEdit draft={draft} saved={saved} catalog={catalog} items={items} d={d} onChange={onChange} onPortrait={onPortrait} dm={dm} />
      </div>

      <div className="cs-foot">
        <nav aria-label="A karakterlap részei">
          {TABS.map(([id, name]) => (
            <button key={id} className={tab === id ? 'primary' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
              {name}
            </button>
          ))}
          {canLevelUp(draft) && (
            <button
              className="cs-levelup"
              disabled={!draft.classId}
              title={draft.classId ? 'Végigvezet a következő szinten' : 'Előbb válassz osztályt a Szerkesztés lapon'}
              onClick={() => setLevelling(true)}
            >
              Szintlépés
            </button>
          )}
        </nav>
        {levelled === draft.id && <span className="chip on">Szintet léptél – mentsd el a lapot.</span>}
        {actions && <div className="cs-actions">{actions}</div>}
      </div>
      {levelling && (
        <LevelUpModal
          draft={draft}
          catalog={catalog}
          onApply={(p) => {
            // saved at once where the sheet can be saved; else it waits for the save button
            if (onCommit) onCommit(p);
            else {
              onChange(p);
              setLevelled(draft.id);
            }
          }}
          onClose={() => setLevelling(false)}
        />
      )}
    </div>
  );
}
