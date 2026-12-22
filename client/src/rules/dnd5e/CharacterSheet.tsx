import { useEffect, useMemo, useState } from 'react';
import { PortraitEditor } from '../../Portrait';
import { SpellBook } from '../../Spells';
import { BackgroundField, FeatField } from './BackgroundFields';
import { LanguageField } from './LanguageField';
import { MasteryField } from './MasteryField';
import { DefenseLine } from './DefenseLine';
import { OptionsField } from './OptionsField';
import { OrderField } from './OrderField';
import {
  acOf,
  offered,
  ABILITIES,
  ABILITY_NAMES,
  ATTUNE_MAX,
  itemMagicInfo,
  lacksBase,
  magicPlus,
  type Ability,
  type Catalog,
  type Character,
  type EquipmentItem,
  type ItemDef,
  type RoomView,
  deriveStats,
  getRuleset,
  equipmentFromItem,
  handItems,
  keptChoices,
  takeInHand,
  fmtMod,
  canLevelUp,
  MENTAL,
  raceAsksCastAbility,
  raceOf,
} from '@rpg/shared';
import { ItemDetail, ItemPickerModal } from '../../Items';
import { Purse } from '../../Purse';
import { History } from '../../History';
import { LevelUpModal } from './LevelUp';
import { effectsOf, EffectList } from './Effects';
import { SubclassField } from './SubclassField';

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

/** Where a skill the hero did not tick comes from: the background, or a feat whose picks hold it (those are changed at the feat). */
export function skillSource(draft: Character, catalog: Catalog, skill: string): { name: string; feat: boolean } | undefined {
  const background = catalog.backgrounds?.find((b) => b.id === draft.backgroundId);
  if (background?.skills.includes(skill)) return { name: background.name, feat: false };
  const featId = Object.entries(draft.featChoices ?? {}).find(([, c]) => c.skills?.includes(skill))?.[0];
  if (featId) return { name: catalog.feats?.find((f) => f.id === featId)?.name ?? 'Feat', feat: true };
  return undefined;
}

