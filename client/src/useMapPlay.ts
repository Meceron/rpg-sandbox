// What a click on the battle map means, and what the map shows of it beforehand: shared by the top-down map (HexMap.tsx) and the isometric one
// (iso/IsoMap.tsx). A map only has to say which cell the pointer is over.
import { useEffect, useMemo, useState } from 'react';
import {
  areaBounds,
  areaCells,
  distance,
  getRuleset,
  groundCost,
  hexKey,
  inBounds,
  isDoor,
  offsetToAxial,
  parseTerrainRows,
  reachable,
  speedOf,
  terrainAt,
  zoneStepCost,
  type BattleView,
  type Hex,
  type TokenView,
} from '@rpg/shared';
import { lockAim, useAim } from './aimStore';
import { atCell } from './mapfx';

/** Who looks at the map, and what becomes of what they do on it. */
export interface PlayProps {
  battle: BattleView;
  rulesetId: string;
  isDm: boolean;
  playerId: string | null;
  selectedId: string | null;
  /** A right click on a token, or T with the pointer over one: it becomes the target (the target again: no target). */
  onTarget?: (id: string) => void;
  /** T away from any token starts (or ends) "the next click picks the target"; Escape ends it. */
  onPickTarget?: (how: 'toggle' | 'off') => void;
  onSelect: (id: string | null) => void;
  /** A double click on a token: its character sheet. */
  onOpen?: (id: string) => void;
  onMove: (id: string, q: number, r: number) => void;
  /** Right click on a door: toggle; `lock` = the DM asked to (un)lock it. */
  onToggleDoor?: (q: number, r: number, lock: boolean) => void;
  /** Alt + right click on a door (the DM), or a right click on a lock (a player): its dialog. */
  onDoorMenu?: (q: number, r: number) => void;
  /** The next click on the map picks a cell (placing something) instead of selecting. */
  onPickCell?: ((q: number, r: number) => void) | null;
}

