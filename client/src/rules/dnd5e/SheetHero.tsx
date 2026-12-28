import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ABILITIES,
  ABILITY_NAMES,
  ATTUNE_MAX,
  acOf,
  equipmentFromItem,
  fmtMod,
  getRuleset,
  handItems,
  type Character,
  type Coins,
  type Derived,
  type EquipmentItem,
  type ItemDef,
  type RoomView,
} from '@rpg/shared';
import { CatalogImage } from '../../CatalogImage';
import { lookOf } from '../../homeChoice';
import { Figure } from '../../HomeScene';
import { Icon, IconPlate, type IconName } from '../../icons';
import { ItemPickerModal } from '../../Items';
import { HeroFigure } from '../../Portrait';
import { Purse } from '../../Purse';
import { DefenseLine } from './DefenseLine';
import { EffectList, effectsOf } from './Effects';
import { fillSlot, fitsSlot, gearOf, itemLook, type GearSlot } from './gearSlots';
import { ItemCard } from './ItemCard';

const BAG_CELLS = 12;
const COIN_NAMES: [keyof Coins, string][] = [
  ['pp', 'platina'],
  ['gp', 'arany'],
  ['ep', 'elektrum'],
  ['sp', 'ezüst'],
  ['cp', 'réz'],
];

const newId = () => Math.random().toString(36).slice(2, 8);

function Tile({ item, items, empty }: { item?: EquipmentItem; items: ItemDef[]; empty?: IconName }) {
  if (!item) return <IconPlate name={empty ?? 'sack'} plate="stone" />;
  const look = itemLook(item, items);
  return look.image ? <CatalogImage file={look.image} size={50} /> : <IconPlate name={look.icon} plate={look.plate} />;
}

