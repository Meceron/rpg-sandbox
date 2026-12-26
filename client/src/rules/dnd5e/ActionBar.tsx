import { useEffect, useMemo, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import {
  castableSpells,
  describeEffects,
  isSmiteSpell,
  monsterAbilitySpells,
  monsterBlockSpells,
  monsterSpellcasting,
  smiteWaits,
  withRiders,
  type FeatureView,
  type SpellDef,
  type SpellIcon,
  type TurnActionKind,
} from '@rpg/shared';
import { useImageKey } from '../../imageKey';
import { useMonster } from '../../monsterStore';
import { useTableKey } from '../../RoomParts';
import { castingShort, useCatalog, useSpells } from '../../Spells';
import type { RulesPanelProps } from '..';
import { dismissNotice, refuse, requestAction, useNotice } from './actionRequest';
import { showPanel } from '../../showPanel';
import { arrangeBar, BAR_SIZE, clampBarSize, moveSlot, readBarSize, readLayout, writeBarSize, writeLayout, type BarLayout } from './barLayout';
import { featureBlock, type FeatureState } from './featureBlock';
import { attackIcon, featureIcon, slotPicture, spellIcon, TURN_ICONS } from './icons';
import { partText, sign } from './AttackPanel';
import { TurnLine } from './TurnPanel';
import { useAttackOptions } from './useAttackOptions';

const CANNOT_ACT = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];
const DRAG = 'text/x-rpg-slot';

const TURN: [TurnActionKind & keyof typeof TURN_ICONS, string, string][] = [
  ['dash', 'Rohanás', 'Még egyszer a sebességed mozoghatsz'],
  ['disengage', 'Kitérés', 'A mozgásod nem von lehetőségi támadást'],
  ['dodge', 'Védekezés', 'A támadások ellened hátránnyal mennek'],
  ['hide', 'Elbújás', 'Elbújsz'],
  ['help', 'Segítség', 'A megjelölt szövetséges következő támadása előnnyel megy'],
  ['ready', 'Várakozás', 'Akciót tartasz készenlétben'],
];

/** The top edge of the bar: dragged up or down, it sets the height of the slots (50–75 px); double click: back to the initial one. */
function BarSizer({ size, onSize }: { size: number; onSize: (n: number, save: boolean) => void }) {
  return (
    <div
      className="action-sizer"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Az akciósáv magassága"
      aria-valuemin={BAR_SIZE.min}
      aria-valuemax={BAR_SIZE.max}
      aria-valuenow={size}
      tabIndex={0}
      title={`Húzással átméretezhető (${BAR_SIZE.min}–${BAR_SIZE.max} px; dupla kattintás: alaphelyzet)`}
      onPointerDown={(e) => {
        e.preventDefault();
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const y0 = e.clientY;
        let last = size;
        const move = (ev: PointerEvent) => {
          last = clampBarSize(size + (y0 - ev.clientY)); // up: taller
          onSize(last, false);
        };
        const up = () => {
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerup', up);
          el.removeEventListener('pointercancel', up);
          onSize(last, true);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
      }}
      onDoubleClick={() => onSize(BAR_SIZE.initial, true)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        onSize(clampBarSize(size + (e.key === 'ArrowUp' ? 5 : -5)), true);
      }}
    />
  );
}

interface Slot {
  key: string;
  name: string;
  title: string;
  icon: string;
  /** A picture an editor uploaded (a catalog image file): it comes before the icon. */
  image?: string;
  /** An icon an editor chose (an icon pack's file or a Wowhead name): it comes after the uploaded image and before the automatic icon. */
  iconRef?: SpellIcon;
  /** Shown instead of a picture that does not load. */
  sign: string;
  badge?: string;
  dim?: boolean;
  tip: Omit<Tip, 'name'>;
  run: () => void;
}

/** What a player reads of the action under the pointer, in the corner of the map. */
interface Tip {
  name: string;
  range?: string;
  /** What it takes of the turn. */
  cost?: string;
  effect: string[];
  note?: string;
}
const COST = { action: 'Akció', bonus: 'Bónusz akció', free: 'Szabad', none: undefined } as const;
/** The keys of the first ten actions. */
const HOTKEYS = '1234567890';

