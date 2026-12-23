import { useEffect, useState } from 'react';
import { getRuleset, initiativeOrder, raceLabel, speedOf, acOf, systemLine, type Catalog, type ClientMsg, type RoomView, type TokenView } from '@rpg/shared';
import { api } from './api';
import { Avatar } from './Portrait';
import { rulesUiFor } from './rules';

type Send = (m: ClientMsg) => void;

/** DM: the party at a glance on the left - every player character with its player, class, HP and conditions. */
export function PartyPanel({
  view,
  send,
  selectedId,
  onSelect,
}: {
  view: RoomView;
  send: Send;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => {
    api
      .catalog(view.rulesetId, view.worldId)
      .then(setCatalog)
      .catch(() => setCatalog(null));
  }, [view.rulesetId, view.worldId]);

  const { tokens, combat } = view.battle;
  const heroes = tokens.filter((t) => t.kind === 'pc' && !t.summon); // a summon is no hero of the party
  const turnOrder = initiativeOrder([...tokens]);
  const player = (id: string | null) => view.players.find((p) => p.id === id);
  const sheetOf = (t: TokenView) => view.characters.find((c) => c.id === t.characterId);
  const offMap = view.characters.filter((c) => !tokens.some((t) => t.characterId === c.id));
  const conditions = getRuleset(view.rulesetId).conditions;
  const conditionName = (id: string) => conditions.find((c) => c.id === id)?.name ?? id;
  const system = getRuleset(view.rulesetId).system; // a system described as data has no AC
  const Effects = rulesUiFor(view.rulesetId).TokenEffects; // the buffs on a hero (Bless, Elemental Weapon ...), short

  return (
    <>
      <section className="panel">
        <h3>Csapat</h3>
        {!heroes.length && <p className="muted small">Még nincs játékos karakter a pályán.</p>}
        <ul className="party-list">
          {heroes.map((t) => {
            const sheet = sheetOf(t);
            const owner = player(t.ownerId);
            const race = catalog && sheet ? raceLabel(sheet, catalog) : undefined;
            const cls = catalog?.classes.find((k) => k.id === sheet?.classId)?.name;
            const pct = t.hp !== undefined && t.maxHp ? Math.max(0, Math.min(1, t.hp / t.maxHp)) : 1;
            const turn = combat.active && combat.turnTokenId === t.id;
            const initIdx = turnOrder.findIndex((x) => x.id === t.id);
            return (
              <li
                key={t.id}
                className={`party-card ${selectedId === t.id ? 'sel' : ''} ${turn ? 'turn' : ''} ${t.down ? 'down' : ''}`}
                onClick={() => onSelect(t.id === selectedId ? null : t.id)}
              >
                <div className="party-head">
                  {t.portrait ? <Avatar file={t.portrait} name={t.name} size={28} /> : <span className="dot" style={{ background: t.color }} />}
                  <b className="grow ellipsis">{t.name}</b>
                  {t.heroicInspiration && (
                    <span title="Hősi ihlet" aria-label="Hősi ihlet">
                      ✨
                    </span>
                  )}
                  {t.resourceful && (
                    <span title="Resourceful-pont" aria-label="Resourceful-pont">
                      🌟
                    </span>
                  )}
                  {turn && <span className="chip small">köre</span>}
                  {initIdx >= 0 && !turn && <span className="muted small">#{initIdx + 1}</span>}
                </div>
                <div className="muted small ellipsis">
                  {(sheet && systemLine(sheet)) ?? ([race, cls, sheet ? `${sheet.level}. szint` : null].filter(Boolean).join(' · ') || 'karakterlap nélkül')}
                </div>
                <div className="muted small">
                  <span className={`status-dot ${owner?.online ? 'on' : 'off'}`} /> {owner?.name ?? 'nincs játékos'}
                </div>
                <div className="hpbar" title={t.hp !== undefined ? `${t.hp} / ${t.maxHp} HP` : ''}>
                  <span style={{ width: `${pct * 100}%`, background: pct > 0.5 ? '#5cb85c' : pct > 0.25 ? '#e6a23c' : '#e0524d' }} />
                </div>
                <div className="party-stats small">
                  <span>
                    ❤ {t.hp ?? '?'}/{t.maxHp ?? '?'}
                  </span>
                  {!system && <span>🛡 {acOf(t) ?? '?'}</span>}
                  <span>👟 {speedOf(t)} láb</span>
                </div>
                {t.conditions.length > 0 && <div className="small party-conds">{t.conditions.map(conditionName).join(', ')}</div>}
                {Effects && <Effects view={view} token={t} compact />}
              </li>
            );
          })}
        </ul>
      </section>
      {offMap.length > 0 && (
        <section className="panel">
          <h3>Nincs a pályán</h3>
          <ul className="party-list">
            {offMap.map((c) => (
              <li key={c.id} className="party-card off">
                <div className="party-head">
                  <b className="grow ellipsis">{c.name}</b>
                  <button className="btn-mini" title="Token a pályára" onClick={() => send({ type: 'spawnCharacter', id: c.id })}>
                    + pályára
                  </button>
                </div>
                <div className="muted small">{player(c.ownerId)?.name ?? ''}</div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