export function Num({
  value,
  onChange,
  min,
  max,
  width = 56,
  disabled,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  width?: number;
  disabled?: boolean;
  label?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText(String(value));
  }, [value]);
  const commit = () => {
    const n = Number(text);
    if (text.trim() !== '' && Number.isFinite(n)) onChange(Math.round(n));
    else setText(String(value));
  };
  return (
    <input
      className="num"
      style={{ width }}
      type="number"
      disabled={disabled}
      aria-label={label}
      value={text}
      min={min}
      max={max}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

/** The editable character sheet (shared by the account's character library and the in-adventure sheet). */
export function CharacterSheet({
  draft,
  saved,
  catalog,
  items,
  onChange,
  onCommit,
  onPortrait,
  dm,
  view,
}: {
  draft: Character;
  saved?: Character;
  catalog: Catalog;
  items: ItemDef[] | null;
  onChange: (p: Partial<Character>) => void;
  onCommit?: (p: Partial<Character>) => void;
  onPortrait?: (file: string | null) => void;
  /** The sheet is edited by the DM of the adventure: the limits of the picks do not bind. */
  dm?: boolean;
  /** The adventure it is opened in: the hero's token there shows its active effects. */
  view?: RoomView;
}) {
  const onMap = view?.battle.tokens.find((t) => t.characterId === draft.id);
  // what was chosen for good (the lineage, the picks of a Skilled feat): the DM may still change it
  const kept = !dm && saved?.id === draft.id ? keptChoices(saved, catalog) : null;
  const hands = handItems(draft.equipment, items ?? []);
  // in a fight a player changes what is in hand with the weapon switch (an action); the server keeps it that way too
  const handsLocked = !dm && !!onMap && !!view?.battle.combat.active;
  const [pickerOpen, setPickerOpen] = useState(false);
  // the features are folded; "all open / all closed" sets them together (a new key makes each entry start again from it)
  const [featuresOpen, setFeaturesOpen] = useState({ open: false, gen: 0 });
  const [detailOpen, setDetailOpen] = useState<string | null>(null);
  const d = useMemo(() => deriveStats(draft, catalog), [draft, catalog]);
  const patch = onChange;
  // the base ability scores are what the character was made with: they are locked, and opened only on purpose (until a guided level-up
  // raises them). Opened for one character: another one starts locked again.
  const [unlocked, setUnlocked] = useState<string | null>(null);
  const editable = unlocked === draft.id;
  const [levelling, setLevelling] = useState(false);
  const [levelled, setLevelled] = useState<string | null>(null);
  const unlock = () => {
    if (window.confirm('A képességek alapértékei a karakter készítésekor dőltek el. Biztosan módosítod őket (pl. szintlépés vagy DM döntés miatt)?'))
      setUnlocked(draft.id);
  };

  const setEquip = (id: string, p: Partial<EquipmentItem>) => patch({ equipment: draft.equipment.map((e) => (e.id === id ? { ...e, ...p } : e)) });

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
            {canLevelUp(draft) && (
              <button className="primary" disabled={!draft.classId} title="Végigvezet a következő szinten" onClick={() => setLevelling(true)}>
                ⬆ Szintlépés
              </button>
            )}
          </span>
        </label>
        <label>
          XP
          <span className="row">
            <Num width={80} value={draft.xp} min={0} disabled={!dm} onChange={(n) => patch({ xp: n })} />
          </span>
        </label>
      </div>
      {levelled === draft.id && <p className="chip on">Szintet léptél – mentsd el a lapot.</p>}
      {levelling && (
        <LevelUpModal
          draft={draft}
          catalog={catalog}
          onApply={(p) => {
            // saved at once where the sheet can be saved; else it waits for the save button
            if (onCommit) onCommit(p);
            else {
              patch(p);
              setLevelled(draft.id);
            }
          }}
          onClose={() => setLevelling(false)}
        />
      )}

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

      {view && onMap && (
        <div className="sheet-effects">
          <h4>Aktív hatások (a pályán)</h4>
          {effectsOf(onMap, view.battle.tokens).length || onMap.conditions.length ? (
            <>
              <EffectList view={view} token={onMap} />
              {onMap.conditions.length > 0 && (
                <p className="small">
                  Állapotok:{' '}
                  {onMap.conditions
                    .map(
                      (c) =>
                        `${getRuleset(view.rulesetId).conditions.find((x) => x.id === c)?.name ?? c}${onMap.conditionTurns?.[c] ? ` (még ${onMap.conditionTurns[c]} kör)` : ''}`,
                    )
                    .join(', ')}
                </p>
              )}
            </>
          ) : (
            <p className="muted small">Most nincs rajta erősítés vagy állapot.</p>
          )}
        </div>
      )}

      <h4>Harci értékek</h4>
      <div className="stats">
        <div className="stat">
          <span className="muted small">Max HP</span>
          <b className="big">{d.maxHp}</b>
          <span className="row small">
            bónusz <Num width={44} value={draft.hpBonus} onChange={(n) => patch({ hpBonus: n })} />
          </span>
        </div>
        <div className="stat">
          <span className="muted small">AC</span>
          <b className="big">{d.ac}</b>
          {onMap && onMap.ac !== undefined && acOf(onMap) !== onMap.ac && (
            <span className="chip small" title="A pályán, a rajta lévő varázslatokkal (Shield of Faith, Mage Armor, Haste …)">
              most {acOf(onMap)}
            </span>
          )}
          {d.untrainedArmor && (
            <span
              className="chip small warn"
              title="Nem vagy jártas ebben a páncélban: hátrány az Erő és Ügyesség próbákon, mentőkön és támadásokon, és nem tudsz varázsolni."
            >
              ⚠ nem jártas: {d.untrainedArmor}
            </span>
          )}
          <span className="row small">
            bónusz <Num width={44} value={draft.acBonus} onChange={(n) => patch({ acBonus: n })} />
          </span>
        </div>
        <div className="stat">
          <span className="muted small">Sebesség</span>
          <b className="big">{d.speed}</b>
          <span className="row small">
            bónusz <Num width={44} value={draft.speedBonus} onChange={(n) => patch({ speedBonus: n })} />
          </span>
        </div>
        <div className="stat">
          <span className="muted small">Kezdeményezés</span>
          <b className="big">{fmtMod(d.initiative)}</b>
        </div>
        <div className="stat">
          <span className="muted small">Jártasság</span>
          <b className="big">{fmtMod(d.proficiency)}</b>
        </div>
        <div className="stat">
          <span className="muted small">Passzív észlelés</span>
          <b className="big">{d.passivePerception}</b>
        </div>
        {d.spellSaveDc !== undefined && (
          <div className="stat">
            <span className="muted small">Varázs DC / támadás</span>
            <b className="big">
              {d.spellSaveDc} / {fmtMod(d.spellAttack!)}
            </b>
          </div>
        )}
      </div>
      <DefenseLine d={d} rulesetId={draft.rulesetId} />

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
      <SpellBook draft={draft} onChange={patch} catalog={catalog} dm={dm} />

      <Purse coins={draft.coins} onChange={(coins) => patch({ coins })} />

      <h4>Felszerelés</h4>
      <div className="equip">
        {draft.equipment.map((e) => (
          <div key={e.id} className="equip-row">
            <input className="grow" value={e.name} onChange={(ev) => setEquip(e.id, { name: ev.target.value })} />
            <Num width={44} value={e.qty} min={0} onChange={(n) => setEquip(e.id, { qty: n })} />
            <select
              value={e.kind}
              onChange={(ev) =>
                setEquip(e.id, { kind: ev.target.value as EquipmentItem['kind'], ac: ev.target.value === 'shield' ? 2 : ev.target.value === 'armor' ? 11 : 0 })
              }
            >
              <option value="item">Tárgy</option>
              <option value="armor">Páncél</option>
              <option value="shield">Pajzs</option>
            </select>
            {e.kind !== 'item' && (
              <>
                <span className="muted small">{e.kind === 'armor' ? 'AC' : '+AC'}</span>
                <Num width={44} value={e.ac} min={0} onChange={(n) => setEquip(e.id, { ac: n })} />
                {magicPlus(e.name) > 0 && (
                  <span className="muted small" title="A név „+1” / „+2” / „+3” része varázsbónusz: hozzáadódik az alap AC-hez">
                    +{magicPlus(e.name)} varázs
                  </span>
                )}
              </>
            )}
            {e.kind === 'armor' && (
              <select
                value={e.dexCap === null ? '' : String(e.dexCap)}
                onChange={(ev) => setEquip(e.id, { dexCap: ev.target.value === '' ? null : Number(ev.target.value) })}
                title="Ügyesség korlát"
              >
                <option value="">Ügy: korlátlan</option>
                <option value="2">Ügy: max +2</option>
                <option value="0">Ügy: nincs</option>
              </select>
            )}
            {(e.kind !== 'item' || itemMagicInfo(e.name) || hands.some((h) => h.id === e.id)) && (
              <label
                className="inline"
                title={handsLocked && hands.some((h) => h.id === e.id) ? 'Harcban a Cselekvések panelen cserélhetsz fegyvert' : undefined}
              >
                <input
                  type="checkbox"
                  checked={e.equipped}
                  disabled={handsLocked && hands.some((h) => h.id === e.id)}
                  onChange={(ev) => patch({ equipment: takeInHand(draft.equipment, e.id, ev.target.checked, items ?? []) })}
                />{' '}
                {hands.some((h) => h.id === e.id && !h.shield) ? 'kézben' : 'viselve'}
              </label>
            )}
            {itemMagicInfo(e.name)?.attune && (
              <label className="inline" title={`Egyszerre legfeljebb ${ATTUNE_MAX} tárgyra hangolhatsz`}>
                <input
                  type="checkbox"
                  checked={!!e.attuned}
                  disabled={!e.attuned && draft.equipment.filter((x) => x.attuned).length >= ATTUNE_MAX}
                  onChange={(ev) => setEquip(e.id, { attuned: ev.target.checked })}
                />{' '}
                hangolva
              </label>
            )}
            {itemMagicInfo(e.name) && <span className="muted small">{itemMagicInfo(e.name)!.note}</span>}
            {lacksBase(e, items ?? []) && (
              <span className="muted small" title="A könyv szerint többféle fegyver lehet: a sebzését és a tulajdonságait a nevében álló alapfegyver adja">
                ⚠ írd a nevébe az alapfegyvert (pl. „{e.name} Longsword”), hogy támadni lehessen vele
              </span>
            )}
            {e.itemId && items?.some((i) => i.id === e.itemId) && (
              <button className="info-btn" title="Részletek" onClick={() => setDetailOpen(detailOpen === e.id ? null : e.id)}>
                ⓘ
              </button>
            )}
            <button className="danger" onClick={() => patch({ equipment: draft.equipment.filter((x) => x.id !== e.id) })}>
              ✕
            </button>
            {detailOpen === e.id && e.itemId && items?.find((i) => i.id === e.itemId) && (
              <div className="equip-detail">
                <ItemDetail item={items.find((i) => i.id === e.itemId)!} />
              </div>
            )}
          </div>
        ))}
        <button
          onClick={() =>
            patch({
              equipment: [
                ...draft.equipment,
                { id: Math.random().toString(36).slice(2, 8), name: 'Új tárgy', qty: 1, kind: 'item', equipped: false, ac: 0, dexCap: null },
              ],
            })
          }
        >
          + Tárgy
        </button>
        <button onClick={() => setPickerOpen(true)}>🎒 Katalógusból</button>
      </div>

      <div className="features-head">
        <h4>Képességek, tulajdonságok</h4>
        {d.features.length > 0 && (
          <span className="btn-row">
            <button className="small" onClick={() => setFeaturesOpen((s) => ({ open: true, gen: s.gen + 1 }))}>
              ▾ Mind kinyit
            </button>
            <button className="small" onClick={() => setFeaturesOpen((s) => ({ open: false, gen: s.gen + 1 }))}>
              ▸ Mind becsuk
            </button>
          </span>
        )}
      </div>
      {d.features.length ? (
        <ul className="features">
          {d.features.map((f, i) => (
            <li key={`${i}-${featuresOpen.gen}`}>
              <details open={featuresOpen.open}>
                <summary>
                  <b>{f.name}</b>{' '}
                  <span className="muted small">
                    {f.source}
                    {f.level ? ` · ${f.level}. szint` : ''}
                  </span>
                </summary>
                {f.text ? <div className="small">{f.text}</div> : <div className="muted small">Nincs leírása.</div>}
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Válassz fajt és osztályt, és itt megjelennek a tulajdonságaik.</p>
      )}

      <History entries={draft.history} />

      <h4>Előtörténet</h4>
      <textarea rows={5} maxLength={4000} value={draft.backstory ?? ''} onChange={(e) => patch({ backstory: e.target.value })} />

      <h4>Jegyzetek</h4>
      <textarea rows={4} value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} placeholder="Célok, kapcsolatok, emlékeztetők…" />
      {pickerOpen && (
        <ItemPickerModal
          items={items}
          title="Tárgy a felszerelésbe"
          onClose={() => setPickerOpen(false)}
          onPick={(i) => patch({ equipment: [...draft.equipment, equipmentFromItem(i, draft.equipment, Math.random().toString(36).slice(2, 8))] })}
        />
      )}
    </>
  );
}
