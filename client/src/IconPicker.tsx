import { useEffect, useMemo, useState } from 'react';
import { WOWHEAD_ICONS, type SpellIcon } from '@rpg/shared';
import { api, type IconPackInfo } from './api';
import { iconRefUrl } from './iconRef';

const SHOWN = 180;

/** Choose the icon of a spell: a Wowhead icon by name, or a picture of an installed icon pack. */
export function IconPicker({ value, onChange }: { value?: SpellIcon; onChange: (icon: SpellIcon | undefined) => void }) {
  const [packs, setPacks] = useState<IconPackInfo[] | null>(null);
  const [error, setError] = useState('');
  const [source, setSource] = useState(value?.pack ?? WOWHEAD_ICONS);
  const [find, setFind] = useState('');
  const [wow, setWow] = useState(value?.pack === WOWHEAD_ICONS ? value.name : '');
  useEffect(() => {
    api
      .iconPacks()
      .then((r) => setPacks(r.packs))
      .catch((e: Error) => setError(e.message));
  }, []);
  const pack = packs?.find((p) => p.id === source);
  const icons = useMemo(() => {
    const q = find.trim().toLowerCase();
    return pack ? pack.icons.filter((f) => !q || f.includes(q)) : [];
  }, [pack, find]);

  return (
    <div className="icon-picker">
      <div className="btn-row">
        {value ? (
          <img className="icon-current" src={iconRefUrl(value)} alt="" width={40} height={40} />
        ) : (
          <span className="muted small">Nincs választott ikon (az automatikus marad).</span>
        )}
        <label>
          Forrás
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value={WOWHEAD_ICONS}>Wowhead ikonok (név szerint)</option>
            {packs?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.icons.length})
              </option>
            ))}
          </select>
        </label>
        {value && <button onClick={() => onChange(undefined)}>Ikon törlése</button>}
      </div>
      {source === WOWHEAD_ICONS ? (
        <div className="btn-row">
          <label>
            Ikon neve
            <input
              placeholder="pl. spell_fire_fireball02"
              value={wow}
              onChange={(e) => setWow(e.target.value.trim().toLowerCase())}
              onBlur={() => wow && /^[a-z0-9_]{1,80}$/.test(wow) && onChange({ pack: WOWHEAD_ICONS, name: wow })}
              onKeyDown={(e) => e.key === 'Enter' && wow && /^[a-z0-9_]{1,80}$/.test(wow) && onChange({ pack: WOWHEAD_ICONS, name: wow })}
            />
          </label>
          <a href="https://www.wowhead.com/icons" target="_blank" rel="noreferrer">
            Wowhead ikonlista
          </a>
          <span className="muted small">Az ikon a Wowhead szerveréről töltődik be, a program nem tárolja.</span>
        </div>
      ) : pack ? (
        <>
          <p className="muted small">
            {pack.license}
            {pack.author ? ` · ${pack.author}` : ''}
            {pack.source ? ` · ${pack.source}` : ''}
          </p>
          <input placeholder="Keresés…" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Ikon keresése" />
          <div className="icon-grid">
            {icons.slice(0, SHOWN).map((f) => (
              <button
                key={f}
                className={value?.pack === pack.id && value.name === f ? 'primary' : ''}
                title={f}
                onClick={() => onChange({ pack: pack.id, name: f })}
              >
                <img src={iconRefUrl({ pack: pack.id, name: f })} alt={f} width={32} height={32} loading="lazy" />
              </button>
            ))}
          </div>
          {icons.length > SHOWN && <p className="muted small">{icons.length - SHOWN} további: szűkítsd a keresést.</p>}
          {!icons.length && <p className="muted small">Nincs találat.</p>}
        </>
      ) : (
        <p className="muted small">{packs ? 'Ez az ikon-csomag nincs telepítve.' : 'Betöltés…'}</p>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
