// The window of the suggested enemies: for the list of a scene, or straight onto the map.
import type { EncounterEntry, MonsterDef, RoomView } from '@rpg/shared';
import { rulesUiFor } from './rules';

/** The landscape of a generated picture: a map of the world tells its own, the others carry it. */
export const landOf = (view: RoomView, on: { mapId: string; atlas?: boolean; land?: string } | null | undefined): string | undefined =>
  on?.atlas ? view.atlas.maps.find((m) => m.id === on.mapId)?.land : on?.land;

export function FoeIdeasDialog({
  view,
  monsters,
  already,
  land,
  action,
  onAccept,
  onClose,
}: {
  view: RoomView;
  monsters: MonsterDef[] | null;
  /** The enemies who are there already. */
  already: { cr: string; count: number }[];
  /** The landscape of the map, where it is known (see landOf). */
  land?: string;
  /** What the button of a suggestion says. */
  action: string;
  onAccept: (foes: EncounterEntry[]) => void;
  onClose: () => void;
}) {
  const Ideas = rulesUiFor(view.rulesetId).EncounterIdeas;
  if (!Ideas) return null;
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal home-dialog foe-ideas" role="dialog" aria-label="Ellenfél-ajánló">
        <div className="modal-head">
          <h2>Ellenfél-ajánló</h2>
          <button aria-label="Bezár" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="home-dialog-body">
          {!monsters ? (
            <p className="muted">Betöltés…</p>
          ) : !monsters.length ? (
            <p className="muted">A bestiary üres, nincs miből ajánlani.</p>
          ) : (
            <Ideas
              view={view}
              monsters={monsters}
              already={already}
              land={land}
              action={action}
              onAccept={(foes) => {
                onAccept(foes);
                onClose();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
