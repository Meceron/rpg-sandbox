import { useEffect, useRef, useState } from 'react';
import { DICE_ROLL_LIMITS, PHYSICAL_SIDES, summarizeDiceRoll, type ClientMsg, type DiceRollEntry, type RoomView } from '@rpg/shared';

type Send = (m: ClientMsg) => void;
type Group = { sides: number; values: number[] };

/** The felt table (px, rim included). */
const TABLE_SIZE = { width: 520, height: 300 } as const;

/** What a throw is usually for: a quick pick for the "purpose" field (anything can be typed). */
const PURPOSES = ['Támadás', 'Sebzés', 'Mentődobás', 'Képességpróba', 'Észlelés', 'Lopakodás', 'Meggyőzés', 'Atlétika', 'Kezdeményezés', 'Gyógyítás'];

// ---------- the 3D dice (loaded on the first throw: the physics engine is big) ----------

interface DiceBoxLike {
  init(): Promise<unknown>;
  roll(notation: unknown): Promise<unknown>;
  clear(): void;
}

let boxPromise: Promise<DiceBoxLike> | null = null;

function getBox(): Promise<DiceBoxLike> {
  boxPromise ??= (async () => {
    const [{ default: DiceBox }] = await Promise.all([import('@3d-dice/dice-box'), import('@3d-dice/dice-box/dist/style.css')]);
    const box = new DiceBox({ container: '#dice-stage', assetPath: '/assets/dice-box/', theme: 'default', themeColor: '#a8261c', scale: 6, offscreen: true, enableShadows: true }) as DiceBoxLike;
    await box.init();
    return box;
  })().catch((e) => {
    boxPromise = null; // try again next time
    throw e;
  });
  return boxPromise;
}

const sidesOf = (v: unknown): number => Number(String(v).replace(/^d/i, ''));

/**
 * The dice-box result -> what each die showed, per kind of die. Several dice of one kind come as a group (with a `rolls` list),
 * a single die comes as the die itself ({ sides, value }).
 */
function groupsFrom(results: unknown): Group[] {
  const out = new Map<number, number[]>();
  const add = (sides: number, value: unknown) => {
    let v = Number(value);
    if (sides === 100 && v === 0) v = 100; // the tens die shows 00
    out.set(sides, [...(out.get(sides) ?? []), v]);
  };
  type Die = { sides?: unknown; value?: unknown; rolls?: Die[] };
  for (const g of (Array.isArray(results) ? results : []) as Die[]) {
    const sides = sidesOf(g.sides);
    if (Array.isArray(g.rolls)) for (const r of g.rolls) add(r.sides !== undefined ? sidesOf(r.sides) : sides, r.value);
    else add(sides, g.value);
  }
  return [...out].map(([sides, values]) => ({ sides, values }));
}

/** No WebGL (or the engine did not start): a plain random throw, so the roll still works. */
const randomGroups = (counts: Group[]): Group[] =>
  counts.map((g) => ({ sides: g.sides, values: g.values.map(() => 1 + Math.floor(Math.random() * g.sides)) }));

/**
 * Bottom-left corner of the room: the floor the dice fall on, and a small tray to pick them. The dice are real physics (the
 * roller's browser decides what they land on) and the result is reported to the server: it checks the numbers, writes the log
 * line and tells the DM (see DiceToasts).
 */
