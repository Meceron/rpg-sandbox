import { useState } from 'react';
import { useSpells } from '../../Spells';
import {
  offered,
  ABILITIES,
  ABILITY_NAMES,
  SKILLS,
  backgroundBonusFor,
  featAbilityOptions,
  featAsksCastAbility,
  featListOptions,
  backgroundFeatList,
  MENTAL,
  featKey,
  featSkillCount,
  invocationMax,
  metamagicMax,
  isFightingStyle,
  fightingStyleMax,
  isRepeatable,
  unmetPrerequisites,
  originAllowance,
  TOOLS,
  backgroundToolChoice,
  backgroundGear,
  type Ability,
  type BackgroundDef,
  type Catalog,
  deriveStats,
  invocationAsksCantrip,
  invocationCantrips,
  type Character,
  type FeatChoice,
  type FeatDef,
} from '@rpg/shared';

/** What is asked only while the hero is being made: which equipment option, and the pieces inside it that have to be picked. */
export type CreationPicks = { backgroundGear?: string; gearPicks?: Record<number, string> };
type Patch = (p: Partial<Character> & CreationPicks) => void;

/** The two ways a 2024 background raises abilities: +2 and +1, or +1 on each of its three. */
function BonusFields({ background, draft, onChange, disabled }: { background: BackgroundDef; draft: Character; onChange: Patch; disabled?: boolean }) {
  const bonus = backgroundBonusFor(background, draft.backgroundBonus);
  const set = (a: Ability, n: number) => onChange({ backgroundBonus: backgroundBonusFor(background, { ...bonus, [a]: n }) });
  return (
    <div className="btn-row">
      <span className="muted small">Képességbónusz a háttérből (összesen +3, egyre legfeljebb +2):</span>
      {ABILITIES.filter((a) => background.abilities.includes(a)).map((a) => (
        <label key={a} className="inline">
          {ABILITY_NAMES[a]}
          <select disabled={disabled} value={bonus[a] ?? 0} onChange={(e) => set(a, Number(e.target.value))}>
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

const givesText = (b: BackgroundDef) =>
  [
    b.skills.length &&
      `Képzettség: ${SKILLS.filter((s) => b.skills.includes(s.id))
        .map((s) => s.name)
        .join(', ')}`,
    b.tool && `Szerszám: ${b.tool}`,
    b.feat && `Feat: ${b.feat}`,
  ]
    .filter(Boolean)
    .join(' · ');

/** Starting equipment, asked once when the hero is made: "A or B", or the one list of a 2014 background with its "this or that" pieces. */
function GearChoice({ background, draft, onChange }: { background: BackgroundDef; draft: CreationPicks; onChange: Patch }) {
  const options = backgroundGear(background);
  if (!options.length) return null;
  const chosen = options.length === 1 ? options[0] : options.find((o) => o.key === draft.backgroundGear);
  return (
    <div>
      <p className="muted small">Kezdő felszerelés – a tárgyak a lapra, az arany az erszénybe kerül:</p>
      {options.length > 1 ? (
        options.map((o) => (
          <label key={o.key} className="inline">
            <input type="radio" name="gear" checked={draft.backgroundGear === o.key} onChange={() => onChange({ backgroundGear: o.key, gearPicks: {} })} />
            <b>{o.key}:</b> {o.text}
          </label>
        ))
      ) : (
        <p className="small">{options[0].text}</p>
      )}
      {chosen?.items.map(
        (entry, at) =>
          entry.choices && (
            <label key={at}>
              {entry.name}
              <select value={draft.gearPicks?.[at] ?? ''} onChange={(e) => onChange({ gearPicks: { ...draft.gearPicks, [at]: e.target.value } })}>
                <option value="">– válassz –</option>
                {entry.choices.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          ),
      )}
    </div>
  );
}

/** The kind of tool, where the background leaves it to the player. */
function ToolSelect({ background, draft, onChange, disabled }: { background: BackgroundDef; draft: Character; onChange: Patch; disabled?: boolean }) {
  const choice = backgroundToolChoice(background);
  if (!choice) return null;
  return (
    <label>
      {choice.gearOnly ? 'Felszerelés' : 'Szerszám'} ({choice.kind})
      <select disabled={disabled} value={draft.backgroundTool ?? ''} onChange={(e) => onChange({ backgroundTool: e.target.value })}>
        <option value="">– válassz –</option>
        {choice.options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The background step of the creation: a card for each, the chosen one in full. */
export function BackgroundPicker({ catalog, draft, onChange }: { catalog: Catalog; draft: Character & CreationPicks; onChange: Patch }) {
  const list = offered(catalog.backgrounds ?? [], draft.backgroundId).sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return <p className="muted small">Ehhez a szabálykönyvhöz nincs háttér; az előtörténetet itt is megírhatod.</p>;
  const background = list.find((b) => b.id === draft.backgroundId);
  return (
    <div className="pick-grid">
      {list.map((b) => (
        <button
          key={b.id}
          className={`pick ${background?.id === b.id ? 'sel' : ''}`}
          onClick={() => onChange({ backgroundId: b.id, backgroundBonus: {}, backgroundTool: '', backgroundGear: '', gearPicks: {} })}
        >
          <b>{b.name}</b>
          <span className="muted small">{givesText(b)}</span>
        </button>
      ))}
      {background && (
        <div className="pick-detail">
          <h3>{background.name}</h3>
          <p className="muted small">{givesText(background)}</p>
          {background.abilities.length > 0 && <BonusFields background={background} draft={draft} onChange={onChange} />}
          <ToolSelect background={background} draft={draft} onChange={onChange} />
          <GearChoice background={background} draft={draft} onChange={onChange} />
          <p className="pre small">{background.text}</p>
        </div>
      )}
    </div>
  );
}

/** The background on the sheet (and what it gives); nothing when the rulebooks of the table have no backgrounds. It was chosen when the
 * hero was made, so it is locked and opened only on purpose. */
export function BackgroundField({
  catalog,
  draft,
  onChange,
  fixed,
}: {
  catalog: Catalog;
  draft: Character;
  onChange: Patch;
  /** It gave a feat whose picks are made: it cannot be swapped for another. */
  fixed?: boolean;
}) {
  const [unlocked, setUnlocked] = useState<string | null>(null); // for one character: another one starts locked again
  const list = offered(catalog.backgrounds ?? [], draft.backgroundId).sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return null;
  const background = list.find((b) => b.id === draft.backgroundId);
  const locked = !!background && unlocked !== draft.id;
  return (
    <div>
      <label>
        Háttér
        <select
          disabled={locked || fixed}
          title={fixed ? 'A háttér feat-jének választásai megvannak; a DM módosíthatja' : undefined}
          value={background?.id ?? ''}
          onChange={(e) => onChange({ backgroundId: e.target.value, backgroundBonus: {}, backgroundTool: '' })}
        >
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
          <p className="muted small">{givesText(background)}</p>
          {background.abilities.length > 0 && <BonusFields background={background} draft={draft} onChange={onChange} disabled={locked} />}
          <ToolSelect background={background} draft={draft} onChange={onChange} disabled={locked} />
          <div className="btn-row">
            {locked ? (
              <button
                onClick={() =>
                  confirm('A háttér a karakter készítésekor dől el. Biztosan módosítod? (a bónuszai és a featje is megváltozhat)') && setUnlocked(draft.id)
                }
              >
                ✏️ Háttér módosítása
              </button>
            ) : (
              <button onClick={() => setUnlocked(null)}>🔒 Lezárás</button>
            )}
          </div>
          <details>
            <summary className="muted small">A háttér leírása</summary>
            <p className="pre small">{background.text}</p>
          </details>
        </>
      )}
    </div>
  );
}

/**
 * What a feat asks the player to pick: the ability it raises (when there are several) and skills. `copy`: which copy of a repeatable
 * invocation this row is (0: the first); a further copy only picks its own cantrip.
 */
export function FeatPicks({
  feat,
  draft,
  catalog,
  onChange,
  copy = 0,
  kept = [],
}: {
  feat: FeatDef;
  draft: Character;
  catalog: Catalog;
  onChange: Patch;
  copy?: number;
  /** The saved picks of skills and tools: they stay. */
  kept?: string[];
}) {
  const options = featAbilityOptions(feat);
  const count = featSkillCount(feat);
  const choice = draft.featChoices?.[feat.id] ?? {};
  const set = (p: FeatChoice) => onChange({ featChoices: { ...draft.featChoices, [feat.id]: { ...choice, ...p } } });
  // what the hero already has from elsewhere (the class, the background, another feat): greyed out, a second pick of it gives nothing
  const background = catalog.backgrounds?.find((b) => b.id === draft.backgroundId);
  // an invocation that works on one cantrip (2024 Agonizing Blast, Eldritch Spear): one of the hero's damaging cantrips
  const spells = useSpells(draft.rulesetId, draft.worldId);
  const asksCantrip = invocationAsksCantrip(feat);
  const cantrips =
    asksCantrip && spells
      ? invocationCantrips(
          feat,
          spells.filter((sp) => draft.spells?.includes(sp.id)),
        )
      : [];
  const elsewhere = new Set([
    ...draft.skillProf,
    ...(background?.skills ?? []),
    ...Object.entries(draft.featChoices ?? {}).flatMap(([id, c]) => (id === feat.id ? [] : (c.skills ?? []))),
  ]);
  // the cantrips of the copies ('' = Eldritch Blast): each copy works on a different one (2024 Agonizing Blast, Eldritch Spear)
  const copies = Math.max(1, (draft.feats ?? []).filter((id) => id === feat.id).length);
  const perCopy = [choice.spell ?? '', ...Array.from({ length: copies - 1 }, (_, k) => choice.also?.[k] ?? '')];
  const mine = perCopy[copy] ?? '';
  const takenByOthers = new Set(perCopy.filter((_, k) => k !== copy && (k === 0 || choice.also?.[k - 1] !== undefined)));
  const pickCantrip = (id: string) => {
    if (copy === 0) return set({ spell: id || undefined });
    const also = perCopy.slice(1);
    also[copy - 1] = id;
    set({ also });
  };
  const cantripSelect = asksCantrip && (
    <select value={mine} onChange={(e) => pickCantrip(e.target.value)} title="Melyik trükködre hat (minden példány másikra)">
      <option value="" disabled={takenByOthers.has('')}>
        Eldritch Blast
      </option>
      {cantrips
        .filter((sp) => !/^eldritch blast$/i.test(sp.name))
        .map((sp) => (
          <option key={sp.id} value={sp.id} disabled={takenByOthers.has(sp.id)}>
            {sp.name}
          </option>
        ))}
    </select>
  );
  if (copy > 0) return <>{cantripSelect}</>;
  // Magic Initiate: the one class whose list all its spells come from (a background that names it fixes it)
  const lists = featListOptions(feat);
  const fixedList = backgroundFeatList(draft, feat, catalog);
  const pickList = (list: string | undefined) => {
    // the spells picked for the feat from another list go: they no longer fit
    const spellPicks = Object.fromEntries(Object.entries(draft.spellPicks ?? {}).filter(([key]) => !key.startsWith(`feat:${feat.id}|`)));
    onChange({ featChoices: { ...draft.featChoices, [feat.id]: { ...choice, list } }, spellPicks });
  };
  return (
    <>
      {cantripSelect}
      {lists.length > 0 && fixedList && <span className="muted small">{fixedList} varázslatlista</span>}
      {lists.length > 0 && !fixedList && (
        <select
          value={choice.list ?? ''}
          aria-label={`${feat.name}: osztály`}
          title="Melyik osztály varázslatlistájáról választod a feat összes varázslatát"
          onChange={(e) => pickList(e.target.value || undefined)}
        >
          <option value="">osztály…</option>
          {lists.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      )}
      {featAsksCastAbility(feat) && (
        <select
          value={choice.castWith ?? ''}
          aria-label={`${feat.name}: varázsképesség`}
          title="A feat varázslatainak varázsképessége"
          onChange={(e) => set({ castWith: (e.target.value || undefined) as Ability | undefined })}
        >
          <option value="">varázsképesség…</option>
          {MENTAL.map((a) => (
            <option key={a} value={a}>
              {ABILITY_NAMES[a]}
            </option>
          ))}
        </select>
      )}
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
          disabled={!!choice.skills?.[i] && kept.includes(choice.skills[i])}
          title={choice.skills?.[i] && kept.includes(choice.skills[i]) ? 'Egyszer választható; a DM módosíthatja' : undefined}
          onChange={(e) => {
            const next = [...(choice.skills ?? [])];
            next[i] = e.target.value;
            set({ skills: next.filter(Boolean) });
          }}
        >
          <option value="">képzettség vagy szerszám…</option>
          <optgroup label="Képzettség">
            {SKILLS.map((s) => {
              const had = elsewhere.has(s.id) || (choice.skills ?? []).some((x, at) => x === s.id && at !== i);
              return (
                <option key={s.id} value={s.id} disabled={had && choice.skills?.[i] !== s.id}>
                  {s.name}
                  {had ? ' (már megvan)' : ''}
                </option>
              );
            })}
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
  catalog,
  title,
  add,
  entries,
  offer,
  draft,
  onChange,
  blocked,
  kept,
}: {
  kept?: Record<string, string[]>;
  catalog: Catalog;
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
        const copy = entries.slice(0, i).filter((x) => x === id).length;
        return (
          <div key={`${id}-${i}`} className="equip-row">
            <b className="grow">{feat?.name ?? id}</b>
            {feat && <FeatPicks feat={feat} draft={draft} catalog={catalog} onChange={onChange} copy={copy} kept={kept?.[id]} />}
            <span className="muted small">{feat?.prerequisite}</span>
            <button
              className="danger"
              disabled={!!kept?.[id]}
              title={kept?.[id] ? 'A választásai megvannak, a feat marad; a DM veheti le' : undefined}
              onClick={() => {
                // the last copy goes, and with it the last copy's cantrip
                const feats = taken.filter((_, at) => at !== taken.lastIndexOf(id));
                const left = feats.filter((x) => x === id).length;
                const ch = draft.featChoices?.[id];
                const trimmed = ch?.also && ch.also.length > Math.max(0, left - 1) ? { ...ch, also: ch.also.slice(0, Math.max(0, left - 1)) } : null;
                onChange({ feats, ...(trimmed ? { featChoices: { ...draft.featChoices, [id]: trimmed } } : {}) });
              }}
            >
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
export function FeatField({
  catalog,
  draft,
  onChange,
  dm,
  kept,
}: {
  catalog: Catalog;
  draft: Character;
  onChange: Patch;
  dm?: boolean;
  /** The saved picks of the Skilled feat, by feat id: they and the feat stay. */
  kept?: Record<string, string[]>;
}) {
  const spells = useSpells(draft.rulesetId, draft.worldId);
  const list = offered(catalog.feats ?? [], draft.feats ?? []).sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return null;
  const taken = draft.feats ?? [];
  // the feat the background gives is on the sheet by itself: it follows the background, so it cannot be removed here
  const background = catalog.backgrounds?.find((b) => b.id === draft.backgroundId);
  const given = background?.feat;
  const givenDef = given ? list.find((x) => featKey(x.name) === featKey(given)) : undefined;
  const free = list.filter((f) => f.id !== givenDef?.id);
  const invocations = free.filter((f) => f.category === 'invocation');
  const origins = free.filter((f) => f.category === 'origin');
  const metamagic = free.filter((f) => f.category === 'metamagic');
  // the Fighting Styles: as many as the class's Fighting Style features give (a Fighter / Warrior one at level 1)
  const styles = free.filter((f) => f.category !== 'invocation' && f.category !== 'origin' && f.category !== 'metamagic' && isFightingStyle(f));
  const others = free.filter((f) => f.category !== 'invocation' && f.category !== 'origin' && f.category !== 'metamagic' && !isFightingStyle(f));
  const styleMax = fightingStyleMax(draft, catalog);
  const styleUsed = taken.filter((id) => styles.some((f) => f.id === id)).length;
  const idsIn = (of: FeatDef[]) => taken.filter((id) => of.some((f) => f.id === id));
  const mmMax = metamagicMax(draft, catalog);
  const mmUsed = idsIn(metamagic).length;
  const originLeft = originAllowance(draft, catalog) - idsIn(origins).length;
  const max = invocationMax(draft, catalog);
  const used = idsIn(invocations).length;
  const spellNames = (draft.spells ?? []).map((id) => spells?.find((s) => s.id === id)?.name ?? '');
  const scores = deriveStats(draft, catalog).scores;
  const missing = (f: FeatDef) => (dm ? '' : unmetPrerequisites(f, draft, catalog, spellNames, scores).join(', '));
  return (
    <>
      <h4>Feat-ek</h4>
      {given && (
        <div className="equip-row">
          <b className="grow">{given}</b>
          {givenDef && <FeatPicks feat={givenDef} draft={draft} catalog={catalog} onChange={onChange} kept={kept?.[givenDef.id]} />}
          <span className="muted small">a háttérből ({background?.name})</span>
        </div>
      )}
      <FeatList
        catalog={catalog}
        title=""
        add="+ Feat felvétele…"
        entries={taken.filter(
          (id) => !idsIn(origins).includes(id) && !idsIn(invocations).includes(id) && !idsIn(metamagic).includes(id) && !idsIn(styles).includes(id),
        )}
        offer={others}
        blocked={missing}
        kept={kept}
        draft={draft}
        onChange={onChange}
      />
      {(dm || originLeft > 0 || idsIn(origins).length > 0) && (
        <FeatList
          catalog={catalog}
          title="Eredet-feat"
          add={dm || originLeft > 0 ? '+ Eredet-feat választása…' : ''}
          entries={idsIn(origins)}
          offer={origins}
          kept={kept}
          draft={draft}
          onChange={onChange}
        />
      )}
      {invocations.length > 0 && (hasInvocations(draft, catalog) || idsIn(invocations).length > 0) && (
        <FeatList
          catalog={catalog}
          title={`Invokációk (Warlock): ${used} / ${max}${used > max ? ' – több a szintnél' : ''}`}
          add={dm || used < max ? '+ Invokáció felvétele…' : ''}
          blocked={missing}
          entries={idsIn(invocations)}
          offer={invocations}
          draft={draft}
          onChange={onChange}
        />
      )}
      {styles.length > 0 && (styleMax > 0 || styleUsed > 0 || dm) && (
        <FeatList
          catalog={catalog}
          title={`Harci stílus (Fighting Style): ${styleUsed} / ${styleMax}${styleUsed > styleMax ? ' – több, mint amennyit az osztály ad' : ''}`}
          add={dm || styleUsed < styleMax ? '+ Harci stílus választása…' : ''}
          blocked={missing}
          entries={idsIn(styles)}
          offer={styles}
          kept={kept}
          draft={draft}
          onChange={onChange}
        />
      )}
      {metamagic.length > 0 && (mmMax > 0 || mmUsed > 0) && (
        <FeatList
          catalog={catalog}
          title={`Metamágia (Sorcerer): ${mmUsed} / ${mmMax}${mmUsed > mmMax ? ' – több a szintnél' : ''}`}
          add={dm || mmUsed < mmMax ? '+ Metamágia-opció felvétele…' : ''}
          entries={idsIn(metamagic)}
          offer={metamagic}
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
