import { useState } from 'react';
import {
  ABILITIES,
  ABILITY_NAMES,
  MENTAL,
  fmtMod,
  keptChoices,
  offered,
  raceAsksCastAbility,
  raceOf,
  type Ability,
  type Catalog,
  type Character,
  type Derived,
  type ItemDef,
} from '@rpg/shared';
import { PortraitEditor } from '../../Portrait';
import { BackgroundField, FeatField } from './BackgroundFields';
import { LanguageField } from './LanguageField';
import { MasteryField } from './MasteryField';
import { Num } from './Num';
import { OptionsField } from './OptionsField';
import { OrderField } from './OrderField';
import { SubclassField } from './SubclassField';

const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

/** Where a skill the hero did not tick comes from: the background, or a feat whose picks hold it (those are changed at the feat). */
export function skillSource(draft: Character, catalog: Catalog, skill: string): { name: string; feat: boolean } | undefined {
  const background = catalog.backgrounds?.find((b) => b.id === draft.backgroundId);
  if (background?.skills.includes(skill)) return { name: background.name, feat: false };
  const featId = Object.entries(draft.featChoices ?? {}).find(([, c]) => c.skills?.includes(skill))?.[0];
  if (featId) return { name: catalog.feats?.find((f) => f.id === featId)?.name ?? 'Feat', feat: true };
  return undefined;
}

