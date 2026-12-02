import {
  ABILITIES,
  ABILITY_NAMES,
  SKILLS,
  backgroundBonusFor,
  featAbilityOptions,
  featKey,
  featSkillCount,
  type Ability,
  type BackgroundDef,
  type Catalog,
  type Character,
  type FeatChoice,
  type FeatDef,
} from '@rpg/shared';

type Patch = (p: Partial<Character>) => void;

/** The two ways a 2024 background raises abilities: +2 and +1, or +1 on each of its three. */
function BonusFields({ background, draft, onChange }: { background: BackgroundDef; draft: Character; onChange: Patch }) {
  const bonus = backgroundBonusFor(background, draft.backgroundBonus);
  const set = (a: Ability, n: number) => onChange({ backgroundBonus: backgroundBonusFor(background, { ...bonus, [a]: n }) });
  return (
    <div className="btn-row">
      <span className="muted small">Képességbónusz a háttérből (összesen +3, egyre legfeljebb +2):</span>
      {ABILITIES.filter((a) => background.abilities.includes(a)).map((a) => (
        <label key={a} className="inline">
          {ABILITY_NAMES[a]}
          <select value={bonus[a] ?? 0} onChange={(e) => set(a, Number(e.target.value))}>
            {[0, 1, 2].map((n) => (
              <option key={n} value={n}>
                +{n}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}

/** The background of a hero (and what it gives); nothing when the rulebooks of the table have no backgrounds. */
export function BackgroundField({ catalog, draft, onChange }: { catalog: Catalog; draft: Character; onChange: Patch }) {
  const list = [...(catalog.backgrounds ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return null;
  const background = list.find((b) => b.id === draft.backgroundId);
  const skills = SKILLS.filter((s) => background?.skills.includes(s.id)).map((s) => s.name);
  return (
    <div>
      <label>
        Háttér
        <select value={background?.id ?? ''} onChange={(e) => onChange({ backgroundId: e.target.value, backgroundBonus: {} })}>
          <option value="">–</option>
          {list.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} ({b.source})
            </option>
          ))}
        </select>
      </label>
      {background && (
        <>
          <p className="muted small">
            {[
              skills.length && `Képzettség: ${skills.join(', ')}`,
              background.tool && `Szerszám: ${background.tool}`,
              background.feat && `Feat: ${background.feat}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {background.abilities.length > 0 && <BonusFields background={background} draft={draft} onChange={onChange} />}
          <details>
            <summary className="muted small">A háttér leírása</summary>
            <p className="pre small">{background.text}</p>
          </details>
        </>
      )}
    </div>
  );
}

/** What a feat asks the player to pick: the ability it raises (when there are several) and skills. */
function FeatPicks({ feat, draft, onChange }: { feat: FeatDef; draft: Character; onChange: Patch }) {
  const options = featAbilityOptions(feat);
  const count = featSkillCount(feat);
  const choice = draft.featChoices?.[feat.id] ?? {};
  const set = (p: FeatChoice) => onChange({ featChoices: { ...draft.featChoices, [feat.id]: { ...choice, ...p } } });
  return (
    <>
      {options.length === 1 && <span className="muted small">+1 {ABILITY_NAMES[options[0]]}</span>}
      {options.length > 1 && (
        <select value={choice.ability ?? ''} onChange={(e) => set({ ability: (e.target.value || undefined) as Ability | undefined })}>
          <option value="">+1 képesség…</option>
          {options.map((a) => (
            <option key={a} value={a}>
              +1 {ABILITY_NAMES[a]}
            </option>
          ))}
        </select>
      )}
      {Array.from({ length: count }, (_, i) => (
        <select
          key={i}
          value={choice.skills?.[i] ?? ''}
          onChange={(e) => {
            const next = [...(choice.skills ?? [])];
            next[i] = e.target.value;
            set({ skills: next.filter(Boolean) });
          }}
        >
          <option value="">képzettség…</option>
          {SKILLS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      ))}
    </>
  );
}

/** The feats taken besides the background's own; their text shows among the features. */
export function FeatField({ catalog, draft, onChange }: { catalog: Catalog; draft: Character; onChange: Patch }) {
  const list = [...(catalog.feats ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return null;
  const taken = draft.feats ?? [];
  // the feat the background gives is on the sheet by itself: it follows the background, so it cannot be removed here
  const background = catalog.backgrounds?.find((b) => b.id === draft.backgroundId);
  const given = background?.feat;
  const givenDef = given ? list.find((x) => featKey(x.name) === featKey(given)) : undefined;
  return (
    <>
      <h4>Feat-ek</h4>
      {given && (
        <div className="equip-row">
          <b className="grow">{given}</b>
          {givenDef && <FeatPicks feat={givenDef} draft={draft} onChange={onChange} />}
          <span className="muted small">a háttérből ({background?.name})</span>
        </div>
      )}
      {taken.map((id) => {
        const feat = list.find((f) => f.id === id);
        return (
          <div key={id} className="equip-row">
            <b className="grow">{feat?.name ?? id}</b>
            {feat && <FeatPicks feat={feat} draft={draft} onChange={onChange} />}
            <span className="muted small">{feat?.prerequisite}</span>
            <button className="danger" onClick={() => onChange({ feats: taken.filter((x) => x !== id) })}>
              ✕
            </button>
          </div>
        );
      })}
      <select value="" onChange={(e) => e.target.value && onChange({ feats: [...taken, e.target.value] })}>
        <option value="">+ Feat felvétele…</option>
        {list
          .filter((f) => !taken.includes(f.id) && f.id !== givenDef?.id)
          .map((f) => (
            <option key={f.id} value={f.id}>
              {f.name} ({f.source})
            </option>
          ))}
      </select>
      <p className="muted small">
        A lap magától számolja: Tough, Alert, Mobile / Speedy, Defense, Observant, a „+1 képesség” és a Skilled. A többi feat hatását a szövege szerint kezeld.
      </p>
    </>
  );
}
