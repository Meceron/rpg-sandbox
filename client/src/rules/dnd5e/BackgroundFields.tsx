import { useSpells } from '../../Spells';
import {
  ABILITIES,
  ABILITY_NAMES,
  SKILLS,
  backgroundBonusFor,
  featAbilityOptions,
  featKey,
  featSkillCount,
  invocationMax,
  isRepeatable,
  unmetPrerequisites,
  originAllowance,
  TOOLS,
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
          <option value="">képzettség vagy szerszám…</option>
          <optgroup label="Képzettség">
            {SKILLS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Szerszám">
            {TOOLS.map((tool) => (
              <option key={tool} value={`tool:${tool}`}>
                {tool}
              </option>
            ))}
          </optgroup>
        </select>
      ))}
    </>
  );
}

/** The Warlock's invocations are offered to a hero whose class has them; an origin feat only where something gives one. */
const hasInvocations = (draft: Character, catalog: Catalog): boolean =>
  !!catalog.classes.find((k) => k.id === draft.classId)?.features.some((f) => /^eldritch invocations/i.test(f.name.trim()));

/** One list of taken entries with its picker. */
function FeatList({
  title,
  add,
  entries,
  offer,
  draft,
  onChange,
  blocked,
}: {
  title: string;
  add: string;
  entries: string[];
  offer: FeatDef[];
  draft: Character;
  onChange: Patch;
  /** Why an entry cannot be taken now ('' = it can). */
  blocked?: (f: FeatDef) => string;
}) {
  const taken = draft.feats ?? [];
  return (
    <>
      {title && <p className="muted small">{title}</p>}
      {entries.map((id, i) => {
        const feat = offer.find((f) => f.id === id);
        return (
          <div key={`${id}-${i}`} className="equip-row">
            <b className="grow">{feat?.name ?? id}</b>
            {feat && <FeatPicks feat={feat} draft={draft} onChange={onChange} />}
            <span className="muted small">{feat?.prerequisite}</span>
            <button className="danger" onClick={() => onChange({ feats: taken.filter((_, at) => at !== taken.lastIndexOf(id)) })}>
              ✕
            </button>
          </div>
        );
      })}
      {add && (
        <select value="" aria-label={add} onChange={(e) => e.target.value && onChange({ feats: [...taken, e.target.value] })}>
          <option value="">{add}</option>
          {offer
            .filter((f) => !taken.includes(f.id) || (f.category === 'invocation' && isRepeatable(f)))
            .map((f) => {
              const why = blocked?.(f) ?? '';
              return (
                <option key={f.id} value={f.id} disabled={!!why}>
                  {f.name} ({f.source}){f.prerequisite ? ` – ${f.prerequisite}` : ''}
                  {why ? ` ✖ hiányzik: ${why}` : ''}
                </option>
              );
            })}
        </select>
      )}
    </>
  );
}

/** The feats taken besides the background's own, and the invocations; their text shows among the features. */
export function FeatField({ catalog, draft, onChange, dm }: { catalog: Catalog; draft: Character; onChange: Patch; dm?: boolean }) {
  const spells = useSpells(draft.rulesetId, draft.worldId);
  const list = [...(catalog.feats ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return null;
  const taken = draft.feats ?? [];
  // the feat the background gives is on the sheet by itself: it follows the background, so it cannot be removed here
  const background = catalog.backgrounds?.find((b) => b.id === draft.backgroundId);
  const given = background?.feat;
  const givenDef = given ? list.find((x) => featKey(x.name) === featKey(given)) : undefined;
  const free = list.filter((f) => f.id !== givenDef?.id);
  const invocations = free.filter((f) => f.category === 'invocation');
  const origins = free.filter((f) => f.category === 'origin');
  const others = free.filter((f) => f.category !== 'invocation' && f.category !== 'origin');
  const idsIn = (of: FeatDef[]) => taken.filter((id) => of.some((f) => f.id === id));
  const originLeft = originAllowance(draft, catalog) - idsIn(origins).length;
  const max = invocationMax(draft, catalog);
  const used = idsIn(invocations).length;
  const spellNames = (draft.spells ?? []).map((id) => spells?.find((s) => s.id === id)?.name ?? '');
  const missing = (f: FeatDef) => (dm ? '' : unmetPrerequisites(f, draft, catalog, spellNames).join(', '));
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
      <FeatList
        title=""
        add="+ Feat felvétele…"
        entries={taken.filter((id) => !idsIn(origins).includes(id) && !idsIn(invocations).includes(id))}
        offer={others}
        draft={draft}
        onChange={onChange}
      />
      {(dm || originLeft > 0 || idsIn(origins).length > 0) && (
        <FeatList
          title="Eredet-feat"
          add={dm || originLeft > 0 ? '+ Eredet-feat választása…' : ''}
          entries={idsIn(origins)}
          offer={origins}
          draft={draft}
          onChange={onChange}
        />
      )}
      {invocations.length > 0 && (hasInvocations(draft, catalog) || idsIn(invocations).length > 0) && (
        <FeatList
          title={`Invokációk (Warlock): ${used} / ${max}${used > max ? ' – több a szintnél' : ''}`}
          add={dm || used < max ? '+ Invokáció felvétele…' : ''}
          blocked={missing}
          entries={idsIn(invocations)}
          offer={invocations}
          draft={draft}
          onChange={onChange}
        />
      )}
      <p className="muted small">
        {dm ? 'DM-ként a korlátokat átlépheted. ' : ''}Eredet-feat-et a háttér ad; külön csak akkor választható, ha valami ad rá lehetőséget (pl. Human, Lessons
        of the First Ones). A lap magától számolja: Tough, Alert, Mobile / Speedy, Defense, Observant, a „+1 képesség” és a Skilled; a többit a szövege szerint
        kezeld.
      </p>
    </>
  );
}
