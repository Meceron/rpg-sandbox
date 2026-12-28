// The pins of an atlas map in the world editor: the picture with the pins on it (the stage), the form of the chosen one (the console's
// middle) and the commands. A battle map and a free map use the same three.
import { useMemo, useRef, useState } from 'react';
import { PIN_KINDS, type AtlasMapView, type AtlasPin, type AtlasPinPatch, type PinKind } from '@rpg/shared';
import { api, atlasEditorImageUrl } from './api';
import { useImageKey } from './imageKey';
import { Command } from './RoomParts';

export type Run = (fn: () => Promise<unknown>) => Promise<void>;

export interface PinsState {
  map: AtlasMapView;
  maps: AtlasMapView[];
  list: AtlasPin[];
  pin: AtlasPin | null;
  pick: (id: string | null) => void;
  /** The next click on the picture puts a pin there. */
  adding: boolean;
  setAdding: (on: boolean) => void;
  /** Change a pin on the screen only (while it is dragged, while something is typed). */
  draft: (id: string, p: AtlasPinPatch) => void;
  save: (id: string, p: AtlasPinPatch) => void;
  add: (at: { x: number; y: number }) => void;
  remove: (id: string) => void;
  /** Open another map of the world (where a pin leads). */
  openMap: (id: string) => void;
}

type Drafts = Record<string, AtlasPinPatch>;

export function usePins(
  map: AtlasMapView,
  maps: AtlasMapView[],
  run: Run,
  onReload: () => Promise<unknown>,
  onSaved: (pin: AtlasPin) => void,
  openMap: (id: string) => void,
): PinsState {
  const [drafts, setDrafts] = useState<Drafts>({}); // what is written or dragged here and is not on the server yet
  const [pinId, setPinId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const list = useMemo(() => map.pins.map((p) => ({ ...p, ...drafts[p.id] })), [map.pins, drafts]);
  const draft = (id: string, p: AtlasPinPatch) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...p } }));
  return {
    map,
    maps,
    list,
    pin: list.find((p) => p.id === pinId) ?? null,
    pick: setPinId,
    adding,
    setAdding,
    draft,
    save: (id, p) => {
      draft(id, p);
      void run(async () => {
        onSaved(await api.updateAtlasPin(map.id, id, p));
        // the server has it; what was written since stays a draft
        const kept = (d: AtlasPinPatch) => Object.fromEntries(Object.entries(d).filter(([k, v]) => p[k as keyof AtlasPinPatch] !== v));
        setDrafts((d) => ({ ...d, [id]: kept(d[id] ?? {}) }));
      });
    },
    add: (at) => {
      setAdding(false);
      void run(async () => {
        const made = await api.addAtlasPin(map.id, at);
        await onReload();
        setPinId(made.id);
      });
    },
    remove: (id) =>
      void run(async () => {
        await api.deleteAtlasPin(map.id, id);
        setPinId(null);
        await onReload();
      }),
    openMap,
  };
}

