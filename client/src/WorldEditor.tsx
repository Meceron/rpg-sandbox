// The world editor, a screen of its own: which world is edited and its parts at the top, under them the maps (WorldMaps.tsx), the books and
// the shared catalogs.
import { useState } from 'react';
import { modules } from '@rpg/shared';
import { setEditorWorld, type AuthState, type EditableKind } from './api';
import { CatalogEditor } from './CatalogEditor';
import { Icon, type IconName } from './icons';
import { NewWorldDialog } from './NewWorldDialog';
import { PacksTab } from './PacksTab';
import { TopBar } from './TopBar';
import { SystemsTab } from './systems/SystemsTab';
import { WorldMaps } from './WorldMaps';
import { WorldRulesTab } from './WorldRulesTab';

type Tab = 'maps' | 'system' | 'rules' | 'hero' | 'items' | 'monsters' | 'spells' | 'packs';
const TABS: [Tab, string, IconName][] = [
  ['maps', 'Térképek', 'map'],
  ['system', 'Szabályrendszer', 'd20'],
  ['rules', 'Könyvek', 'book'],
  ['items', 'Tárgyak', 'sack'],
  ['monsters', 'Bestiary', 'claw'],
  ['spells', 'Varázslatok', 'star'],
  ['hero', 'Faj, háttér, feat', 'play'],
  ['packs', 'Csomagok', 'chest'],
];

export function WorldEditor({ auth, onClose, onLoggedOut }: { auth: AuthState; onClose: () => void; onLoggedOut: () => void }) {
  const [tab, setTab] = useState<Tab>('maps');
  const [, setModulesVersion] = useState(0); // a pack was installed or removed: the lists below are read again
  // the maps belong to a world (a module): with several worlds the editor picks which atlas it works on
  const worlds = modules.list('world');
  const [chosen, setWorld] = useState('azeroth');
  const world = worlds.some((x) => x.id === chosen) ? chosen : (worlds.find((x) => x.id === 'azeroth')?.id ?? worlds[0]?.id ?? 'azeroth'); // the chosen world may have been removed
  setEditorWorld(world);
  const [creating, setCreating] = useState<{ rules?: string } | null>(null);
  return (
    <div className="world-editor">
      <TopBar
        left={
          <>
            <button onClick={onClose} title="Vissza a főoldalra">
              <Icon name="door" /> Vissza
            </button>
            <select value={world} onChange={(e) => setWorld(e.target.value)} title="Melyik világot szerkeszted (térképek és szabálykönyvek)">
              {worlds.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <button onClick={() => setCreating({})} title="Új, üres világ: saját térképekkel és szabálykönyvekkel">
              <Icon name="plus" /> Új világ
            </button>
          </>
        }
        title={
          <nav className="editor-tabs" aria-label="A világszerkesztő részei">
            {TABS.map(([id, label, icon]) => (
              <button key={id} aria-pressed={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
                <Icon name={icon} size={17} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        }
      />
      {creating && (
        <NewWorldDialog
          rules={creating.rules}
          onClose={() => setCreating(null)}
          onCreated={(id) => {
            setCreating(null);
            setModulesVersion((v) => v + 1);
            setWorld(id);
            setTab('rules'); // what it is made of comes next
          }}
        />
      )}
      {tab === 'maps' && <WorldMaps key={world} auth={auth} onLeave={onClose} onLoggedOut={onLoggedOut} />}
      {tab === 'system' && <SystemsTab onChanged={() => setModulesVersion((v) => v + 1)} onNewWorld={(rules) => setCreating({ rules })} />}
      {tab === 'rules' && <WorldRulesTab key={world} worldId={world} onChanged={() => setModulesVersion((v) => v + 1)} />}
      {tab === 'items' && <CatalogEditor kind="items" />}
      {tab === 'monsters' && <CatalogEditor kind="monsters" />}
      {tab === 'spells' && <CatalogEditor kind="spells" />}
      {tab === 'hero' && <HeroTab />}
      {tab === 'packs' && <PacksTab onChanged={() => setModulesVersion((v) => v + 1)} />}
    </div>
  );
}

const HERO_KINDS: [EditableKind, string][] = [
  ['races', 'Fajok'],
  ['backgrounds', 'Hátterek'],
  ['feats', 'Feat-ek'],
];

/** What a hero is made of, written by the editors: races, backgrounds and feats (the spells have their own tab). */
function HeroTab() {
  const [kind, setKind] = useState<EditableKind>('races');
  return (
    <>
      <div className="btn-row sub-tabs" role="tablist">
        {HERO_KINDS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'primary' : ''} onClick={() => setKind(k)}>
            {label}
          </button>
        ))}
      </div>
      <CatalogEditor key={kind} kind={kind} />
    </>
  );
}
