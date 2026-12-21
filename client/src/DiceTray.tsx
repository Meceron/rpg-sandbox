import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DICE_ROLL_LIMITS, PHYSICAL_SIDES, fmtMod, summarizeDiceRoll, type ClientMsg, type DiceRollEntry, type RoomView } from '@rpg/shared';
import type { Session } from './api';
import { rulesUiFor, type DiceCheck } from './rules';
import {
  BAR_HEIGHT,
  TABLE_SIZE,
  closeTable,
  dropTable,
  fitTable,
  holdTable,
  moveTable,
  resetTablePlace,
  showBubble,
  throwDiceOnTable,
  toggleControls,
  toggleDiceWindow,
  useDiceTable,
} from './diceTable';

type Send = (m: ClientMsg) => void;

/** What a throw is usually for in any system: quick picks after the rules' own (anything can be typed). */
const PURPOSES = ['Támadás', 'Sebzés', 'Mentődobás', 'Képességpróba', 'Kezdeményezés', 'Gyógyítás'];
const useNoChecks = (): DiceCheck[] => [];
const clampMod = (n: number) => Math.max(-DICE_ROLL_LIMITS.mod, Math.min(DICE_ROLL_LIMITS.mod, n));

/**
 * Bottom-left corner of the room: the floor the dice fall on, and a small tray to pick them. The dice are real physics (the
 * roller's browser decides what they land on) and the result is reported to the server: it checks the numbers, writes the log
 * line and tells the DM (see DiceToasts).
 */
