import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  offered,
  ABILITIES,
  ABILITY_NAMES,
  POINT_BUY_BUDGET,
  POINT_BUY_MAX,
  POINT_BUY_MIN,
  SKILLS,
  STANDARD_ARRAY,
  type Ability,
  type Catalog,
  type Character,
  type EquipmentItem,
  type GearEntry,
  type ItemDef,
  deriveStats,
  subclassDue,
  emptyCharacter,
  backgroundGear,
  backgroundToolChoice,
  findGearItem,
  gearName,
  equipmentFromItem,
  handItems,
  takeInHand,
  fmtMod,
  pointBuyCost,
  pointBuySpent,
  rollAbilityPool,
  withSubrace,
} from '@rpg/shared';
import { api } from '../../api';
import { SpellBook } from '../../Spells';
import { ItemPickerModal } from '../../Items';

type Method = 'standard' | 'pointbuy' | 'roll';
import { BackgroundPicker, FeatField, type CreationPicks } from './BackgroundFields';
import { ClassGearFields, chosenClassGear, type ClassPicks } from './ClassGearFields';
const STEPS = ['Szabálykönyv', 'Faj', 'Háttér', 'Osztály', 'Képességek', 'Feat-ek', 'Képzettségek', 'Felszerelés', 'Varázslatok', 'Összegzés'];

const blank = (): Record<Ability, number | null> => ({ str: null, dex: null, con: null, int: null, wis: null, cha: null });

/**
 * Step-by-step character creation for a rulebook: rulebook + name -> race -> background and backstory -> class -> ability scores
 * (standard array, point buy or rolled) -> skills -> equipment -> summary. The result is created in the account
 * and can be refined on the full sheet afterwards.
 */