/** One place around the figure: what is in it, and on a click what else could be. */
function Slot({
  slot,
  label,
  empty,
  item,
  note,
  right,
  locked,
  equipment,
  items,
  onFill,
  onShow,
}: {
  slot: GearSlot;
  label: string;
  empty: IconName;
  item?: EquipmentItem;
  /** Said under its name. */
  note?: string;
  right?: boolean;
  /** Why it cannot be changed now. */
  locked?: string;
  equipment: EquipmentItem[];
  items: ItemDef[];
  onFill: (id: string | null) => void;
  onShow: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  const done = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  const others = open ? fitsSlot(slot, equipment, items) : [];
  const rarity = item ? itemLook(item, items).rarity : '';
  return (
    <div ref={box} className={`cs-slot${right ? ' right' : ''}`}>
      <button
        type="button"
        className={`cs-tile rar-${rarity}`}
        aria-label={`${label}: ${item?.name ?? 'üres'}`}
        aria-expanded={open}
        title={item?.name}
        onClick={() => setOpen(!open)}
      >
        <Tile item={item} items={items} empty={empty} />
      </button>
      <div className="cs-slot-text" aria-hidden>
        <span className="muted">{label}</span>
        <b className={`rar-${rarity}`}>{item?.name ?? 'Üres'}</b>
        {note && <span className="muted small">{note}</span>}
      </div>
      {open && (
        <div className="cs-slot-menu" role="group" aria-label={`${label}: választás`}>
          {item && <button onClick={done(() => onShow(item.id))}>Részletek</button>}
          {locked ? (
            <p className="muted small">{locked}</p>
          ) : (
            <>
              {item && <button onClick={done(() => onFill(null))}>Levétel</button>}
              {others.map((e) => (
                <button key={e.id} className="cs-choice" onClick={done(() => onFill(e.id))}>
                  <Icon name={itemLook(e, items).icon} /> {e.name}
                </button>
              ))}
              {!others.length && (
                <p className="muted small">
                  {item ? 'Nincs más' : 'Nincs'} ide illő tárgy a táskában.
                  {(slot === 'main' || slot === 'off') && ' Fegyvert a katalógusból vegyél fel: a kézzel beírt névnek nincs sebzése.'}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** The first page of the sheet: the hero with the gear on them, the numbers of the fight, the abilities, the skills and the bag. */
export function SheetHero({
  draft,
  d,
  items: catalogItems,
  onChange,
  onFigure,
  dm,
  view,
  purse,
}: {
  draft: Character;
  d: Derived;
  items: ItemDef[] | null;
  onChange: (p: Partial<Character>) => void;
  /** Absent when the viewer may not change the hero's picture. */
  onFigure?: (file: string | null) => void;
  dm?: boolean;
  view?: RoomView;
  /** Shown under the purse (handing money over in an adventure). */
  purse?: ReactNode;
}) {
  const items = catalogItems ?? [];
  const [pickerOpen, setPickerOpen] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => card.current?.scrollIntoView({ block: 'nearest' }), [shown]);

  const onMap = view?.battle.tokens.find((t) => t.characterId === draft.id);
  const inFight = !!onMap && !!view?.battle.combat.active;
  // in a fight a player changes what is in hand with the weapon switch (an action); the server keeps it that way too
  const handsLocked = !dm && inFight;
  const equipment = draft.equipment;
  const setEquipment = (next: EquipmentItem[]) => onChange({ equipment: next });
  const gear = gearOf(equipment, items);
  const hands = new Set(handItems(equipment, items).map((h) => h.id));
  const inSlot = new Set([gear.armor, gear.main, gear.off, ...gear.attuned].map((e) => e?.id));
  const bag = equipment.filter((e) => !inSlot.has(e.id));
  const open = equipment.find((e) => e.id === shown);

  const maxHp = onMap?.maxHp ?? d.maxHp;
  const hp = onMap?.hp ?? maxHp;
  const look = lookOf(d.cls?.name ?? '');
  const slot = (id: GearSlot, label: string, empty: IconName, item: EquipmentItem | undefined, more: { right?: boolean; note?: string } = {}) => (
    <Slot
      key={label}
      slot={id}
      label={label}
      empty={empty}
      item={item}
      equipment={equipment}
      items={items}
      locked={handsLocked && (id === 'main' || id === 'off') ? 'Harcban a Cselekvések panelen cserélhetsz fegyvert.' : undefined}
      onFill={(next) => setEquipment(fillSlot(id, equipment, items, item?.id, next))}
      onShow={setShown}
      {...more}
    />
  );
  const skills = [...d.skills].sort((a, b) => Number(b.prof) - Number(a.prof));
  const coins = COIN_NAMES.filter(([k]) => draft.coins?.[k]);

  return (
    <div className="cs-hero">
      <div className="cs-left">
        <section className="cs-stage" aria-label="Viselt felszerelés">
          <div className="cs-doll">
            <div className="cs-slots">
              {slot('armor', 'Páncél', 'robe', gear.armor)}
              {slot('main', 'Főkéz', 'sword', gear.main)}
              {slot('off', 'Másik kéz', 'shield', gear.off, { note: gear.twoHanded ? 'két kézzel fogja' : undefined })}
            </div>
            <HeroFigure character={draft} onFigure={onFigure} drawing={<Figure kind={look.kind} color={look.color} />} />
            <div className="cs-slots">
              {Array.from({ length: ATTUNE_MAX }, (_, i) => {
                const e = gear.attuned[i];
                return slot('attuned', `Hangolt ${i + 1}`, 'ring', e, { right: true, note: e && !e.equipped ? 'nincs rajta, nem hat' : undefined });
              })}
            </div>
          </div>
          <div className="cs-hp" role="img" aria-label={`Életerő: ${hp} / ${maxHp}`}>
            <span className="cs-hp-fill" style={{ width: `${maxHp > 0 ? Math.max(0, Math.min(100, (hp / maxHp) * 100)) : 0}%` }} />
            <b>
              {hp} / {maxHp} életerő
            </b>
          </div>
          <div className="cs-vitals">
            <div className="stat">
              <span className="muted small">AC</span>
              <b className="big">{d.ac}</b>
              {onMap && onMap.ac !== undefined && acOf(onMap) !== onMap.ac && (
                <span className="chip small" title="A pályán, a rajta lévő varázslatokkal (Shield of Faith, Mage Armor, Haste …)">
                  most {acOf(onMap)}
                </span>
              )}
            </div>
            <div className="stat" title="Láb körönként">
              <span className="muted small">Sebesség</span>
              <b className="big">{d.speed}</b>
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
          {d.untrainedArmor && (
            <span
              className="chip small warn"
              title="Nem vagy jártas ebben a páncélban: hátrány az Erő és Ügyesség próbákon, mentőkön és támadásokon, és nem tudsz varázsolni."
            >
              ⚠ nem jártas: {d.untrainedArmor}
            </span>
          )}
          <DefenseLine d={d} rulesetId={draft.rulesetId} />
        </section>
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
      </div>

      <div className="cs-right">
        <div className="cs-abilities">
          {ABILITIES.map((a) => (
            <div key={a} className="ability" title={ABILITY_NAMES[a]}>
              <span>{ABILITY_NAMES[a].slice(0, 3)}</span>
              <b className="big">{fmtMod(d.mods[a])}</b>
              <span className="muted">{d.scores[a]}</span>
              <span className={`small ${d.saves[a].prof ? 'gold' : 'muted'}`} title={`Mentő${d.saves[a].prof ? ' (jártas)' : ''}`}>
                Mentő {fmtMod(d.saves[a].total)}
              </span>
            </div>
          ))}
        </div>

        <section aria-label="Képzettségek">
          <h3>Képzettségek</h3>
          <ul className="cs-skills">
            {skills.map((s) => (
              <li
                key={s.id}
                className={s.prof ? 'on' : ''}
                title={`${ABILITY_NAMES[s.ability]}${s.expert ? ', szakértő (dupla jártasság)' : s.prof ? ', jártas' : ''}`}
              >
                <span>
                  {s.name}
                  {s.expert && ' ★'}
                </span>
                <b>{fmtMod(s.total)}</b>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Táska">
          <h3>Táska</h3>
          <div className="cs-bag">
            {bag.map((e) => (
              <button
                key={e.id}
                type="button"
                className={`cs-tile rar-${itemLook(e, items).rarity}${shown === e.id ? ' on' : ''}`}
                aria-label={`${e.name}${e.qty === 1 ? '' : `, ${e.qty} db`}${e.equipped ? ', viselve' : ''}`}
                aria-pressed={shown === e.id}
                title={e.name}
                onClick={() => setShown(shown === e.id ? null : e.id)}
              >
                <Tile item={e} items={items} />
                {e.qty !== 1 && <b className="cs-qty">{e.qty}</b>}
                {e.equipped && <b className="cs-worn">{hands.has(e.id) ? 'kézben' : 'viselve'}</b>}
              </button>
            ))}
            {Array.from({ length: Math.max(0, BAG_CELLS - bag.length) }, (_, i) => (
              <span key={i} className="cs-cell" aria-hidden />
            ))}
          </div>
          {open && (
            <div className="cs-item" ref={card}>
              <ItemCard item={open} equipment={equipment} items={items} handsLocked={handsLocked} onChange={setEquipment} />
            </div>
          )}
          <div className="btn-row">
            <button
              onClick={() => {
                const id = newId();
                setEquipment([...equipment, { id, name: 'Új tárgy', qty: 1, kind: 'item', equipped: false, ac: 0, dexCap: null }]);
                setShown(id);
              }}
            >
              + Tárgy
            </button>
            <button onClick={() => setPickerOpen(true)}>🎒 Katalógusból</button>
          </div>
        </section>

        <details className="cs-money">
          <summary>
            {coins.length ? (
              coins.map(([k, name]) => (
                <b key={k} className={`coin-${k}`}>
                  {draft.coins![k]} {name}
                </b>
              ))
            ) : (
              <b>Üres erszény</b>
            )}
          </summary>
          <Purse coins={draft.coins} onChange={(c) => onChange({ coins: c })} />
          {purse}
        </details>
      </div>
      {pickerOpen && (
        <ItemPickerModal
          items={catalogItems}
          title="Tárgy a felszerelésbe"
          onClose={() => setPickerOpen(false)}
          onPick={(i) => setEquipment([...equipment, equipmentFromItem(i, equipment, newId())])}
        />
      )}
    </div>
  );
}