export function DiceTray({
  view,
  send,
  session,
  selectedHeroId,
  docked = true,
}: {
  view: RoomView;
  send: Send;
  session: Session;
  selectedHeroId?: string;
  /** The 🎲 button in the corner; false when it stands in the action bar instead. */
  docked?: boolean;
}) {
  const isDm = view.you.role === 'dm';
  // whose sheet the bonuses come from: the one picked here, else the selected token's, else the player's own first hero
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [selectedHeroId]);
  const heroId = picked ?? view.characters.find((c) => c.id === selectedHeroId)?.id ?? (isDm ? '' : view.characters[0]?.id);
  const hero = view.characters.find((c) => c.id === heroId) ?? null;
  const useChecks = rulesUiFor(view.rulesetId).useDiceChecks ?? useNoChecks;
  const checks = useChecks(view, session, hero);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [mod, setMod] = useState(0);
  const [purpose, setPurpose] = useState('');
  const [secret, setSecret] = useState(false);
  const wanted = purpose.trim().toLowerCase();
  const chosen = checks.find((c) => c.label.toLowerCase() === wanted);
  const fromSheet = chosen?.mod;
  // the sheet's advantage / disadvantage (exhaustion, armor without training ...): the d20 buttons roll with it, a hand-picked one against it cancels out
  const edge = chosen?.edge?.mode;
  const keepFor = (hand: 'adv' | 'dis' | null): 'kh' | 'kl' | undefined => {
    const adv = hand === 'adv' || edge === 'adv';
    const dis = hand === 'dis' || edge === 'dis';
    return adv === dis ? undefined : adv ? 'kh' : 'kl';
  };
  const d20With = (hand: 'adv' | 'dis' | null) => {
    const keep = keepFor(hand);
    return void throwDice(d20(keep ? 2 : 1), keep);
  };
  const totalMod = clampMod((fromSheet ?? 0) + mod);
  const [rolling, setRolling] = useState(false);
  const [note, setNote] = useState('');
  const table = useDiceTable();
  const win = useRef<HTMLDivElement>(null);
  const grip = useRef<{ x: number; y: number; left: number; bottom: number } | null>(null); // where the window was taken hold of
  const letGo = () => {
    if (!grip.current) return;
    grip.current = null;
    dropTable();
  };
  /** The window is dragged by its bar and by the felt; what is on them (buttons, fields) still works as usual. */
  const dragging = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0 || (e.target as Element).closest('button, input, label, select')) return;
      e.preventDefault(); // no text selection on the way
      e.currentTarget.setPointerCapture(e.pointerId);
      grip.current = { x: e.clientX, y: e.clientY, left: table.left, bottom: table.bottom };
      holdTable();
    },
    onPointerMove: (e: React.PointerEvent) => {
      const g = grip.current;
      if (g) moveTable({ left: g.left + e.clientX - g.x, bottom: g.bottom - (e.clientY - g.y) }, win.current?.offsetHeight ?? 0);
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
    onDoubleClick: (e: React.MouseEvent) => {
      if (!(e.target as Element).closest('button, input, label, select')) resetTablePlace();
    },
  };
  useLayoutEffect(() => {
    if (table.open && win.current) fitTable(win.current.offsetHeight);
  }, [table.open, table.controls]);

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const setCount = (sides: number, delta: number) =>
    setCounts((c) => {
      const n = Math.max(0, Math.min(20, (c[sides] ?? 0) + delta));
      const next = { ...c, [sides]: n };
      return Object.values(next).reduce((a, b) => a + b, 0) > DICE_ROLL_LIMITS.dice ? c : next;
    });

  const throwDice = async (spec: { sides: number; qty: number }[], keep?: 'kh' | 'kl') => {
    if (rolling || !spec.length) return;
    setRolling(true);
    setNote('');
    try {
      const { groups, fallback } = await throwDiceOnTable(spec);
      if (fallback) setNote('A 3D kocka nem indult el, sima dobás.');
      const s = summarizeDiceRoll(groups, totalMod, keep);
      send({ type: 'diceRoll', purpose: purpose.trim(), dice: groups, mod: totalMod, ...(keep ? { keep } : {}), ...(secret ? { secret: true } : {}) });
      showBubble(`${purpose.trim() || 'Dobás'}${secret ? ' (titkos)' : ''}`, s.text);
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setRolling(false);
    }
  };

  const specFromCounts = () => PHYSICAL_SIDES.filter((s) => (counts[s] ?? 0) > 0).map((s) => ({ sides: s as number, qty: counts[s] }));
  const d20 = (n: number) => [{ sides: 20, qty: n }];

  return (
    <>
      {/* one window: its bar, the dice picker (folds) and the felt the dice fall on (the canvas is its floor) */}
      <div
        ref={win}
        className={`dice-window ${table.open ? 'open' : ''}`}
        style={{ left: table.left, bottom: table.bottom, width: TABLE_SIZE.width, maxHeight: `calc(100vh - ${table.bottom + 60}px)` }}
      >
        <div className="dice-bar" style={{ height: BAR_HEIGHT }} {...dragging} title="Húzd arrébb (dupla kattintás: vissza a sarokba)">
          <b>🎲 Kockaasztal</b>
          <button className="btn-mini dice-fold" aria-expanded={table.controls} onClick={toggleControls}>
            {table.controls ? '▾ Dobás' : '▴ Dobás'}
          </button>
          <button className="btn-mini dice-table-close" onClick={closeTable} title="Bezárás">
            ✕
          </button>
        </div>
        {table.controls && (
          <div className="dice-panel panel">
            <div className="dice-picker">
              {PHYSICAL_SIDES.map((s) => (
                <div key={s} className={`dice-pick ${counts[s] ? 'on' : ''}`}>
                  <button className="dice-plus" onClick={() => setCount(s, 1)} title={`+1 d${s}`}>
                    d{s}
                  </button>
                  <span className="dice-count">
                    {counts[s] ? (
                      <>
                        <button className="btn-mini" onClick={() => setCount(s, -1)} title="Eggyel kevesebb">
                          −
                        </button>
                        {counts[s]}
                      </>
                    ) : (
                      ''
                    )}
                  </span>
                </div>
              ))}
            </div>
            {view.characters.length > 0 && (
              <label className="dice-hero">
                Kinek a lapjáról?
                <select value={hero?.id ?? ''} onChange={(e) => setPicked(e.target.value)}>
                  <option value="">– egyik sem –</option>
                  {view.characters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="dice-fields">
              <label>
                Mire dobsz?
                <input
                  list="dice-purposes"
                  placeholder="pl. Észlelés, Támadás…"
                  maxLength={DICE_ROLL_LIMITS.purpose}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                />
                <datalist id="dice-purposes">
                  {/* no label: Firefox shows an option's label in place of its value, so the list held only the modifiers (#5); the sheet's
                      modifier is shown under the fields once a check is picked */}
                  {checks.map((c) => (
                    <option key={c.label} value={c.label.slice(0, DICE_ROLL_LIMITS.purpose)} />
                  ))}
                  {PURPOSES.filter((p) => !checks.some((c) => c.label === p)).map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </label>
              <label>
                {fromSheet === undefined ? 'Módosító' : 'Extra mód.'}
                <input
                  type="number"
                  min={-DICE_ROLL_LIMITS.mod}
                  max={DICE_ROLL_LIMITS.mod}
                  value={mod}
                  onChange={(e) => setMod(clampMod(Math.round(Number(e.target.value) || 0)))}
                />
              </label>
            </div>
            {fromSheet !== undefined && (
              <p className="small dice-sheet-mod">
                A karakterlapról: <b>{fmtMod(fromSheet)}</b>
                {mod !== 0 && ` · összesen ${fmtMod(totalMod)}`}
              </p>
            )}
            <label className="inline">
              <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} /> {isDm ? 'Csak én látom' : 'Csak a DM látja'}
            </label>
            <div className="btn-row">
              <button className="primary" disabled={rolling || !total} onClick={() => void throwDice(specFromCounts())}>
                {rolling ? 'Gurul…' : `🎲 Dobás${total ? ` (${total})` : ''}`}
              </button>
              <button disabled={rolling} title="2d20, a magasabbat tartja (a lap hátrányával kiolvassa egymást)" onClick={() => d20With('adv')}>
                Előny
              </button>
              <button disabled={rolling} title="2d20, az alacsonyabbat tartja (a lap előnyével kiolvassa egymást)" onClick={() => d20With('dis')}>
                Hátrány
              </button>
              <button
                disabled={rolling}
                className={edge ? 'primary' : undefined}
                title={chosen?.edge ? `A lap szerint ${edge === 'adv' ? 'előnnyel' : 'hátránnyal'}: ${chosen.edge.why}` : undefined}
                onClick={() => d20With(null)}
              >
                {edge === 'adv' ? 'd20 (előny)' : edge === 'dis' ? 'd20 (hátrány)' : 'd20'}
              </button>
              {total > 0 && (
                <button disabled={rolling} onClick={() => setCounts({})}>
                  Törlés
                </button>
              )}
            </div>
            <p className="muted small">
              {isDm ? 'A játékosok dobásairól értesítést kapsz.' : 'A dobás eredménye a naplóba kerül, és a DM értesítést kap róla.'}
              {note && <span className="error"> {note}</span>}
            </p>
          </div>
        )}
        <div className="dice-table" style={{ height: TABLE_SIZE.height }} {...dragging}>
          <div id="dice-stage" className="dice-stage" aria-hidden />
          {table.bubble && (
            <div className="dice-bubble">
              <b>{table.bubble.title}</b>
              <span>{table.bubble.text}</span>
            </div>
          )}
        </div>
      </div>
      {docked && (
        <div className="dice-dock">
          <button className={`dice-toggle ${table.open ? 'primary' : ''}`} onClick={toggleDiceWindow} title="Kockák (3D dobás)">
            🎲
          </button>
        </div>
      )}
    </>
  );
}

// ---------- the DM is told about the players' throws ----------

interface Toast {
  key: number;
  roll: DiceRollEntry;
}

/** Notifications for the DM: every throw of a player pops up (with its purpose and result); with the tab in the background it is a system notification, when allowed. */
export function DiceToasts({ view }: { view: RoomView }) {
  const isDm = view.you.role === 'dm';
  const seen = useRef<number | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [perm, setPerm] = useState<NotificationPermission | 'none'>(typeof Notification === 'undefined' ? 'none' : Notification.permission);

  useEffect(() => {
    const latest = view.rolls.at(-1)?.id ?? 0;
    if (seen.current === null) {
      seen.current = latest; // what was thrown before this page opened is not announced again
      return;
    }
    const fresh = view.rolls.filter((r) => r.id > (seen.current ?? 0));
    seen.current = Math.max(seen.current, latest);
    if (!isDm) return;
    const incoming = fresh.filter((r) => r.playerId !== null); // the DM's own throws need no announcement
    if (!incoming.length) return;
    setToasts((t) => [...t, ...incoming.map((roll) => ({ key: roll.id, roll }))].slice(-5));
    if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      for (const r of incoming) new Notification(`🎲 ${r.who}${r.purpose ? ` – ${r.purpose}` : ''}`, { body: r.text, tag: `dice-${r.id}` });
    }
    for (const r of incoming) window.setTimeout(() => setToasts((t) => t.filter((x) => x.key !== r.id)), 9000);
  }, [view.rolls, isDm]);

  if (!isDm) return null;
  return (
    <div className="dice-toasts">
      {toasts.map((t) => (
        <div
          key={t.key}
          className="dice-toast"
          role="button"
          tabIndex={0}
          onClick={() => setToasts((x) => x.filter((y) => y.key !== t.key))}
          onKeyDown={(e) => e.key === 'Enter' && setToasts((x) => x.filter((y) => y.key !== t.key))}
          title="Kattints a bezáráshoz"
        >
          <b>
            🎲 {t.roll.who}
            {t.roll.purpose ? ` – ${t.roll.purpose}` : ''}
            {t.roll.secret ? ' (titkos)' : ''}
          </b>
          <span>{t.roll.text}</span>
        </div>
      ))}
      {perm === 'default' && (
        <button className="dice-notify" onClick={() => void Notification.requestPermission().then(setPerm)} title="Rendszerértesítés, ha másik lapon vagy">
          🔔 Értesítés kérése
        </button>
      )}
    </div>
  );
}