/** The actions of the selected creature under the map: one click does it, on the target marked on the map. */
export function ActionBar({ view, send, session, token, targeting }: RulesPanelProps) {
  const isDm = view.you.role === 'dm';
  const allowed = !!token && !token.dead && (isDm || token.ownerId === view.you.playerId);
  const who = token ? (token.characterId ?? token.monsterId ?? token.id) : '';
  const options = useAttackOptions(view, session, token, allowed);
  const spells = useSpells(view.rulesetId, view.worldId);
  const catalog = useCatalog(view.rulesetId, view.worldId);
  const monster = useMonster(view.code, token?.monsterId, isDm);
  const sheet = token?.characterId ? view.characters.find((c) => c.id === token.characterId) : undefined;
  const known = useMemo((): SpellDef[] => {
    // a monster: its saving-throw abilities, then the spells of its Spellcasting block
    if (monster) return [...monsterAbilitySpells(monster), ...monsterBlockSpells(monsterSpellcasting(monster), spells ?? [])];
    if (!sheet || !spells || !catalog) return [];
    const castable = castableSpells(sheet, { ...catalog, spells });
    return spells
      .filter((s) => (castable ? castable.has(s.id) : sheet.spells?.includes(s.id)) && !(isSmiteSpell(s) && !smiteWaits(s)))
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  }, [monster, sheet, spells, catalog]);
  const [layout, setLayout] = useState<BarLayout>(() => readLayout(who));
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    setLayout(readLayout(who));
    setAdding(false);
  }, [who]);
  const [size, setSize] = useState(readBarSize);
  const onSize = (n: number, save: boolean) => {
    setSize(n);
    if (save) writeBarSize(n);
  };
  const notice = useNotice();
  const [tip, setTip] = useState<Tip | null>(null);
  useEffect(() => setTip(null), [who]);
  const imageKey = useImageKey();
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => dismissNotice(notice.n), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  // the dice notices are pinned to the bottom of the window: they are lifted above the bar, or they would cover its buttons
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!bar) return;
    const root = document.documentElement.style;
    const lift = () => root.setProperty('--action-bar-top', `${window.innerHeight - bar.getBoundingClientRect().top}px`);
    const watch = new ResizeObserver(lift);
    // the column around it too: the strip appearing under the bar moves it without resizing it
    watch.observe(bar);
    watch.observe(bar.parentElement!);
    lift();
    return () => {
      watch.disconnect();
      root.removeProperty('--action-bar-top');
    };
  }, [bar]);

  // the number keys press the first ten actions of a player's bar
  useTableKey((e) => {
    if (isDm || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    const at = HOTKEYS.indexOf(e.key);
    if (at >= 0) bar?.querySelectorAll<HTMLElement>('.action-slot[data-action]')[at]?.click();
  });

  // the bar always stands under the map (the map does not jump when the selection changes): empty when there is nothing of the viewer's to show
  const frame = (label: string, body: ReactNode) => (
    <div className="action-bar" ref={setBar} aria-label={label} style={{ '--action-h': `${size}px` } as CSSProperties}>
      <BarSizer size={size} onSize={onSize} />
      {body}
    </div>
  );
  if (!token || !allowed)
    return frame(
      'Akciósáv',
      <div className="action-slots">
        <span className="muted small action-empty">{isDm ? 'Jelölj ki egy lényt az akcióihoz.' : 'Nincs karaktered a pályán.'}</span>
      </div>,
    );

  const combat = view.battle.combat;
  const marked = view.battle.tokens.find((t) => t.id === targeting.id && !t.dead);
  const state: FeatureState = {
    isDm,
    stuck: !isDm && token.conditions.some((c) => CANNOT_ACT.includes(c)),
    combatActive: combat.active,
    ownTurn: combat.active && combat.turnTokenId === token.id,
    bonusUsed: !!token.bonusUsed,
    actionUsed: !!token.actionUsed,
  };
  const noTarget = (name: string) => refuse(`${name}: előbb jelölj célpontot (jobb klikk egy tokenen, vagy T).`);

  const feature = (f: FeatureView) => {
    const why = f.key.startsWith('wild-shape') ? '' : featureBlock(f, state);
    if (why) return refuse(`${f.name}: ${why}`);
    // what needs a choice of its own is made in its panel
    if (!f.active && ((f.choices && f.choices.length !== 1) || f.key === 'font-of-magic' || f.key.startsWith('wild-shape') || f.target === 'summon')) {
      showPanel('.feature-panel');
      return refuse(`${f.name}: válaszd ki a részleteket a Képességek panelen.`);
    }
    let extra: Record<string, unknown> = {};
    if (f.target === 'ally' || f.target === 'creature') {
      if (!marked) return noTarget(f.name);
      if (f.target === 'ally' && (marked.kind !== 'pc' || marked.id === token.id)) return refuse(`${f.name}: egy társadat jelöld meg.`);
      extra = { targetId: marked.id, ...(f.key === 'divine-spark' ? { mode: marked.kind === token.kind ? 'heal' : 'radiant' } : {}) };
    } else if (f.target === 'touch') {
      // Lay on Hands: the marked one, or the hero; as many points as are missing
      const to = marked ?? token;
      if (to.kind !== 'pc') return refuse(`${f.name}: ellenségen nem használható, egy társadat vagy magadat jelöld.`);
      const missing = Math.max(0, (to.maxHp ?? 0) - (to.hp ?? 0));
      extra = { ...(to.id !== token.id ? { targetId: to.id } : {}), amount: Math.min(f.left ?? 1, missing) };
    }
    send({ type: 'rule', action: 'feature', payload: { id: token.id, key: f.key, ...extra } });
  };

  const slots: Slot[] = [
    ...options.map((o): Slot => {
      const w = withRiders(o, token.riders); // Magic Weapon on this weapon ...
      return {
        // by name, so that the slot stays where it is when the weapons change (the Extra Attack of a weapon is an action of its own)
        key: `a:${o.name}${o.id.endsWith('*') ? '*' : ''}`,
        name: o.name,
        title: `${o.name} (${w.bonus >= 0 ? '+' : ''}${w.bonus}${w.spells.length ? `; ✨ ${w.spells.join(', ')}` : ''})`,
        icon: attackIcon(o.name),
        sign: o.range ? '🏹' : '⚔',
        badge: o.steps ? `×${o.steps.length}` : undefined,
        tip: {
          range: [o.reach !== null ? `${o.reach} láb` : '', o.range ? o.range.join('/') + ' láb' : ''].filter(Boolean).join(', '),
          cost: COST.action,
          effect: [`${sign(w.bonus)} a találatra`, w.damage.map(partText).join(' + ')],
          note: [o.steps ? `${o.steps.length} támadás egy akcióból.` : '', w.spells.length ? `Rajta: ${w.spells.join(', ')}.` : ''].join(' ').trim(),
        },
        run: () => {
          if (!marked) return noTarget(o.name);
          if (marked.id === token.id) return refuse(`${o.name}: magadat nem támadhatod, jelölj más célpontot.`);
          requestAction({ tokenId: token.id, kind: 'attack', id: o.id });
        },
      };
    }),
    ...known.map((s): Slot => ({
      key: `s:${s.id}`,
      name: s.name,
      title: `${s.name}${s.level ? ` (${s.level}. szint)` : monster ? '' : ' (trükk)'}`,
      icon: spellIcon(s),
      image: s.image,
      iconRef: s.icon,
      sign: '✨',
      badge: s.level ? String(s.level) : undefined,
      tip: {
        range: s.range,
        cost: castingShort(s.castingText),
        effect: describeEffects(s, sheet?.level).slice(0, 4),
        note: [s.level ? `${s.level}. szintű varázslat.` : 'Trükk, nem fogyaszt varázshelyet.', s.concentration ? 'Koncentrációt igényel.' : '']
          .join(' ')
          .trim(),
      },
      run: () => requestAction({ tokenId: token.id, kind: 'spell', id: s.id }),
    })),
    // the hero's aimed abilities (a breath, a teleport): run by the spell panel
    ...(token.abilities ?? []).map((a): Slot => {
      const f = token.features?.find((x) => x.key === a.feature);
      return {
        key: `s:${a.id}`,
        name: a.name,
        title: `${a.name}: ${a.text}`,
        icon: featureIcon(a.feature),
        sign: '⭐',
        badge: f?.left === null || f?.left === undefined ? undefined : String(f.left),
        tip: { cost: f && COST[f.cost], effect: [a.text] },
        run: () => requestAction({ tokenId: token.id, kind: 'spell', id: a.id }),
      };
    }),
    ...(token.features ?? [])
      .filter((f) => !f.auto && !f.aimed)
      .map((f): Slot => ({
        key: `f:${f.key}`,
        name: f.name,
        title: `${f.name}: ${f.summary}`,
        icon: featureIcon(f.key),
        sign: '⭐',
        badge: f.max === null ? undefined : String(f.left ?? 0),
        dim: !f.key.startsWith('wild-shape') && !!featureBlock(f, state),
        tip: { cost: COST[f.cost], effect: [f.summary], note: f.max === null ? undefined : `Még ${f.left ?? 0} / ${f.max} használat.` },
        run: () => feature(f),
      })),
    ...(combat.active
      ? TURN.map(([kind, name, title]): Slot => ({
          key: `t:${kind}`,
          name,
          title: `${name}: ${title} (akció)`,
          icon: TURN_ICONS[kind],
          sign: '⏱',
          tip: { cost: COST.action, effect: [title] },
          dim: isDm ? state.ownTurn && state.actionUsed : !state.ownTurn || state.actionUsed || state.stuck,
          run: () => {
            if (kind === 'help' && !marked) return noTarget(name);
            if (kind === 'help' && (marked!.kind !== token.kind || marked!.id === token.id)) return refuse(`${name}: egy szövetségest jelölj meg.`);
            send({ type: 'turnAction', id: token.id, kind, ...(kind === 'help' ? { targetId: marked!.id } : {}) });
          },
        }))
      : []),
  ];
  if (!slots.length) return null;

  // two of the same weapon are one action
  const { shown, hidden } = arrangeBar(
    slots.filter((s, i) => slots.findIndex((o) => o.key === s.key) === i),
    layout,
  );
  const save = (next: BarLayout) => {
    setLayout(next);
    writeLayout(who, next);
  };
  /** Dropped before `before` (at the end when null). */
  const drop = (e: DragEvent, before: string | null) => {
    const key = e.dataTransfer.getData(DRAG);
    if (!key) return;
    e.preventDefault();
    e.stopPropagation();
    if (key === before) return;
    // the whole order is saved, so that what is not there now (a turn action out of combat) keeps its place
    const order = [...layout.order, ...[...shown, ...hidden].map((s) => s.key).filter((k) => !layout.order.includes(k))];
    save({ order: moveSlot(order, key, before), hidden: layout.hidden.filter((k) => k !== key) });
  };
  const over = (e: DragEvent) => e.dataTransfer.types.includes(DRAG) && e.preventDefault();

  return frame(
    `${token.name} akciósávja`,
    <>
      {notice && (
        <p className="action-notice" role="alert">
          {notice.text}
        </p>
      )}
      {!isDm && <TurnLine view={view} token={token} />}
      {!isDm && tip && (
        <div className="action-tip" role="tooltip">
          <header>
            <b>{tip.name}</b>
            {tip.range && <span>{tip.range}</span>}
          </header>
          {tip.cost && <span>{tip.cost}</span>}
          {tip.effect.filter(Boolean).map((line) => (
            <p key={line}>{line}</p>
          ))}
          {tip.note && <p className="tip-note">{tip.note}</p>}
          <p className="tip-how">Húzással átrendezhető, jobb klikkel elrejthető.</p>
        </div>
      )}
      <div className="action-slots" onDragOver={over} onDrop={(e) => drop(e, null)}>
        {/* whose actions these are (a player's bar says it in its own line, the DM's card above the bar) */}
        {isDm && (
          <span className="action-owner" title={`${token.name} akciói`}>
            {token.name}
          </span>
        )}
        {shown.map((s, i) => (
          <button
            key={s.key}
            data-action={s.key}
            className={`action-slot ${s.dim ? 'dim' : ''} ${i && s.key.startsWith('t:') && !shown[i - 1].key.startsWith('t:') ? 'turn-start' : ''}`}
            title={isDm ? `${s.title}\nHúzással átrendezhető, jobb klikkel elrejthető.` : undefined}
            aria-label={s.name}
            onPointerEnter={() => setTip({ name: s.name, ...s.tip })}
            onPointerLeave={() => setTip(null)}
            onFocus={() => setTip({ name: s.name, ...s.tip })}
            onBlur={() => setTip(null)}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG, s.key);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={over}
            onDrop={(e) => drop(e, s.key)}
            onClick={s.run}
            onContextMenu={(e) => {
              e.preventDefault();
              save({ ...layout, hidden: [...layout.hidden.filter((k) => k !== s.key), s.key] });
            }}
          >
            <span className="action-art">
              <span className="action-sign">{s.sign}</span>
              <img
                src={slotPicture(s, imageKey)}
                alt=""
                draggable={false}
                onError={(e) => (e.currentTarget.style.display = 'none')}
                onLoad={(e) => (e.currentTarget.style.display = '')}
              />
              {s.badge && <span className="action-badge">{s.badge}</span>}
              {!isDm && i < HOTKEYS.length && (
                <span className="action-key" aria-hidden>
                  {HOTKEYS[i]}
                </span>
              )}
            </span>
            <span className="action-name">{s.name}</span>
          </button>
        ))}
        {hidden.length > 0 && (
          <button className="action-slot" title="Elrejtett akciók visszatétele" onClick={() => setAdding((a) => !a)}>
            <span className="action-art">
              <span className="action-sign">＋</span>
            </span>
            <span className="action-name">{hidden.length} rejtett</span>
          </button>
        )}
      </div>
      {adding && hidden.length > 0 && (
        <div className="action-hidden">
          {hidden.map((s) => (
            <button key={s.key} className="chip" onClick={() => save({ ...layout, hidden: layout.hidden.filter((k) => k !== s.key) })}>
              ＋ {s.name}
            </button>
          ))}
        </div>
      )}
    </>,
  );
}