export function CharacterWizard({
  rulesetId,
  worldId,
  onCreated,
  onCancel,
  stepsSlot,
}: {
  rulesetId: string;
  worldId?: string;
  onCreated: (c: Character) => void;
  onCancel: () => void;
  stepsSlot?: HTMLElement | null;
}) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [raceId, setRaceId] = useState('');
  const [subraceId, setSubraceId] = useState('');
  const [classId, setClassId] = useState('');
  const [subclassId, setSubclassId] = useState('');
  const [background, setBackground] = useState<Partial<Character> & CreationPicks>({}); // the background and what was chosen with it
  const [method, setMethod] = useState<Method>('standard');
  const [assigned, setAssigned] = useState<Record<Ability, number | null>>(blank());
  const [pool, setPool] = useState<number[]>([...STANDARD_ARRAY]); // values to distribute (standard array / rolled)
  const [bought, setBought] = useState<Record<Ability, number>>({ str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 });
  const [skills, setSkills] = useState<string[]>([]);
  const [equipment, setEquipment] = useState<EquipmentItem[]>([]);
  const [classPicks, setClassPicks] = useState<ClassPicks>({ options: {}, entries: {} }); // the class's starting equipment
  const [pickerOpen, setPickerOpen] = useState(false);
  // the spells: the class's cantrips and spells, the picks the race and the feats ask for (Magic Initiate, Fey Touched ...)
  const [spellPart, setSpellPart] = useState<Pick<Character, 'spells' | 'spellPicks' | 'prepared' | 'pendingPrepared'>>({});
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [items, setItems] = useState<ItemDef[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setCatalog(null);
    setItems(null);
    setRaceId('');
    setClassId('');
    setBackground({});
    setSkills([]);
    setEquipment([]);
    setClassPicks({ options: {}, entries: {} });
    setSpellPart({});
    api
      .catalog(rulesetId, worldId)
      .then(setCatalog)
      .catch(() => setCatalog({ races: [], classes: [], monsters: [], items: [], spells: [] }));
    api
      .itemsFor(rulesetId, worldId)
      .then(setItems)
      .catch(() => setItems([]));
  }, [rulesetId, worldId]);

  // another class or race: the spells chosen for the old one go
  useEffect(() => setSpellPart({}), [classId, raceId, subraceId]);

  const baseRace = catalog?.races.find((r) => r.id === raceId);
  const subraces = baseRace?.subraces ?? [];
  // the race as it is with the chosen subrace or lineage (its bonuses, traits and spells)
  const race = baseRace && withSubrace(baseRace, subraceId);
  const cls = catalog?.classes.find((k) => k.id === classId);

  // ability scores according to the chosen method
  const scores: Record<Ability, number | null> = method === 'pointbuy' ? bought : assigned;
  const complete = ABILITIES.every((a) => scores[a] !== null);
  const spent = pointBuySpent(ABILITIES.map((a) => bought[a]));
  const abilitiesOk = method === 'pointbuy' ? spent <= POINT_BUY_BUDGET : complete;

  const switchMethod = (m: Method) => {
    setMethod(m);
    setAssigned(blank());
    setPool(m === 'roll' ? rollAbilityPool() : [...STANDARD_ARRAY]);
  };

  const used = ABILITIES.map((a) => assigned[a]).filter((v): v is number => v !== null);
  const available = (current: number | null) => {
    // a pool value may appear several times (rolled duplicates): count how many are still free
    const free = [...pool];
    for (const v of used) {
      const i = free.indexOf(v);
      if (i >= 0) free.splice(i, 1);
    }
    return current !== null ? [current, ...free].sort((x, y) => y - x) : free.sort((x, y) => y - x);
  };

  const skillOptions = useMemo(() => (cls ? (cls.skillOptions.length ? SKILLS.filter((s) => cls.skillOptions.includes(s.id)) : SKILLS) : []), [cls]);
  const skillLimit = cls?.skillCount ?? 0;

  // what the chosen background brings: its tool kind and the equipment of option A or B
  const chosenBackground = catalog?.backgrounds?.find((b) => b.id === background.backgroundId);
  const toolChoice = backgroundToolChoice(chosenBackground);
  const gearOptions = backgroundGear(chosenBackground);
  // the skills the background and its feat already give: greyed out at the class's skills (a second pick of them gives nothing)
  const skillsGiven = new Set([...(chosenBackground?.skills ?? []), ...Object.values(background.featChoices ?? {}).flatMap((c) => c.skills ?? [])]);
  const gear = gearOptions.length === 1 ? gearOptions[0] : gearOptions.find((o) => o.key === background.backgroundGear);
  const picksOk = !gear || gear.items.every((e, at) => !e.choices || !!background.gearPicks?.[at]);
  const classGear = chosenClassGear(cls, classPicks);
  // what the background and the class give, as pieces of the sheet (an armor or shield is put on if none is worn yet)
  const [gearItems, classItems] = useMemo(() => {
    const made: EquipmentItem[] = [];
    const build = (entries: [GearEntry, string][], prefix: string) =>
      entries.map(([entry, name], at) => {
        const found = findGearItem(name, items ?? []);
        const id = `${prefix}${at}`;
        const base: EquipmentItem = found
          ? { ...equipmentFromItem(found, [...equipment, ...made], id), name: prefix === 'bg' ? name : found.name }
          : { id, name, qty: 1, kind: 'item', equipped: false, ac: 0, dexCap: null };
        const piece = { ...base, qty: entry.qty };
        made.push(piece);
        return piece;
      });
    const fromBackground = build(
      (gear?.items ?? []).map((e, at) => [e, gearName((e.choices && background.gearPicks?.[at]) || e.name, toolChoice?.kind, background.backgroundTool)]),
      'bg',
    );
    return [fromBackground, build(classGear.entries, 'cls')];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- classGear comes from cls and classPicks
  }, [gear, toolChoice?.kind, background.backgroundTool, background.gearPicks, items, equipment, cls, classPicks]);
  const gold = (gear?.gp ?? 0) + classGear.gp;

  const draft: Character & CreationPicks = useMemo(() => {
    const c = emptyCharacter('draft', null, rulesetId);
    c.name = name.trim() || 'Új karakter';
    c.raceId = raceId;
    if (subraces.some((s) => s.id === subraceId)) c.subraceId = subraceId;
    c.classId = classId;
    if (catalog?.classes.find((k) => k.id === classId)?.subclasses?.some((s) => s.id === subclassId)) c.subclassId = subclassId;
    for (const a of ABILITIES) c.abilities[a] = scores[a] ?? 10;
    c.skillProf = skills;
    c.equipment = [...equipment, ...classItems, ...gearItems];
    if (gold) c.coins = { gp: gold };
    return { ...c, ...background, ...spellPart };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scores come from assigned/bought/method, subraces from catalog/raceId
  }, [
    rulesetId,
    name,
    raceId,
    subraceId,
    classId,
    subclassId,
    catalog,
    assigned,
    bought,
    method,
    skills,
    equipment,
    background,
    gearItems,
    classItems,
    gold,
    spellPart,
  ]);
  const derived = useMemo(() => (catalog ? deriveStats(draft, catalog) : null), [draft, catalog]);

  // a background has to be chosen wherever the rulebooks of the table have any
  const backgroundOk =
    !!catalog &&
    (!catalog.backgrounds?.length || catalog.backgrounds.some((b) => b.id === background.backgroundId)) &&
    (!toolChoice || (toolChoice.gearOnly && background.backgroundGear === 'B') || !!background.backgroundTool) &&
    (!gearOptions.length || !!gear) &&
    picksOk;
  /** Whether each step is done well enough to go on from it: the steps are clickable, a jump ahead needs every step on the way to be. */
  const stepOk = [
    !!rulesetId && name.trim().length > 0,
    !!race && (!subraces.length || subraces.some((s) => s.id === subraceId)),
    backgroundOk,
    // a class that chooses its subclass at the 1st level asks for it here
    !!cls && (!subclassDue(cls, 1) || cls.subclasses!.some((s) => s.id === subclassId)),
    abilitiesOk,
    true, // the feats (origin feat, invocations) may be taken later too; the server keeps to the limits
    skills.length === Math.min(skillLimit, skillOptions.length),
    classGear.complete,
    true, // the spells: the sheet keeps to the class's table, what is left out can be taken there later
    true,
  ];
  const canNext = stepOk[step];
  const canGo = (to: number) => to <= step || stepOk.slice(step, to).every(Boolean);

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const { id: _id, ownerId: _o, rulesetId: _r, backgroundGear: _g, gearPicks: _p, ...rest } = draft;
      onCreated(await api.createCharacter(rulesetId, { ...rest, level: 1 }, worldId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const catalogEmpty = catalog !== null && !catalog.races.length && !catalog.classes.length;

  // the steps: at the top of the dialog when it gave a place for them (above the world and the rule book), else here
  const stepBar = (
    <div className="steps">
      {STEPS.map((s, i) => (
        <button
          key={s}
          type="button"
          className={`step ${i === step ? 'on' : ''} ${i < step ? 'done' : ''}`}
          disabled={!canGo(i)}
          aria-current={i === step ? 'step' : undefined}
          title={canGo(i) ? `Ugrás: ${s}` : 'Előbb töltsd ki a korábbi lépéseket'}
          onClick={() => setStep(i)}
        >
          {i + 1}. {s}
        </button>
      ))}
    </div>
  );

  return (
    <div className="wizard">
      {stepsSlot ? createPortal(stepBar, stepsSlot) : stepBar}

      <div className="wizard-body">
        {step === 0 && (
          <div className="form narrow-form">
            {catalogEmpty && <p className="error small">Ehhez a szabálykönyvhöz még nincs importált faj vagy osztály (lásd README, importer).</p>}
            <label>
              A karakter neve
              <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </label>
          </div>
        )}

        {step === 1 && (
          <div className="pick-grid">
            {offered(catalog?.races ?? []).map((r) => (
              <button
                key={r.id}
                className={`pick ${raceId === r.id ? 'sel' : ''}`}
                onClick={() => {
                  setRaceId(r.id);
                  if (r.id !== raceId) setSubraceId('');
                }}
              >
                <b>{r.name}</b>
                <span className="muted small">
                  Sebesség {r.speed} láb · {r.size ?? 'M'}
                  {Object.keys(r.abilityBonus).length
                    ? ` · ${Object.entries(r.abilityBonus)
                        .map(([k, v]) => `${ABILITY_NAMES[k as Ability].slice(0, 3)} ${fmtMod(v as number)}`)
                        .join(', ')}`
                    : ''}
                </span>
              </button>
            ))}
            {!catalog && <p className="muted">Betöltés…</p>}
            {race && (
              <div className="pick-detail">
                <h3>{race.name}</h3>
                {subraces.length > 0 && (
                  <label>
                    Alfaj / leszármazási ág
                    <select value={subraceId} onChange={(e) => setSubraceId(e.target.value)}>
                      <option value="">válassz…</option>
                      {subraces.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                          {Object.keys(s.abilityBonus).length
                            ? ` (${Object.entries(s.abilityBonus)
                                .map(([k, v]) => `${ABILITY_NAMES[k as Ability].slice(0, 3)} ${fmtMod(v as number)}`)
                                .join(', ')})`
                            : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {!Object.keys(race.abilityBonus).length && (
                  <p className="muted small">Ennek a fajnak nincs fix képességbónusza (a 2024-es szabályok szerint a háttér adja).</p>
                )}
                {race.traits.map((t, i) => (
                  <p key={i} className="sb-entry">
                    <b>{t.name}.</b> {t.text}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        {step === 2 && catalog && (
          <>
            <BackgroundPicker catalog={catalog} draft={draft} onChange={(p) => setBackground((b) => ({ ...b, ...p }))} />
            <label>
              Előtörténet
              <textarea
                rows={5}
                maxLength={4000}
                value={background.backstory ?? ''}
                placeholder="Honnan jött, mi hajtja, kit hagyott maga mögött…"
                onChange={(e) => setBackground((b) => ({ ...b, backstory: e.target.value }))}
              />
            </label>
          </>
        )}

        {step === 3 && (
          <div className="pick-grid">
            {offered(catalog?.classes ?? []).map((k) => (
              <button
                key={k.id}
                className={`pick ${classId === k.id ? 'sel' : ''}`}
                onClick={() => {
                  setClassId(k.id);
                  setSkills([]);
                  if (k.id !== classId) setClassPicks({ options: {}, entries: {} });
                }}
              >
                <b>{k.name}</b>
                <span className="muted small">
                  d{k.hitDie} · mentők: {k.saves.map((s) => ABILITY_NAMES[s].slice(0, 3)).join(', ')}
                  {k.spellcasting ? ` · varázslás (${ABILITY_NAMES[k.spellcasting].slice(0, 3)})` : ''}
                </span>
              </button>
            ))}
            {!catalog && <p className="muted">Betöltés…</p>}
            {cls && (
              <div className="pick-detail">
                <h3>{cls.name}</h3>
                {subclassDue(cls, 1) && (
                  <label>
                    Alosztály
                    <select value={subclassId} onChange={(e) => setSubclassId(e.target.value)}>
                      <option value="">– válassz –</option>
                      {cls.subclasses!.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.source})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <p className="small">
                  Életerő kocka: d{cls.hitDie} · képzettségek: {cls.skillCount} választható
                </p>
                {cls.features
                  .filter((f) => f.level === 1)
                  .map((f, i) => (
                    <p key={i} className="sb-entry">
                      <b>{f.name}.</b> {f.text}
                    </p>
                  ))}
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div>
            <div className="tabs">
              {(
                [
                  ['standard', 'Standard tömb'],
                  ['pointbuy', 'Pontvásárlás'],
                  ['roll', 'Dobás (4d6, a legkisebb elhagyva)'],
                ] as [Method, string][]
              ).map(([m, label]) => (
                <button key={m} className={method === m ? 'primary' : ''} onClick={() => switchMethod(m)}>
                  {label}
                </button>
              ))}
            </div>
            {method === 'pointbuy' && (
              <p className="small">
                Pontok: <b className={spent > POINT_BUY_BUDGET ? 'error' : 'gold'}>{POINT_BUY_BUDGET - spent}</b> / {POINT_BUY_BUDGET} maradt (értékek{' '}
                {POINT_BUY_MIN}–{POINT_BUY_MAX})
              </p>
            )}
            {method === 'roll' && (
              <p className="small">
                Dobott értékek: <b>{pool.join(', ')}</b>{' '}
                <button
                  onClick={() => {
                    setPool(rollAbilityPool());
                    setAssigned(blank());
                  }}
                >
                  🎲 Újradobás
                </button>
              </p>
            )}
            {method === 'standard' && (
              <p className="small">
                Értékek: <b>{STANDARD_ARRAY.join(', ')}</b> – oszd ki a képességek között.
              </p>
            )}
            <div className="abilities">
              {ABILITIES.map((a) => {
                const base = scores[a];
                const final = (base ?? 10) + (race?.abilityBonus[a] ?? 0);
                return (
                  <div key={a} className="ability">
                    <span className="muted small">{ABILITY_NAMES[a]}</span>
                    {method === 'pointbuy' ? (
                      <span className="row">
                        <button disabled={bought[a] <= POINT_BUY_MIN} onClick={() => setBought((b) => ({ ...b, [a]: b[a] - 1 }))}>
                          −
                        </button>
                        <b className="big">{bought[a]}</b>
                        <button
                          disabled={bought[a] >= POINT_BUY_MAX || spent - pointBuyCost(bought[a]) + pointBuyCost(bought[a] + 1) > POINT_BUY_BUDGET}
                          onClick={() => setBought((b) => ({ ...b, [a]: b[a] + 1 }))}
                        >
                          +
                        </button>
                      </span>
                    ) : (
                      <select
                        value={assigned[a] ?? ''}
                        onChange={(e) => setAssigned((s) => ({ ...s, [a]: e.target.value === '' ? null : Number(e.target.value) }))}
                      >
                        <option value="">–</option>
                        {available(assigned[a]).map((v, i) => (
                          <option key={`${v}-${i}`} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    )}
                    <span className="muted small">
                      végső: {base === null ? '–' : final} ({base === null ? '–' : fmtMod(Math.floor((final - 10) / 2))})
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {step === 7 && gear && (
          <p className="muted small">
            A háttérből{gearOptions.length > 1 ? ` (a ${gear.key} lehetőség)` : ''}:{' '}
            {gearItems.map((e) => (e.qty > 1 ? `${e.qty}× ${e.name}` : e.name)).join(', ') || '–'}
            {gear.gp ? ` · ${gear.gp} GP` : ''}
          </p>
        )}
        {step === 5 && catalog && (
          <div className="wizard-feats">
            <p className="muted small">
              A háttér featje magától jár. Ha az osztályod, a fajod vagy egy feat továbbiakat ad (pl. Warlock: Eldritch Invocation, Variant Human: egy feat),
              itt választhatod ki őket; később a lapon is lehet.
            </p>
            <FeatField catalog={catalog} draft={{ ...draft, ...(worldId ? { worldId } : {}) }} onChange={(p) => setBackground((b) => ({ ...b, ...p }))} />
          </div>
        )}

        {step === 6 && (
          <div>
            <p className="small">
              Válassz <b>{Math.min(skillLimit, skillOptions.length)}</b> képzettséget az osztályodhoz ({cls?.name}). Kiválasztva: <b>{skills.length}</b>.
            </p>
            <div className="skills">
              {skillOptions.map((s) => {
                const on = skills.includes(s.id);
                const given = !on && skillsGiven.has(s.id);
                return (
                  <label
                    key={s.id}
                    className={`skill ${on ? 'on' : ''} ${given ? 'given' : ''}`}
                    title={given ? 'Ezt már megkaptad a háttérből vagy a feattől.' : undefined}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={!on && (given || skills.length >= skillLimit)}
                      onChange={() => setSkills((l) => (on ? l.filter((x) => x !== s.id) : [...l, s.id]))}
                    />
                    <span className="grow">
                      {s.name}
                      {given ? ' (már megvan)' : ''}
                    </span>
                    <span className="muted small">{ABILITY_NAMES[s.ability].slice(0, 3)}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {step === 7 && (
          <div>
            {cls && <ClassGearFields cls={cls} picks={classPicks} onChange={setClassPicks} />}
            <p className="small">Bármi mást a katalógusból vehetsz fel (később a lapon bármikor módosítható).</p>
            <div className="equip">
              {equipment.map((e) => (
                <div key={e.id} className="equip-row">
                  <span className="grow">
                    {e.name}
                    {e.kind === 'armor' ? ` (AC ${e.ac})` : e.kind === 'shield' ? ` (+${e.ac} AC)` : ''}
                  </span>
                  {(e.kind === 'armor' || handItems([e], items ?? []).length > 0) && (
                    <label className="inline small" title="Az AC csak a felvett páncélt és pajzsot számolja; harcban a kézben lévő fegyverrel támadsz">
                      <input type="checkbox" checked={e.equipped} onChange={(ev) => setEquipment((l) => takeInHand(l, e.id, ev.target.checked, items ?? []))} />{' '}
                      {e.kind === 'item' ? 'kézben' : 'felvéve'}
                    </label>
                  )}
                  <button className="danger" onClick={() => setEquipment((l) => l.filter((x) => x.id !== e.id))}>
                    ✕
                  </button>
                </div>
              ))}
              {!equipment.length && <p className="muted small">Még nincs kiválasztott tárgy.</p>}
              <button onClick={() => setPickerOpen(true)}>🎒 Katalógusból</button>
            </div>
          </div>
        )}

        {step === 8 && catalog && (
          <div className="wizard-spells">
            <p className="muted small">
              A trükkök és varázslatok az osztályod táblája szerint (a számlálók mutatják, mennyi jár), valamint amit a fajod és a featjeid adnak, vagy
              választani engednek.
            </p>
            <SpellBook
              draft={{ ...draft, ...(worldId ? { worldId } : {}) }}
              catalog={catalog}
              creating
              onChange={(p) =>
                setSpellPart((s) => ({
                  ...s,
                  ...('spells' in p ? { spells: p.spells } : {}),
                  ...('spellPicks' in p ? { spellPicks: p.spellPicks } : {}),
                  ...('prepared' in p ? { prepared: p.prepared } : {}),
                  ...('pendingPrepared' in p ? { pendingPrepared: p.pendingPrepared } : {}),
                }))
              }
            />
          </div>
        )}

        {step === 9 && derived && (
          <div>
            <h3>
              {draft.name} – {race?.name}
              {subraces.find((s) => s.id === subraceId) ? ` (${subraces.find((s) => s.id === subraceId)!.name})` : ''} {cls?.name}
            </h3>
            <div className="stats">
              <div className="stat">
                <span className="muted small">Max HP</span>
                <b className="big">{derived.maxHp}</b>
              </div>
              <div className="stat">
                <span className="muted small">AC</span>
                <b className="big">{derived.ac}</b>
              </div>
              <div className="stat">
                <span className="muted small">Sebesség</span>
                <b className="big">{derived.speed}</b>
              </div>
              <div className="stat">
                <span className="muted small">Kezdeményezés</span>
                <b className="big">{fmtMod(derived.initiative)}</b>
              </div>
              {derived.spellSaveDc !== undefined && (
                <div className="stat">
                  <span className="muted small">Varázs DC</span>
                  <b className="big">{derived.spellSaveDc}</b>
                </div>
              )}
            </div>
            <p className="small">
              Képességek: {ABILITIES.map((a) => `${ABILITY_NAMES[a].slice(0, 3)} ${derived.scores[a]} (${fmtMod(derived.mods[a])})`).join(' · ')}
            </p>
            <p className="small">Képzettségek: {skills.map((s) => SKILLS.find((x) => x.id === s)?.name).join(', ') || '–'}</p>
            <p className="small">
              Feat-ek:{' '}
              {[
                catalog?.backgrounds?.find((b) => b.id === draft.backgroundId)?.feat,
                ...(draft.feats ?? []).map((id) => catalog?.feats?.find((f) => f.id === id)?.name ?? id),
              ]
                .filter(Boolean)
                .join(', ') || '–'}
            </p>
            {!!draft.spells?.length && <p className="small">Varázslatok: {draft.spells.length} (a lapon a Varázslatok résznél)</p>}
            <p className="small">
              Felszerelés: {draft.equipment.map((e) => (e.qty > 1 ? `${e.qty}× ${e.name}` : e.name)).join(', ') || '–'}
              {gold ? ` · ${gold} GP` : ''}
            </p>
            {error && <p className="error">{error}</p>}
          </div>
        )}
      </div>

      <div className="btn-row wizard-nav">
        <button onClick={onCancel}>Mégse</button>
        <span className="grow" />
        <button disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
          ← Vissza
        </button>
        {step < STEPS.length - 1 ? (
          <button className="primary" disabled={!canNext} onClick={() => setStep((s) => s + 1)}>
            Tovább →
          </button>
        ) : (
          <button className="primary" disabled={busy} onClick={create}>
            ✔ Karakter létrehozása
          </button>
        )}
      </div>

      {pickerOpen && (
        <ItemPickerModal
          items={items}
          title="Kezdő felszerelés"
          onClose={() => setPickerOpen(false)}
          onPick={(i) => setEquipment((l) => [...l, equipmentFromItem(i, l, Math.random().toString(36).slice(2, 8))])}
        />
      )}
    </div>
  );
}
