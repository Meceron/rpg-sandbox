import { useEffect, useState } from 'react';
import type { ClientMsg, FeatureView, RoomView, TokenView, WildForm } from '@rpg/shared';

import { api } from '../../api';
import { featureBlock, type FeatureState } from './featureBlock';

/**
 * Wild Shape in the feature list: the beasts the druid may turn into now, turning back, and the healing of the 2014 Circle of the Moon.
 */
export function WildShapeControls({
  view,
  send,
  token,
  feature,
  state,
}: {
  view: RoomView;
  send: (m: ClientMsg) => void;
  token: TokenView;
  feature: FeatureView;
  state: FeatureState;
}) {
  const [forms, setForms] = useState<WildForm[]>([]);
  const [formId, setFormId] = useState('');
  const [slot, setSlot] = useState(0);
  const level = token.hitDice?.max ?? 0;
  // the list depends on the level and on the bestiary, not on what happens on the map
  useEffect(() => {
    let live = true;
    api
      .wildForms(view.code, token.id)
      .then((list) => live && setForms(list))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [view.code, token.id, level]);

  const run = (extra: Record<string, unknown>) => send({ type: 'rule', action: 'feature', payload: { id: token.id, key: feature.key, ...extra } });
  const old = feature.key === 'wild-shape-2014';
  const form = forms.find((f) => f.id === formId);
  const blocked =
    featureBlock({ ...feature, active: false }, state) ||
    (form && feature.left !== null && feature.left < form.cost ? `${form.cost} használat kell hozzá.` : '');
  // turning back and healing take a bonus action, but no use of the feature
  const bonusBlocked = featureBlock({ ...feature, active: false, cost: 'bonus', left: null }, state);
  const slotsMax = token.slotsMax ?? [];
  const free = slotsMax.map((n, i) => (n - (token.slotsUsed?.[i] ?? 0) > 0 ? i + 1 : 0)).filter(Boolean);
  const healSlot = free.includes(slot) ? slot : (free[0] ?? 0);
  const heals = token.wild?.moon && token.wild.edition === '2014';

  return (
    <>
      {token.wild && (
        <div className="btn-row">
          <span className="grow small">
            🐾 Alakban: <b>{token.wild.name}</b>
          </span>
          <button disabled={!!bonusBlocked} title={bonusBlocked || 'Bónusz cselekvés'} onClick={() => run({ mode: 'revert' })}>
            Visszaalakulás
          </button>
        </div>
      )}
      {heals && (
        <div className="btn-row">
          <select value={healSlot} aria-label="Melyik varázshellyel gyógyulsz?" onChange={(e) => setSlot(Number(e.target.value))}>
            {!free.length && <option value={0}>Nincs szabad helyed</option>}
            {free.map((lv) => (
              <option key={lv} value={lv}>
                {lv}. szint ({lv}d8)
              </option>
            ))}
          </select>
          <button disabled={!!bonusBlocked || !healSlot} title={bonusBlocked || 'Bónusz cselekvés'} onClick={() => run({ mode: 'heal', slot: healSlot })}>
            💚 Gyógyulás
          </button>
        </div>
      )}
      <div className="btn-row">
        <select value={formId} aria-label="Melyik alakot veszed fel?" onChange={(e) => setFormId(e.target.value)}>
          <option value="">{forms.length ? 'Milyen alak?' : 'Nincs választható lény a bestiaryban'}</option>
          {forms.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name} · CR {f.cr}
              {old ? ` · ${f.hp} HP` : ''} · VÉ {f.ac} · {f.speedText}
              {f.cost > 1 ? ` · ${f.cost} használat` : ''}
            </option>
          ))}
        </select>
        <button disabled={!formId || !form || !!blocked} title={blocked || feature.summary} onClick={() => run({ formId })}>
          🐾 Átalakulás
        </button>
      </div>
      {blocked && <p className="muted small">{blocked}</p>}
    </>
  );
}