export function DiceTray({ view, send }: { view: RoomView; send: Send }) {
  const isDm = view.you.role === 'dm';
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [mod, setMod] = useState(0);
  const [purpose, setPurpose] = useState('');
  const [secret, setSecret] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [note, setNote] = useState('');
  const [bubble, setBubble] = useState<{ title: string; text: string } | null>(null);
  const [table, setTable] = useState<{ open: boolean; left: number; top: number; width: number; height: number }>({ open: false, left: 0, top: 0, ...TABLE_SIZE });
  const clearTimer = useRef<number>();
  const bubbleTimer = useRef<number>();
  const closeTimer = useRef<number>();

  /** The felt table opens over the middle of the map (the centre column of the room). */
  const openTable = () => {
    const r = document.querySelector('.center-col')?.getBoundingClientRect();
    // a fixed size: the physics walls are measured once, when the engine starts
    const { width, height } = TABLE_SIZE;
    const left = Math.max(8, (r ? r.left + r.width / 2 : window.innerWidth / 2) - width / 2);
    const top = Math.max(60, (r ? r.top + r.height * 0.5 : window.innerHeight / 2) - height / 2);
    setTable({ open: true, left, top, width, height });
  };
  const closeTable = () => {
    window.clearTimeout(clearTimer.current);
    window.clearTimeout(bubbleTimer.current);
    window.clearTimeout(closeTimer.current);
    setBubble(null);
    setTable((t) => ({ ...t, open: false }));
    void getBox().then((b) => b.clear()).catch(() => {});
  };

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
    window.clearTimeout(clearTimer.current);
    window.clearTimeout(bubbleTimer.current);
    window.clearTimeout(closeTimer.current);
    setBubble(null);
    openTable();
    let groups: Group[];
    try {
      const box = await getBox();
      box.clear();
      const results = await box.roll(spec.map((s) => ({ qty: s.qty, sides: s.sides })));
      groups = groupsFrom(results);
      if (!groups.length) throw new Error('no dice in the result: ' + JSON.stringify(results).slice(0, 200));
    } catch (e) {
      console.warn('3D dice unavailable, using a plain random throw:', e);
      setNote('A 3D kocka nem indult el, sima dobás.');
      groups = randomGroups(spec.map((s) => ({ sides: s.sides, values: Array(s.qty).fill(0) })));
    }
    try {
      const s = summarizeDiceRoll(groups, mod, keep);
      send({ type: 'diceRoll', purpose: purpose.trim(), dice: groups, mod, ...(keep ? { keep } : {}), ...(secret ? { secret: true } : {}) });
      setBubble({ title: `${purpose.trim() || 'Dobás'}${secret ? ' (titkos)' : ''}`, text: s.text });
      bubbleTimer.current = window.setTimeout(() => setBubble(null), 7000);
      closeTimer.current = window.setTimeout(closeTable, 9000); // the table folds away by itself
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setRolling(false);
    }
  };

  const specFromCounts = () => PHYSICAL_SIDES.filter((s) => (counts[s] ?? 0) > 0).map((s) => ({ sides: s as number, qty: counts[s] }));
  const d20 = (n: number) => [{ sides: 20, qty: n }];

  useEffect(
    () => () => {
      window.clearTimeout(clearTimer.current);
      window.clearTimeout(bubbleTimer.current);
      window.clearTimeout(closeTimer.current);
    },
    [],
  );

  return (
    <>
      {/* the felt table over the map: the dice fall inside it (the canvas is its floor) */}
      <div className={`dice-table ${table.open ? 'open' : ''}`} style={{ left: table.left, top: table.top, width: table.width, height: table.height }}>
        <div id="dice-stage" className="dice-stage" aria-hidden />
        <button className="dice-table-close" onClick={closeTable} title="Asztal bezárása">
          ✕
        </button>
        {bubble && (
          <div className="dice-bubble">
            <b>{bubble.title}</b>
            <span>{bubble.text}</span>
          </div>
        )}
      </div>
      <div className="dice-dock">
        {open && (
          <div className="dice-panel panel">
            <h3>🎲 Kockák</h3>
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
            <div className="dice-fields">
              <label>
                Mire dobsz?
                <input list="dice-purposes" placeholder="pl. Lopakodás, Támadás…" maxLength={DICE_ROLL_LIMITS.purpose} value={purpose} onChange={(e) => setPurpose(e.target.value)} />
                <datalist id="dice-purposes">
                  {PURPOSES.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </label>
              <label>
                Módosító
                <input type="number" min={-DICE_ROLL_LIMITS.mod} max={DICE_ROLL_LIMITS.mod} value={mod} onChange={(e) => setMod(Math.max(-DICE_ROLL_LIMITS.mod, Math.min(DICE_ROLL_LIMITS.mod, Math.round(Number(e.target.value) || 0))))} />
              </label>
            </div>
            <label className="inline">
              <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} /> {isDm ? 'Csak én látom' : 'Csak a DM látja'}
            </label>
            <div className="btn-row">
              <button className="primary" disabled={rolling || !total} onClick={() => void throwDice(specFromCounts())}>
                {rolling ? 'Gurul…' : `🎲 Dobás${total ? ` (${total})` : ''}`}
              </button>
              <button disabled={rolling} title="2d20, a magasabbat tartja" onClick={() => void throwDice(d20(2), 'kh')}>
                Előny
              </button>
              <button disabled={rolling} title="2d20, az alacsonyabbat tartja" onClick={() => void throwDice(d20(2), 'kl')}>
                Hátrány
              </button>
              <button disabled={rolling} onClick={() => void throwDice(d20(1))}>
                d20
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
        <button className={`dice-toggle ${open ? 'primary' : ''}`} onClick={() => setOpen((v) => !v)} title="Kockák (3D dobás)">
          🎲
        </button>
      </div>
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
        <div key={t.key} className="dice-toast" role="button" tabIndex={0} onClick={() => setToasts((x) => x.filter((y) => y.key !== t.key))} onKeyDown={(e) => e.key === 'Enter' && setToasts((x) => x.filter((y) => y.key !== t.key))} title="Kattints a bezáráshoz">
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