/** The picture with its pins: a click puts a new one down (while adding), a drag moves one, a double click follows it. */
export function PinStage({ pins }: { pins: PinsState }) {
  const { map, list, pin, adding } = pins;
  const imageKey = useImageKey();
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const [wide, setWide] = useState(false); // the picture at its own size, to be scrolled

  const fraction = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  if (!map.image)
    return (
      <div className="pin-stage empty">
        <p>Ehhez a térképhez még nincs kép. Tölts fel egyet, és utána tehetsz rá pineket.</p>
      </div>
    );
  return (
    <div className={`pin-stage ${wide ? 'wide' : ''}`}>
      <button className="pin-zoom" aria-pressed={wide} onClick={() => setWide(!wide)}>
        {wide ? 'Egész kép' : 'Eredeti méret'}
      </button>
      <div
        ref={box}
        className={`pin-canvas ${adding ? 'adding' : ''}`}
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget.querySelector('img')) return;
          if (adding) pins.add(fraction(e));
          else pins.pick(null);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          d.moved ||= Math.hypot(e.clientX - d.x, e.clientY - d.y) > 3;
          if (d.moved) pins.draft(d.id, fraction(e));
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d?.moved) pins.save(d.id, fraction(e));
        }}
      >
        <img src={atlasEditorImageUrl(map.id, map.image, imageKey)} alt={map.name} draggable={false} />
        {map.kind === 'free' && map.crop && (
          <span
            className="crop-frame"
            style={{ left: `${map.crop.x * 100}%`, top: `${map.crop.y * 100}%`, width: `${map.crop.w * 100}%`, height: `${map.crop.h * 100}%` }}
          />
        )}
        {list.map((p) => (
          <span
            key={p.id}
            className={`atlas-pin ${p.id === pin?.id ? 'sel' : ''} ${p.linkMapId ? 'linked' : ''}`}
            style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
            title={p.linkMapId ? `${p.title} (dupla kattintás: a térkép megnyitása)` : p.title}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              drag.current = { id: p.id, x: e.clientX, y: e.clientY, moved: false };
              pins.pick(p.id);
            }}
            onDoubleClick={() => p.linkMapId && pins.openMap(p.linkMapId)}
          >
            {PIN_KINDS[p.kind].icon}
            <span className="pin-label">{p.title}</span>
          </span>
        ))}
      </div>
      <p className="stage-hint" aria-live="polite">
        {adding ? 'Kattints a képre, oda kerül a pin. (Esc: mégse)' : list.length ? 'Húzással áthelyezheted a pineket.' : ''}
      </p>
    </div>
  );
}

/** What the chosen pin says and where it leads. */
export function PinForm({ pins }: { pins: PinsState }) {
  const { pin, map, maps } = pins;
  if (!pin) return <p className="muted">Kattints egy pinre a képen, és itt átírhatod.</p>;
  return (
    <div className="pin-form" key={pin.id}>
      <div className="row">
        <label className="grow">
          Pin neve
          <input value={pin.title} onChange={(e) => pins.draft(pin.id, { title: e.target.value })} onBlur={() => pins.save(pin.id, { title: pin.title })} />
        </label>
        <label>
          Fajtája
          <select value={pin.kind} onChange={(e) => pins.save(pin.id, { kind: e.target.value as PinKind })}>
            {Object.entries(PIN_KINDS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.icon} {v.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grow">
          Ide vezet
          <select value={pin.linkMapId ?? ''} onChange={(e) => pins.save(pin.id, { linkMapId: e.target.value || null })}>
            <option value="">— (sehová)</option>
            {maps
              .filter((m) => m.id !== map.id)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.kind === 'battle' ? '⬡ ' : ''}
                  {m.name}
                </option>
              ))}
          </select>
        </label>
      </div>
      <label>
        Megjegyzés (a játékosok is látják)
        <textarea
          rows={2}
          value={pin.note}
          onChange={(e) => pins.draft(pin.id, { note: e.target.value })}
          onBlur={() => pins.save(pin.id, { note: pin.note })}
        />
      </label>
    </div>
  );
}

export function PinCommands({ pins }: { pins: PinsState }) {
  const { pin, map } = pins;
  return (
    <>
      <Command
        name="Új pin"
        icon="pin"
        plate="gold"
        title={map.image ? 'A következő kattintás helyére kerül' : 'Előbb tölts fel egy képet'}
        disabled={!map.image}
        on={pins.adding}
        onClick={() => pins.setAdding(!pins.adding)}
      />
      <Command
        name="Megnyitás"
        icon="map"
        plate="nature"
        title={pin?.linkMapId ? 'A térkép, ahová a pin vezet' : 'Ez a pin nem vezet térképre („Ide vezet”)'}
        disabled={!pin?.linkMapId}
        onClick={() => pin?.linkMapId && pins.openMap(pin.linkMapId)}
      />
      <Command
        name="Pin törlése"
        icon="trash"
        plate="blood"
        disabled={!pin}
        onClick={() => pin && confirm(`Törlöd ezt a pint: ${pin.title}?`) && pins.remove(pin.id)}
      />
    </>
  );
}
