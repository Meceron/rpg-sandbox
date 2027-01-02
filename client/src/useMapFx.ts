// What just happened on the battle map, turned into things to show: who flies, rises, fades, spreads. Shared by the top-down map and the
// isometric one; the places are in map units (MAP_CELL).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { hexToPixel, type BattleView, type TokenView, type ZoneView } from '@rpg/shared';
import type { Placed, Shot } from './MapFxLayer';
import { batchTimeline, FLIGHT_MS, useAnimations, type Burst, type FxBatch, type Pulse, type Timeline } from './mapfx';
import { MAP_CELL } from './mapView';

const NOTHING: Timeline = { bursts: [], pulses: [], strikes: [], moves: new Map(), hits: [] };

export function useMapFx(battle: BattleView, fx: FxBatch | undefined) {
  const { tokens } = battle;
  const [animate, switchAnimate] = useAnimations();
  // what happened before this map was opened (or the animations were switched on) is not played
  const [since, setSince] = useState(fx?.n ?? 0);
  const live = animate && fx && fx.n > since ? fx : null;
  const timeline = useMemo(
    () => (live ? batchTimeline(live, (id) => tokens.find((t) => t.id === id) ?? null) : NOTHING),
    // where they stood when the batch arrived
    // eslint-disable-next-line react-hooks/exhaustive-deps -- where the tokens stood when the batch arrived, not where they stand later
    [live],
  );
  // tokens that show up later fade in, the ones that leave fade out
  const [opened, setOpened] = useState(false);
  useEffect(() => setOpened(true), []);
  const [ghosts, setGhosts] = useState<TokenView[]>([]);
  // the numbers rising from the tokens; they stay until their own animation ends
  const [floats, setFloats] = useState<Placed[]>([]);
  const [shots, setShots] = useState<Shot[]>([]);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [pulses, setPulses] = useState<(Pulse & { x: number; y: number })[]>([]);
  // the areas that ended: they fade out before they go
  const [oldZones, setOldZones] = useState<ZoneView[]>([]);
  const lastZones = useRef(battle.zones);
  useLayoutEffect(() => {
    const before = lastZones.current ?? [];
    lastZones.current = battle.zones;
    const gone = animate ? before.filter((p) => !(battle.zones ?? []).some((z) => z.id === p.id)) : [];
    if (gone.length) setOldZones((list) => [...list.filter((x) => !gone.some((y) => y.id === x.id)), ...gone]);
  }, [battle.zones, animate]);
  const lastTokens = useRef(tokens);
  const shown = useRef(0);
  useLayoutEffect(() => {
    const before = lastTokens.current;
    lastTokens.current = tokens;
    const gone = animate ? before.filter((p) => !tokens.some((t) => t.id === p.id)) : [];
    if (gone.length) setGhosts((g) => [...g.filter((x) => !gone.some((y) => y.id === x.id)), ...gone]);
    if (!live || live.n === shown.current) return;
    shown.current = live.n;
    const where = (id: string) => {
      const t = tokens.find((x) => x.id === id) ?? before.find((x) => x.id === id);
      return t ? hexToPixel(t.q, t.r, MAP_CELL) : null;
    };
    const placed = timeline.hits.flatMap((h) => {
      const at = where(h.id);
      return at ? [{ ...h, ...at }] : [];
    });
    if (placed.length) setFloats((list) => [...list, ...placed]);
    const flying = timeline.strikes.flatMap((s, nth) => {
      const from = where(s.id);
      const to = where(s.targetId);
      return s.style !== 'melee' && from && to ? [{ ...s, from, to, nth }] : [];
    });
    // an area aimed at a point: one bolt flies there before it goes off
    for (const [nth, b] of timeline.bursts.entries()) {
      if (!b.flight) continue;
      flying.push({
        type: 'strike',
        id: '',
        targetId: '',
        style: 'magic',
        result: 'hit',
        ...(b.damageType ? { damageType: b.damageType } : {}),
        key: `${b.key}-f${nth}`,
        delay: 0,
        land: FLIGHT_MS,
        from: hexToPixel(b.flight.from.q, b.flight.from.r, MAP_CELL),
        to: hexToPixel(b.flight.to.q, b.flight.to.r, MAP_CELL),
        nth: 1, // straight, not bent aside
      });
    }
    if (flying.length) setShots((list) => [...list, ...flying]);
    if (timeline.bursts.length) setBursts((list) => [...list, ...timeline.bursts]);
    const rings = timeline.pulses.flatMap((p) => {
      const at = where(p.id);
      return at ? [{ ...p, ...at }] : [];
    });
    if (rings.length) setPulses((list) => [...list, ...rings]);
  }, [tokens, animate, live, timeline]);
  /** The jump of a token that just attacked in melee. */
  const lungeOf = (t: TokenView) => {
    const s = timeline.strikes.find((x) => x.id === t.id && x.style === 'melee');
    const target = s && tokens.find((x) => x.id === s.targetId);
    return s && target ? { key: s.key, delay: s.delay, from: hexToPixel(t.q, t.r, MAP_CELL), to: hexToPixel(target.q, target.r, MAP_CELL) } : undefined;
  };

  return {
    animate,
    toggleAnimate: () => {
      setSince(fx?.n ?? 0);
      setFloats([]);
      setShots([]);
      setGhosts([]);
      switchAnimate();
    },
    /** The latest batch, when it is to be played. */
    live,
    timeline,
    /** The map has been on the screen: whoever shows up now is new. */
    opened,
    ghosts,
    floats,
    shots,
    bursts,
    pulses,
    oldZones,
    lungeOf,
    /** An effect is over. */
    done: {
      zone: (id: string) => setOldZones((list) => list.filter((x) => x.id !== id)),
      ghost: (id: string) => setGhosts((list) => list.filter((x) => x.id !== id)),
      burst: (key: string) => setBursts((list) => list.filter((x) => x.key !== key)),
      pulse: (key: string) => setPulses((list) => list.filter((x) => x.key !== key)),
      shot: (key: string) => setShots((list) => list.filter((x) => x.key !== key)),
      float: (key: string) => setFloats((list) => list.filter((x) => x.key !== key)),
    },
  };
}
