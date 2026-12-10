import { useMemo, useState } from 'react';
import {
  offered,
  ABILITIES,
  ABILITY_NAMES,
  applyLevelUp,
  deriveStats,
  droppableInvocations,
  featKey,
  fitsChoice,
  newInvocationPlaces,
  isRepeatable,
  levelUpPickSwaps,
  levelUpPlan,
  spellOnClassList,
  spellReadiness,
  unmetPrerequisites,
  type Ability,
  type Catalog,
  type Character,
  type FeatDef,
} from '@rpg/shared';
import { GrantChoices, SpellPickerModal, levelLabel, useSpells } from '../../Spells';
import { FeatPicks } from './BackgroundFields';

type Step = 'subclass' | 'features' | 'hp' | 'improve' | 'expertise' | 'invocation' | 'swap' | 'spells' | 'summary';
const STEP_NAMES: Record<Step, string> = {
  subclass: 'Alosztály',
  features: 'Újdonságok',
  hp: 'Életerő',
  improve: 'Képesség vagy feat',
  expertise: 'Szakértelem',
  invocation: 'Invokáció',
  swap: 'Cserék',
  spells: 'Varázslatok',
  summary: 'Összegzés',
};

/** The guided level-up of one level: only the steps this level asks for are shown. */
export function LevelUpModal({
  draft,
  catalog,
  onApply,
  onClose,
}: {
  draft: Character;
  catalog: Catalog;
  onApply: (p: Partial<Character>) => void;
  onClose: () => void;
}) {
  const [subclassId, setSubclassId] = useState('');
  const base = useMemo(() => levelUpPlan(draft, catalog), [draft, catalog]);
  const plan = useMemo(() => levelUpPlan(subclassId ? { ...draft, subclassId } : draft, catalog), [draft, subclassId, catalog]);
  const before = useMemo(() => deriveStats(draft, catalog), [draft, catalog]);
  const all = useSpells(draft.rulesetId, draft.worldId);
  const [index, setIndex] = useState(0);
  // the die is thrown once: going back to the average and to the roll again shows the same number
  const [die, setDie] = useState<number | null>(null);
  const [useRoll, setUseRoll] = useState(false);
  const [mode, setMode] = useState<'abilities' | 'feat' | ''>('');
  const [first, setFirst] = useState<Ability | ''>('');
  const [second, setSecond] = useState<Ability | ''>('');
  const [feat, setFeat] = useState('');
  const [featChoices, setFeatChoices] = useState(draft.featChoices);
  // the spells the feat taken now lets the hero choose (Fey Touched, Magic Initiate ...): what the picker made of the sheet's lists
  const [grantPart, setGrantPart] = useState<{ feat: string; spells?: string[]; spellPicks?: Character['spellPicks'] } | null>(null);
  const [expertise, setExpertise] = useState<string[]>([]);
  const [invPicks, setInvPicks] = useState<string[]>([]); // the new invocations of this level, one per free place
  const [spells, setSpells] = useState<string[]>([]);
  const [replace, setReplace] = useState('');
  const [picker, setPicker] = useState(false);
  // what the feats and the class let the hero swap on a level up: one spell picked for a feat (2024 Magic Initiate), one invocation
  const [pickSwap, setPickSwap] = useState<Record<string, { key: string; from: string; to: string }>>({});
  const [swapPicker, setSwapPicker] = useState('');
  const [invSwap, setInvSwap] = useState({ from: '', to: '' });

  const spellNamesNow = (draft.spells ?? []).map((id) => all?.find((s) => s.id === id)?.name ?? '');
  const pickSwaps = useMemo(() => (all ? levelUpPickSwaps(draft, { ...catalog, spells: all }) : []), [all, draft, catalog]);
  const droppable = droppableInvocations(draft, catalog, spellNamesNow);
  // the places the new level gives (2024 Warlock level 2: from 1 to 3), and any the hero left empty before
  const newInvocations = newInvocationPlaces(draft, plan.level, catalog);
  const invocation = invPicks.filter(Boolean);
  const subclasses = before.cls?.subclasses ?? [];
  const subclass = subclasses.find((s) => s.id === subclassId);
  // chosen late (a higher level than the class asks for): what the earlier levels of the subclass give comes now too
  const earlier = subclass?.features.filter((f) => f.level < plan.level) ?? [];
  const steps: Step[] = [
    ...(base.subclass ? (['subclass'] as const) : []),
    'features',
    'hp',
    ...(plan.improvement || plan.epic ? (['improve'] as const) : []),
    ...(plan.expertise ? (['expertise'] as const) : []),
    ...(newInvocations > 0 ? (['invocation'] as const) : []),
    ...(pickSwaps.length || droppable.length ? (['swap'] as const) : []),
    ...(plan.caster ? (['spells'] as const) : []),
    'summary',
  ];
  const step = steps[index];

  // two points: the same ability twice is +2, two different ones +1 each; no score goes above 20
  const raised: Partial<Record<Ability, number>> = {};
  if (mode === 'abilities') for (const a of [first, second]) if (a) raised[a] = (raised[a] ?? 0) + 1;
  const room = (a: Ability, already: number) => before.scores[a] + already < 20;

  const known = new Set(draft.feats ?? []);
  const offeredFeats = (of: (f: FeatDef) => boolean) =>
    offered(catalog.feats ?? [])
      .filter((f) => of(f) && !known.has(f.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  const feats = offeredFeats(
    (f) =>
      f.category !== 'invocation' &&
      f.category !== 'metamagic' &&
      f.category !== 'origin' &&
      (plan.epic || f.category !== 'epic') &&
      featKey(f.name) !== 'abilityscoreimprovement',
  );
  const later = { ...draft, level: plan.level };
  // a repeatable invocation (2024 Agonizing Blast, Eldritch Spear) may be taken again for another cantrip
  const invocations = offered(catalog.feats ?? [])
    .filter((f) => f.category === 'invocation' && (!known.has(f.id) || isRepeatable(f)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const spellNames = (draft.spells ?? []).map((id) => all?.find((s) => s.id === id)?.name ?? '');
  const spellList = useMemo(
    () =>
      (all ?? []).filter(
        (s) => s.level <= plan.maxSpellLevel && (!before.cls || spellOnClassList(s, before.cls.spellList ?? before.cls.name)) && !draft.spells?.includes(s.id),
      ),
    [all, plan.maxSpellLevel, before.cls, draft.spells],
  );
  // the class's spell table at the new level: how many new cantrips and spells (learned / into the book) come, one learned may be swapped
  const ready = useMemo(
    () => (all ? spellReadiness({ ...draft, level: plan.level, ...(subclassId ? { subclassId } : {}) }, { ...catalog, spells: all }) : null),
    [all, draft, plan.level, subclassId, catalog],
  );
  const readyBefore = useMemo(() => (all ? spellReadiness(draft, { ...catalog, spells: all }) : null), [all, draft, catalog]);
  const levelOf = (id: string) => all?.find((s) => s.id === id)?.level ?? 1;
  const learns = ready && ready.prep.mode !== 'list';
  const swaps = ready?.prep.mode === 'known' && ready.leveled.length > 0;
  const leveledMax = ready?.prep.mode === 'known' ? ready.limits.spells : ready?.prep.mode === 'book' ? ready.limits.book : undefined;
  const cantripRoom = ready?.limits.cantrips === undefined ? Infinity : Math.max(0, ready.limits.cantrips - ready.cantrips.length);
  const spellRoom = leveledMax === undefined ? Infinity : Math.max(0, leveledMax - ready!.leveled.length) + (replace ? 1 : 0);
  const newCantrips = spells.filter((id) => levelOf(id) === 0);
  const newSpells = spells.filter((id) => levelOf(id) > 0);
  const spellBlocked = (s: { id: string; level: number }) =>
    spells.includes(s.id)
      ? ''
      : s.level === 0
        ? newCantrips.length >= cantripRoom
          ? 'nincs több új trükk ezen a szinten'
          : ''
        : !learns && ready
          ? 'ez az osztály a teljes listájából készít fel: a lapon választod ki'
          : newSpells.length >= spellRoom
            ? 'nincs több új varázslat ezen a szinten'
            : '';
  const chosenFeat = catalog.feats?.find((f) => f.id === feat);
  const nameOfSpell = (id: string) => all?.find((s) => s.id === id)?.name ?? id;
  const nameOfFeat = (id: string) => catalog.feats?.find((f) => f.id === id)?.name ?? id;
  // the invocation taken in place of the one given up: not held, not the one picked new this level, its prerequisites met without the old one
  const heldNames = new Set((draft.feats ?? []).map((id) => nameOfFeat(id).toLowerCase()));
  const swapInvocations = invSwap.from
    ? invocations.filter(
        (f) =>
          !invocation.includes(f.id) &&
          !heldNames.has(f.name.toLowerCase()) &&
          !unmetPrerequisites(f, { ...later, feats: [...(draft.feats ?? []).filter((id) => id !== invSwap.from), ...invocation] }, catalog, spellNames).length,
      )
    : [];
  const swapping = pickSwaps.find((p) => p.grant === swapPicker);
  const swapChoice = swapping?.choices.find((c) => c.key === pickSwap[swapPicker]?.key);
  const pickSwapsDone = Object.values(pickSwap).filter((p) => p.from && p.to);
  const rolled = useRoll ? die : null;
  const hp = rolled ?? plan.average;
  const gained = Math.max(1, hp + plan.conMod);

  const canNext =
    step === 'subclass'
      ? !!subclass
      : step === 'improve'
        ? mode === 'abilities'
          ? !!first && !!second
          : mode === 'feat' && !!feat
        : step === 'expertise'
          ? expertise.length === Math.min(plan.expertise, before.skills.filter((s) => s.prof && !s.expert).length)
          : step === 'invocation'
            ? invocation.length >= newInvocations || !invocations.length
            : step === 'swap'
              ? !invSwap.from || !!invSwap.to
              : true;

  const apply = () => {
    const picked = [...(mode === 'feat' && feat ? [feat] : []), ...invocation];
    const patch = applyLevelUp({ ...draft, featChoices }, catalog, {
      hp,
      subclassId,
      abilities: raised,
      expertise,
      spells,
      ...(replace ? { replace } : {}),
      pickSwaps: pickSwapsDone,
      ...(invSwap.from && invSwap.to ? { invocationSwap: invSwap } : {}),
    });
    // the spells picked for the feat taken now (when it is still the one taken)
    const grant = mode === 'feat' && feat && grantPart?.feat === feat ? grantPart : null;
    const base = patch.spells ?? draft.spells ?? [];
    const granted = grant ? (grant.spells ?? []).filter((id) => !(draft.spells ?? []).includes(id) && !base.includes(id)) : [];
    onApply({
      ...patch,
      ...(grant ? { spells: [...base, ...granted], spellPicks: grant.spellPicks } : {}),
      ...(picked.length || patch.feats ? { feats: [...(patch.feats ?? draft.feats ?? []), ...picked], featChoices: patch.featChoices ?? featChoices } : {}),
    });
    onClose();
  };

  const abilitySelect = (value: Ability | '', set: (a: Ability | '') => void, already: Ability | '') => (
    <select value={value} onChange={(e) => set(e.target.value as Ability | '')}>
      <option value="">+1 …</option>
      {ABILITIES.map((a) => (
        <option key={a} value={a} disabled={!room(a, already === a ? 1 : 0)}>
          {ABILITY_NAMES[a]} ({before.scores[a]})
        </option>
      ))}
    </select>
  );

  return (
    <div className="modal-back top">
      <div className="modal modal-small">
        <div className="modal-head">
          <h2>
            ⬆ Szintlépés: {draft.level} → {plan.level}
          </h2>
          <button onClick={onClose}>✕ Mégse</button>
        </div>
        <div className="reward-body">
          <div className="steps">
            {steps.map((s, i) => (
              <span key={s} className={`step ${i === index ? 'on' : ''} ${i < index ? 'done' : ''}`}>
                {STEP_NAMES[s]}
              </span>
            ))}
          </div>

          {step === 'subclass' && (
            <>
              <select value={subclassId} aria-label="Alosztály" onChange={(e) => setSubclassId(e.target.value)}>
                <option value="">– válassz alosztályt –</option>
                {subclasses.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.source})
                  </option>
                ))}
              </select>
              {subclass?.features.map((f, i) => (
                <p key={i} className="sb-entry pre small">
                  <b>
                    {f.level}. szint – {f.name}.
                  </b>{' '}
                  {f.text}
                </p>
              ))}
            </>
          )}

          {step === 'features' && (
            <>
              {!earlier.length && !plan.features.length && <p className="muted">Ezen a szinten nincs új osztályképesség.</p>}
              {[...earlier, ...plan.features].map((f, i) => (
                <p key={i} className="sb-entry pre">
                  <b>{f.name}.</b> {f.text}
                </p>
              ))}
            </>
          )}

          {step === 'hp' && (
            <>
              <p>
                Kockád: d{plan.hitDie}, Állóképesség-módosító: {plan.conMod >= 0 ? '+' : ''}
                {plan.conMod}
              </p>
              <label className="inline">
                <input type="radio" name="hp" checked={!useRoll} onChange={() => setUseRoll(false)} /> Átlag ({plan.average})
              </label>
              <label className="inline">
                <input
                  type="radio"
                  name="hp"
                  checked={useRoll}
                  onChange={() => {
                    setDie((d) => d ?? 1 + Math.floor(Math.random() * plan.hitDie));
                    setUseRoll(true);
                  }}
                />{' '}
                Dobás
                {rolled !== null && `: ${rolled}`}
              </label>
              <p>
                <b>+{gained} HP</b>
              </p>
            </>
          )}

          {step === 'improve' && (
            <>
              <label className="inline">
                <input type="radio" name="improve" checked={mode === 'abilities'} onChange={() => setMode('abilities')} /> Képességnövelés (+2, vagy +1 és +1)
              </label>
              <label className="inline">
                <input type="radio" name="improve" checked={mode === 'feat'} onChange={() => setMode('feat')} /> Feat
              </label>
              {mode === 'abilities' && (
                <div className="btn-row">
                  {abilitySelect(first, setFirst, second)}
                  {abilitySelect(second, setSecond, first)}
                </div>
              )}
              {mode === 'feat' && (
                <>
                  <select value={feat} aria-label="Feat" onChange={(e) => setFeat(e.target.value)}>
                    <option value="">– válassz feat-et –</option>
                    {feats.map((f) => {
                      // the level reached now counts; the ability scores are the ones before this level's raise
                      const missing = unmetPrerequisites(f, later, catalog, spellNames, before.scores).join(', ');
                      return (
                        <option key={f.id} value={f.id} disabled={!!missing}>
                          {f.name} ({f.source}){f.prerequisite ? ` – ${f.prerequisite}` : ''}
                          {missing ? ` ✖ hiányzik: ${missing}` : ''}
                        </option>
                      );
                    })}
                  </select>
                  {chosenFeat && (
                    <>
                      <div className="btn-row">
                        <FeatPicks feat={chosenFeat} draft={{ ...draft, featChoices }} catalog={catalog} onChange={(p) => setFeatChoices(p.featChoices)} />
                      </div>
                      <GrantChoices
                        draft={{
                          ...later,
                          feats: [...(draft.feats ?? []), chosenFeat.id],
                          featChoices,
                          ...(grantPart?.feat === chosenFeat.id ? { spells: grantPart.spells, spellPicks: grantPart.spellPicks } : {}),
                        }}
                        catalog={catalog}
                        only={(key) => key === `feat:${chosenFeat.id}`}
                        onChange={(p) => setGrantPart({ feat: chosenFeat.id, spells: p.spells, spellPicks: p.spellPicks })}
                      />
                      <p className="pre small">{chosenFeat.text}</p>
                    </>
                  )}
                </>
              )}
            </>
          )}

          {step === 'expertise' && (
            <>
              <p className="muted small">Válassz {plan.expertise} jártas képzettséget: dupla jártasság.</p>
              {before.skills
                .filter((s) => s.prof && !s.expert)
                .map((s) => (
                  <label key={s.id} className="inline">
                    <input
                      type="checkbox"
                      checked={expertise.includes(s.id)}
                      disabled={!expertise.includes(s.id) && expertise.length >= plan.expertise}
                      onChange={(e) => setExpertise((l) => (e.target.checked ? [...l, s.id] : l.filter((x) => x !== s.id)))}
                    />
                    {s.name}
                  </label>
                ))}
            </>
          )}

          {step === 'invocation' && (
            <>
              <p className="muted small">
                {newInvocations > 1 ? `${newInvocations} új invokáció jár ezen a szinten.` : 'Új invokáció.'} A korábban választottak is számítanak az
                előfeltételekbe.
              </p>
              {Array.from({ length: newInvocations }, (_, i) => {
                const cur = invPicks[i] ?? '';
                // the earlier picks of this level count as held (a prerequisite, no second copy of the same)
                const before = invPicks.slice(0, i).filter(Boolean);
                const withEarlier = { ...later, feats: [...(draft.feats ?? []), ...before] };
                return (
                  <div key={i}>
                    <select
                      value={cur}
                      aria-label={`Invokáció ${i + 1}`}
                      onChange={(e) =>
                        setInvPicks((l) =>
                          Object.assign(
                            Array.from({ length: newInvocations }, (_, k) => l[k] ?? ''),
                            { [i]: e.target.value },
                          ).slice(0, i + 1),
                        )
                      }
                    >
                      <option value="">– válassz –</option>
                      {invocations
                        .filter((f) => !before.includes(f.id) || isRepeatable(f))
                        .map((f) => {
                          const missing = unmetPrerequisites(f, withEarlier, catalog, spellNames).join(', ');
                          return (
                            <option key={f.id} value={f.id} disabled={!!missing}>
                              {f.name}
                              {missing ? ` ✖ hiányzik: ${missing}` : ''}
                            </option>
                          );
                        })}
                    </select>
                    {cur && <p className="pre small">{catalog.feats?.find((f) => f.id === cur)?.text}</p>}
                  </div>
                );
              })}
            </>
          )}

          {step === 'swap' && (
            <>
              {pickSwaps.map((p) => {
                const cur = pickSwap[p.grant];
                return (
                  <div key={p.grant} className="btn-row">
                    <label className="small">
                      <b>{p.label}:</b> egy választott varázslatát lecserélheted (azonos szintűre, ugyanarról a listáról){' '}
                      <select
                        value={cur?.from ? `${cur.key}::${cur.from}` : ''}
                        aria-label={`${p.label}: lecserélt varázslat`}
                        onChange={(e) => {
                          const [key, from] = e.target.value.split('::');
                          setPickSwap((m) => ({ ...m, [p.grant]: { key: key ?? '', from: from ?? '', to: '' } }));
                        }}
                      >
                        <option value="">– nem cserélek –</option>
                        {p.choices.flatMap((c) =>
                          c.picked.map((id) => (
                            <option key={`${c.key}::${id}`} value={`${c.key}::${id}`}>
                              {nameOfSpell(id)}
                            </option>
                          )),
                        )}
                      </select>
                    </label>
                    {cur?.from && <button onClick={() => setSwapPicker(p.grant)}>{cur.to ? `→ ${nameOfSpell(cur.to)}` : 'Új választása…'}</button>}
                  </div>
                );
              })}
              {droppable.length > 0 && (
                <div className="btn-row">
                  <label className="small">
                    Egy invokációt lecserélheted:{' '}
                    <select value={invSwap.from} aria-label="Lecserélt invokáció" onChange={(e) => setInvSwap({ from: e.target.value, to: '' })}>
                      <option value="">– nem cserélek –</option>
                      {droppable.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {invSwap.from && (
                    <select value={invSwap.to} aria-label="Új invokáció" onChange={(e) => setInvSwap((v) => ({ ...v, to: e.target.value }))}>
                      <option value="">– helyette –</option>
                      {swapInvocations.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
              {invSwap.to && <p className="pre small">{catalog.feats?.find((f) => f.id === invSwap.to)?.text}</p>}
            </>
          )}

          {step === 'spells' && (
            <>
              <p>
                Varázshelyek:{' '}
                {plan.slots
                  .map((n, i) => (n ? `${i + 1}. szint: ${n}${n !== plan.slotsBefore[i] ? ` (eddig ${plan.slotsBefore[i]})` : ''}` : ''))
                  .filter(Boolean)
                  .join(' · ') || 'nincs'}
              </p>
              {ready ? (
                <p className="muted small">
                  {[
                    ready.limits.cantrips !== undefined && `Új trükk: ${newCantrips.length}/${cantripRoom}`,
                    ready.prep.mode === 'known' && `Új varázslat: ${newSpells.length}/${spellRoom}`,
                    ready.prep.mode === 'book' && `A varázskönyvbe: ${newSpells.length}/${spellRoom}`,
                    ready.prep.mode !== 'known' &&
                      ready.limits.spells !== undefined &&
                      `Előkészíthető: ${readyBefore?.limits.spells ?? 0} → ${ready.limits.spells}${ready.prep.mode === 'list' ? ' (a lapon választod ki, a következő hosszú pihenőnél lép életbe)' : ''}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}{' '}
                  (legfeljebb {levelLabel(plan.maxSpellLevel)})
                </p>
              ) : (
                <p className="muted small">
                  Vedd fel az új varázslataidat (legfeljebb {levelLabel(plan.maxSpellLevel)}); a darabszámot az osztályod szabálya adja.
                </p>
              )}
              {swaps && (
                <label className="small">
                  Egy tanult varázslatot lecserélhetsz:{' '}
                  <select value={replace} aria-label="Lecserélt varázslat" onChange={(e) => setReplace(e.target.value)}>
                    <option value="">– nem cserélek –</option>
                    {ready!.leveled.map((id) => (
                      <option key={id} value={id}>
                        {all?.find((s) => s.id === id)?.name ?? id}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {spells.map((id) => (
                <div key={id} className="equip-row">
                  <b className="grow">{all?.find((s) => s.id === id)?.name}</b>
                  <button className="danger" onClick={() => setSpells((l) => l.filter((x) => x !== id))}>
                    ✕
                  </button>
                </div>
              ))}
              <button onClick={() => setPicker(true)}>✨ Varázslat felvétele…</button>
            </>
          )}

          {step === 'summary' && (
            <ul>
              <li>
                Szint: {draft.level} → <b>{plan.level}</b>
              </li>
              <li>HP: +{gained}</li>
              {subclass && <li>Alosztály: {subclass.name}</li>}
              {Object.entries(raised).map(([a, n]) => (
                <li key={a}>
                  {ABILITY_NAMES[a as Ability]} +{n}
                </li>
              ))}
              {mode === 'feat' && chosenFeat && <li>Feat: {chosenFeat.name}</li>}
              {invocation.length > 0 && <li>Invokáció: {invocation.map((id) => catalog.feats?.find((f) => f.id === id)?.name).join(', ')}</li>}
              {expertise.length > 0 && <li>Szakértelem: {expertise.map((id) => before.skills.find((s) => s.id === id)?.name).join(', ')}</li>}
              {spells.length > 0 && <li>Új varázslatok: {spells.map((id) => all?.find((s) => s.id === id)?.name).join(', ')}</li>}
              {replace && <li>Lecserélve: {all?.find((s) => s.id === replace)?.name}</li>}
              {pickSwapsDone.map((p) => (
                <li key={p.key}>
                  Csere: {nameOfSpell(p.from)} → {nameOfSpell(p.to)}
                </li>
              ))}
              {invSwap.from && invSwap.to && (
                <li>
                  Invokáció csere: {nameOfFeat(invSwap.from)} → {nameOfFeat(invSwap.to)}
                </li>
              )}
            </ul>
          )}

          <div className="btn-row">
            <button disabled={index === 0} onClick={() => setIndex(index - 1)}>
              ← Vissza
            </button>
            <span className="grow" />
            {step === 'summary' ? (
              <button className="primary" onClick={apply}>
                ✔ Szintet lépek
              </button>
            ) : (
              <button className="primary" disabled={!canNext} onClick={() => setIndex(index + 1)}>
                Tovább →
              </button>
            )}
          </div>
        </div>
      </div>
      {picker && (
        <SpellPickerModal
          spells={spellList}
          title="Új varázslatok"
          picked={new Set(spells)}
          blocked={spellBlocked}
          onPick={(s) => !spellBlocked(s) && setSpells((l) => (l.includes(s.id) ? l.filter((x) => x !== s.id) : [...l, s.id]))}
          onClose={() => setPicker(false)}
        />
      )}
      {swapping && swapChoice && (
        <SpellPickerModal
          spells={(all ?? []).filter((s) => fitsChoice(s, swapChoice.choice) && !swapChoice.picked.some((id) => id === s.id || nameOfSpell(id) === s.name))}
          title={`${swapping.label}: csere`}
          picked={new Set(pickSwap[swapping.grant]?.to ? [pickSwap[swapping.grant].to] : [])}
          onPick={(s) => {
            setPickSwap((m) => ({ ...m, [swapping.grant]: { ...m[swapping.grant], to: s.id } }));
            setSwapPicker('');
          }}
          onClose={() => setSwapPicker('')}
        />
      )}
    </div>
  );
}