export function useMapPlay(props: PlayProps) {
  const { battle, rulesetId, isDm, playerId, selectedId, onTarget, onPickTarget, onSelect, onOpen, onMove, onToggleDoor, onDoorMenu, onPickCell } = props;
  const { cols, rows, tokens, combat } = battle;
  const ruleset = getRuleset(rulesetId);
  const feet = battle.feetPerHex ?? ruleset.hexFeet; // the map's own scale wins over the ruleset's
  const [hover, setHover] = useState<Hex | null>(null);
  // the terrain arrives as text rows; parse it only when the text really changed (every server message is a fresh object)
  const terrainKey = battle.terrainRows.join('\n');
  const terrain = useMemo(() => parseTerrainRows(terrainKey ? terrainKey.split('\n') : [], cols, rows), [terrainKey, cols, rows]);

  const selected = tokens.find((t) => t.id === selectedId) ?? null;
  const aim = useAim(); // an area spell is being aimed: the template follows the pointer, a click locks it
  const aimCaster = aim ? (tokens.find((t) => t.id === aim.casterId) ?? null) : null;
  const canControl = (t: TokenView) => isDm || (t.kind === 'pc' && t.ownerId === playerId);

  // What the player does not know is hidden by the fog: nothing may be shown there that lies on the ground.
  const fogKey = isDm || !battle.fog ? null : battle.fog.rows.join('\n');
  const [unknown, remembered] = useMemo(() => {
    if (fogKey === null) return [null, null];
    const text = fogKey.split('\n');
    const sets = [new Set<string>(), new Set<string>()];
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++) {
        const { q, r } = offsetToAxial(col, row);
        sets[Number(text[row]?.[col] ?? '0')]?.add(hexKey(q, r));
      }
    return sets;
  }, [fogKey, cols, rows]);
  const known = (c: { q: number; r: number }) => !unknown?.has(hexKey(c.q, c.r));

  // T targets what the pointer is over, wherever the focus is (but not while typing, nor behind a window)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('.modal-back')) return;
      if (e.key === 'Escape') return onPickTarget?.('off');
      if (e.key.toLowerCase() !== 't') return;
      const tok = hover && atCell(tokens, hover);
      if (tok) onTarget?.(tok.id);
      else onPickTarget?.('toggle');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [hover, tokens, onTarget, onPickTarget]);

  /** A point-origin template can only be put within the spell's range. */
  const aimInRange = (h: Hex): boolean =>
    !aim || !aimCaster || aim.area.origin === 'self' || aim.rangeFt === null || distance({ q: aimCaster.q, r: aimCaster.r }, h) * feet <= aim.rangeFt;

  // Movement preview for the selected token (what the server will allow on a player's turn).
  const controlsSelected = !!selected && canControl(selected);
  const reach = useMemo(() => {
    if (!selected || !controlsSelected) return null;
    const isTurn = combat.active && combat.turnTokenId === selected.id;
    const budget = Math.floor((speedOf(selected) * (1 + (combat.active ? (selected.dashes ?? 0) : 0))) / feet) - (combat.active ? selected.movementUsed : 0);
    if (combat.active && !isTurn && !isDm) return null;
    // a spell area that is difficult terrain for this token (Spirit Guardians, Insect Plague ...): a step in it costs double, like on the server
    const slow = new Set(
      (battle.zones ?? []).filter((z) => z.difficult && !z.spares?.includes(selected.id)).flatMap((z) => z.cells.map((c) => hexKey(c.q, c.r))),
    );
    const ground = groundCost({ terrain, furniture: battle.furniture, walls: battle.walls });
    return reachable({ q: selected.q, r: selected.r }, Math.max(0, budget), {
      inBounds: (q, r) => inBounds(cols, rows, q, r),
      cost: (q, r, from) => {
        const c = ground(q, r, from);
        if (c === null) return null;
        const occ = tokens.find((t) => t.q === q && t.r === r && t.id !== selected.id);
        return occ && occ.kind !== selected.kind ? null : zoneStepCost(c, slow.has(hexKey(q, r)));
      },
    });
  }, [selected, controlsSelected, combat, feet, isDm, terrain, tokens, cols, rows, battle.zones, battle.furniture, battle.walls]);
  /** The cells to show as within reach: free ones the viewer knows. */
  const reachKeys = useMemo(() => {
    const occupied = new Set(tokens.map((t) => hexKey(t.q, t.r)));
    return reach ? [...reach.keys()].filter((key) => !occupied.has(key) && !unknown?.has(key)) : [];
  }, [reach, tokens, unknown]);

  // the template of an area spell: the cells it covers at the locked cell (or under the pointer)
  const aimAt = aim ? (aim.locked ?? hover) : null;
  const aimOut = !!(aim && aimAt && !aimInRange(aimAt));
  const aimArea = aim?.area;
  const [casterQ, casterR, atQ, atR] = [aimCaster?.q, aimCaster?.r, aimAt?.q, aimAt?.r];
  const aimCells = useMemo(() => {
    if (!aimArea || casterQ === undefined || casterR === undefined || atQ === undefined || atR === undefined) return null;
    return areaCells(aimArea, { q: casterQ, r: casterR }, { q: atQ, r: atR }, feet, areaBounds(terrain, cols, rows, battle.walls));
  }, [aimArea, casterQ, casterR, atQ, atR, feet, cols, rows, terrain, battle.walls]);
  /** The creatures the template would reach. */
  const aimHits = useMemo(() => {
    const keys = new Set((aimCells ?? []).map((h) => hexKey(h.q, h.r)));
    return aimOut ? [] : tokens.filter((t) => !t.dead && keys.has(hexKey(t.q, t.r)));
  }, [aimCells, aimOut, tokens]);

  /** The left button on a cell (null = beside the map). */
  const click = (h: Hex | null): void => {
    // aiming: the click chooses the point / direction (never selects or moves)
    if (aim && aimCaster) return void (h && aimInRange(h) && lockAim(h));
    if (onPickCell && h) return onPickCell(h.q, h.r);
    if (!h) return onSelect(null);
    const tok = atCell(tokens, h);
    // a second click takes the DM's selection back; a player's own hero stays selected (it is selected by itself, the first click must not drop it)
    if (tok) return onSelect(tok.id === selectedId && isDm ? null : tok.id);
    if (selected && canControl(selected)) onMove(selected.id, h.q, h.r);
    else onSelect(null);
  };
  /** A double click. */
  const open = (h: Hex | null): void => {
    const tok = h && !aim && !onPickCell ? atCell(tokens, h) : undefined;
    if (!tok || !onOpen) return;
    onSelect(tok.id);
    onOpen(tok.id);
  };
  /** The right button: a target, or a door. */
  const rightClick = (h: Hex | null, e: { altKey: boolean; shiftKey: boolean }, targets = true): void => {
    if (!h) return;
    const tok = targets && !aim && !onPickCell && atCell(tokens, h);
    if (tok && onTarget) return onTarget(tok.id);
    const ground = terrainAt(terrain, h.q, h.r);
    if (!isDoor(ground)) return;
    const lockedWithLock = ground === 'lockeddoor' && !!battle.locks?.[`${h.q},${h.r}`];
    if (onDoorMenu && ((isDm && e.altKey) || (!isDm && lockedWithLock))) onDoorMenu(h.q, h.r);
    else onToggleDoor?.(h.q, h.r, e.shiftKey);
  };

  return {
    ruleset,
    feet,
    terrain,
    hover,
    setHover,
    selected,
    aim,
    aimCaster,
    aimAt,
    aimOut,
    aimCells,
    aimHits,
    reachKeys,
    unknown,
    remembered,
    known,
    /** Cells from the selected creature to the pointer. */
    dist: selected && hover ? distance(selected, hover) : null,
    // a narrower field of view than 360: the heroes look somewhere, and an arrow on each token shows where
    showFacing: !!battle.fog && battle.fog.arc < 360,
    click,
    open,
    rightClick,
  };
}