/** The sheet's "Szerkesztés" page: what the hero is made of (picture, race, class, choices, base scores, bonuses, skills, feats). */
export function SheetEdit({
  draft,
  saved,
  catalog,
  items,
  d,
  onChange: patch,
  onPortrait,
  dm,
}: {
  draft: Character;
  saved?: Character;
  catalog: Catalog;
  items: ItemDef[] | null;
  d: Derived;
  onChange: (p: Partial<Character>) => void;
  onPortrait?: (file: string | null) => void;
  dm?: boolean;
}) {
  // what was chosen for good (the lineage, the picks of a Skilled feat): the DM may still change it
  const kept = !dm && saved?.id === draft.id ? keptChoices(saved, catalog) : null;
  // the base ability scores are what the character was made with: they are locked, and opened only on purpose (until a guided level-up
  // raises them). Opened for one character: another one starts locked again.
  const [unlocked, setUnlocked] = useState<string | null>(null);
  const editable = unlocked === draft.id;
  const unlock = () => {
    if (window.confirm('A képességek alapértékei a karakter készítésekor dőltek el. Biztosan módosítod őket (pl. szintlépés vagy DM döntés miatt)?'))
      setUnlocked(draft.id);
  };

  const toggle = (list: 'skillProf' | 'expertise', id: string) => {
    const cur = draft[list];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    if (list === 'skillProf') patch({ skillProf: next, expertise: draft.expertise.filter((e) => next.includes(e)) });
    else patch({ expertise: next });
  };

  return (
    <>
      {onPortrait && <PortraitEditor character={draft} onPortrait={onPortrait} />}
      <div className="grid-head">
        <label>
          Név
          <input value={draft.name} onChange={(e) => patch({ name: e.target.value })} />
        </label>
        <label>
          Faj
          <select
            value={draft.raceId}
            disabled={kept?.lineage}
            title={kept?.lineage ? 'A faj az alfajjal együtt eldőlt; a DM módosíthatja' : undefined}
            onChange={(e) => patch({ raceId: e.target.value, subraceId: undefined })}
          >
            <option value="">–</option>
            {offered(catalog.races, draft.raceId).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {r.source !== 'builtin' ? ` (${r.source})` : ''}
              </option>
            ))}
          </select>
          {!!catalog.races.find((r) => r.id === draft.raceId)?.subraces?.length && (
            <select
              value={draft.subraceId ?? ''}
              disabled={kept?.lineage}
              aria-label="Alfaj / leszármazási ág"
              title={kept?.lineage ? 'Az alfaj egyszer választható; a DM módosíthatja' : 'Alfaj / leszármazási ág'}
              onChange={(e) => patch({ subraceId: e.target.value || undefined })}
            >
              <option value="">alfaj / ág…</option>
              {catalog.races
                .find((r) => r.id === draft.raceId)!
                .subraces!.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          )}
          {raceAsksCastAbility(raceOf(draft, catalog)) && (
            <select
              value={draft.raceCastWith ?? ''}
              aria-label="A faj varázslatainak varázsképessége"
              title="A faj varázslatainak varázsképessége"
              onChange={(e) => patch({ raceCastWith: (e.target.value || undefined) as Ability | undefined })}
            >
              <option value="">varázsképesség…</option>
              {MENTAL.map((a) => (
                <option key={a} value={a}>
                  {ABILITY_NAMES[a]}
                </option>
              ))}
            </select>
          )}
        </label>
        <label>
          Osztály
          <select value={draft.classId} disabled={!dm && !!draft.subclassId} onChange={(e) => patch({ classId: e.target.value, subclassId: undefined })}>
            <option value="">–</option>
            {offered(catalog.classes, draft.classId).map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
                {k.source !== 'builtin' ? ` (${k.source})` : ''}
              </option>
            ))}
          </select>
        </label>
        <SubclassField draft={draft} catalog={catalog} locked={!dm} onChange={(subclassId) => patch({ subclassId })} />
        <label>
          Szint
          <span className="row">
            {/* a player's level is raised by the guided level-up; typing it over is the DM's (the server holds to it) */}
            <Num width={48} value={draft.level} min={1} max={20} disabled={!dm} onChange={(n) => patch({ level: n })} />
          </span>
        </label>
        <label>
          XP
          <span className="row">
            <Num width={80} value={draft.xp} min={0} disabled={!dm} onChange={(n) => patch({ xp: n })} />
          </span>
        </label>
      </div>

      <BackgroundField catalog={catalog} draft={draft} onChange={patch} fixed={kept?.background} />
      <LanguageField catalog={catalog} draft={draft} onChange={patch} dm={dm} />
      <MasteryField draft={draft} d={d} items={items ?? []} onChange={patch} dm={dm} />
      <OrderField draft={draft} d={d} onChange={patch} />
      <OptionsField draft={draft} d={d} onChange={patch} />

      <h4>Képességek</h4>
      <div className="abilities">
        {ABILITIES.map((a: Ability) => (
          <div key={a} className="ability">
            <span className="muted small">{ABILITY_NAMES[a]}</span>
            <b className="big">{fmtMod(d.mods[a])}</b>
            <Num
              width={52}
              value={draft.abilities[a]}
              min={1}
              max={30}
              disabled={!editable}
              label={`${ABILITY_NAMES[a]} alapérték`}
              onChange={(n) => patch({ abilities: { ...draft.abilities, [a]: n } })}
            />
            <span className="muted small">
              {d.scores[a]}
              {d.scores[a] !== draft.abilities[a] ? ` (bónusz ${fmtMod(d.scores[a] - draft.abilities[a])})` : ''}
            </span>
            <span className={`small ${d.saves[a].prof ? 'gold' : 'muted'}`}>
              Mentő {fmtMod(d.saves[a].total)}
              {d.saves[a].prof ? ' ●' : ''}
            </span>
          </div>
        ))}
      </div>
      <div className="btn-row">
        {editable ? (
          <>
            <button
              onClick={() => {
                const abilities = { ...draft.abilities };
                ABILITIES.forEach((a, i) => (abilities[a] = STANDARD_ARRAY[i]));
                patch({ abilities });
              }}
            >
              Standard tömb (15 14 13 12 10 8)
            </button>
            <span className="muted small">sorrend: Erő, Ügy, Áll, Int, Böl, Kar; felülírja a mostani értékeket</span>
            <button onClick={() => setUnlocked(null)}>🔒 Lezárás</button>
          </>
        ) : (
          <>
            <button onClick={unlock}>✏️ Képességek módosítása</button>
            <span className="muted small">Az alapértékek zárolva vannak.</span>
          </>
        )}
      </div>

      <h4>Kézi bónuszok</h4>
      <div className="btn-row">
        <label className="inline">
          Max életerő <Num width={52} value={draft.hpBonus} onChange={(n) => patch({ hpBonus: n })} />
        </label>
        <label className="inline">
          AC <Num width={52} value={draft.acBonus} onChange={(n) => patch({ acBonus: n })} />
        </label>
        <label className="inline">
          Sebesség <Num width={52} value={draft.speedBonus} onChange={(n) => patch({ speedBonus: n })} />
        </label>
        <span className="muted small">A lap által számolt értékhez adódnak hozzá.</span>
      </div>

      <h4>
        Képzettségek{' '}
        {d.cls && (
          <span className="muted small">
            ({d.cls.name}: válassz {d.cls.skillCount}-et{d.cls.skillOptions.length ? ' a kiemeltek közül' : ''}; kiválasztva: {draft.skillProf.length})
          </span>
        )}
      </h4>
      <div className="skills">
        {d.skills.map((s) => {
          // proficient without having been ticked: the background or a feat gives it, and it is changed there (the box says where)
          const given = s.prof && !draft.skillProf.includes(s.id);
          const from = given ? skillSource(draft, catalog, s.id) : undefined;
          const option = !!d.cls?.skillOptions.includes(s.id);
          return (
            <div
              key={s.id}
              className={`skill ${s.prof ? 'on' : ''}`}
              title={from ? `${from.name} adja – ${from.feat ? 'a Feat-ek résznél cserélhető' : 'a háttérrel jár'}` : undefined}
            >
              <input
                type="checkbox"
                checked={s.prof}
                disabled={given}
                onChange={() => toggle('skillProf', s.id)}
                aria-label={`${s.name}: jártas`}
                title={given ? 'A háttérből vagy egy feat-ből' : 'Jártas'}
              />
              <span className="grow ellipsis">
                {s.name}
                {from && <span className="muted small"> ({from.name})</span>}
                {option && (
                  <span className="skill-option" title="Az osztályod választhatja">
                    {' '}
                    ●
                  </span>
                )}
              </span>
              {s.prof && (
                <button
                  type="button"
                  className={`skill-expert ${s.expert ? 'is' : ''}`}
                  aria-pressed={s.expert}
                  aria-label={`${s.name}: szakértő`}
                  title="Szakértő (dupla jártasság)"
                  onClick={() => toggle('expertise', s.id)}
                >
                  {s.expert ? '★' : '☆'}
                </button>
              )}
              <span className="muted small">{ABILITY_NAMES[s.ability].slice(0, 3)}</span>
              <b className="skill-total">{fmtMod(s.total)}</b>
            </div>
          );
        })}
      </div>
      <p className="muted small">
        Pipa: jártas. ☆ a jártas képzettségnél: szakértő (dupla jártasság). <span className="skill-option">●</span>: az osztályod ezek közül választhat.
      </p>

      <FeatField catalog={catalog} draft={draft} onChange={patch} dm={dm} kept={kept?.skills} />
    </>
  );
}
