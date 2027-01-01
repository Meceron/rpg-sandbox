import { useEffect, useState } from 'react';
import { acOf, catalogImageUrl, getRuleset, portraitUrl, raceLabel, speedOf, systemLine, type Catalog, type RoomView, type TokenView } from '@rpg/shared';
import { api } from './api';
import { useImageKey } from './imageKey';
import { rulesUiFor } from './rules';

/** A creature's round picture: the hero's portrait or the monster's picture from the bestiary, else its initials on its colour. */
export function TokenFace({ token, size }: { token: TokenView; size: number }) {
  const imageKey = useImageKey();
  const [broken, setBroken] = useState<string | null>(null);
  const url = token.portrait ? portraitUrl(token.portrait, imageKey) : token.monsterImage ? catalogImageUrl(token.monsterImage, imageKey) : null;
  return (
    <span className={`face ${token.kind}`} style={{ width: size, height: size, fontSize: size * 0.36, background: token.color }}>
      {url && url !== broken ? (
        <img src={url} alt="" draggable={false} onError={() => setBroken(url)} />
      ) : (
        Array.from(token.name.trim()).slice(0, 2).join('').toUpperCase()
      )}
    </span>
  );
}

/** Hit points as a bar with the numbers on it (in words when the viewer may not know the numbers). */
export function HpBar({ token }: { token: TokenView }) {
  const known = token.hp !== undefined && !!token.maxHp;
  const pct = known ? Math.max(0, Math.min(1, token.hp! / token.maxHp!)) : token.down ? 0 : token.bloodied ? 0.5 : 1;
  return (
    <span className={`hp-bar ${token.kind} ${pct <= 0.25 ? 'low' : ''}`}>
      <span className="fill" style={{ width: `${pct * 100}%` }} />
      <b>
        {known ? `${token.hp} / ${token.maxHp}${token.tempHp ? ` +${token.tempHp}` : ''}` : token.down ? 'Földön' : token.bloodied ? 'Megsebesült' : 'Talpon'}
      </b>
    </span>
  );
}

/** The party at the left edge of the map, every hero with its hit points and conditions; a click selects it. */
export function PartyFrames({
  view,
  selectedId,
  onSelect,
  without,
}: {
  view: RoomView;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** The token that has a frame of its own (a player's hero). */
  without?: string;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => {
    api
      .catalog(view.rulesetId, view.worldId)
      .then(setCatalog)
      .catch(() => setCatalog(null));
  }, [view.rulesetId, view.worldId]);

  const isDm = view.you.role === 'dm';
  const { tokens, combat } = view.battle;
  const heroes = tokens.filter((t) => t.kind === 'pc' && !t.summon && t.id !== without); // a summon is no hero of the party
  const { conditions, system } = getRuleset(view.rulesetId); // a system described as data has no AC
  const Effects = rulesUiFor(view.rulesetId).TokenEffects; // the buffs on a hero (Bless, Elemental Weapon ...), short

  return (
    <ul className="party-frames" aria-label="Csapat">
      {heroes.map((t) => {
        const sheet = view.characters.find((c) => c.id === t.characterId);
        const owner = view.players.find((p) => p.id === t.ownerId);
        const race = catalog && sheet ? raceLabel(sheet, catalog) : undefined;
        const cls = catalog?.classes.find((k) => k.id === sheet?.classId)?.name;
        const about = [
          // (a player gets only their own sheets, so nothing is said of the others')
          (sheet && systemLine(sheet)) ??
            ([race, cls, sheet ? `${sheet.level}. szint` : null].filter(Boolean).join(', ') || (isDm ? 'karakterlap nélkül' : t.name)),
          `${system ? '' : `AC ${acOf(t) ?? '?'}, `}sebesség ${speedOf(t)} láb`,
          owner ? `${owner.name} játssza (${owner.online ? 'itt van' : 'nincs itt'})` : 'nincs játékosa',
        ].join('\n');
        const states = conditions.filter((c) => t.conditions.includes(c.id));
        return (
          <li key={t.id}>
            <button
              className={`party-card ${selectedId === t.id ? 'sel' : ''} ${combat.active && combat.turnTokenId === t.id ? 'turn' : ''} ${t.down ? 'down' : ''}`}
              title={about}
              onClick={() => onSelect(t.id === selectedId ? null : t.id)}
            >
              <TokenFace token={t} size={48} />
              <span className="party-info">
                <span className="party-name">
                  <b className="ellipsis">{t.name}</b>
                  {owner && <span className={`status-dot ${owner.online ? 'on' : 'off'}`} />}
                  {t.heroicInspiration && <span aria-label="Hősi ihlet">✨</span>}
                  {t.resourceful && <span aria-label="Resourceful-pont">🌟</span>}
                </span>
                <HpBar token={t} />
                {states.length > 0 && <span className="party-conds">{states.map((c) => `${c.icon ?? ''} ${c.name}`.trim()).join(', ')}</span>}
                {Effects && <Effects view={view} token={t} compact />}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
