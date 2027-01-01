// The window of the suggested enemies: for the list of a scene, or straight onto the map.
import { TOWN, type EncounterEntry, type MonsterDef, type RoomView } from '@rpg/shared';
import { rulesUiFor } from './rules';

interface Generated {
  land?: string;
  town?: boolean;
}
/** A map of the world tells what was generated, the other pictures carry it. */
const generatedOf = (view: RoomView, on: ({ mapId: string; atlas?: boolean } & Generated) | null | undefined): Generated | null | undefined =>
  on?.atlas ? view.atlas.maps.find((m) => m.id === on.mapId) : on;

/** The landscape of a generated picture. */
export const landOf = (...on: Parameters<typeof generatedOf>): string | undefined => generatedOf(...on)?.land;

/** Where the enemies of a generated map live: a settlement counts as one, whatever landscape is around it. */
export const homeOfFoes = (map: Generated | null | undefined): string | undefined => (map?.town ? TOWN : map?.land);
export const foeLandOf = (...on: Parameters<typeof generatedOf>): string | undefined => homeOfFoes(generatedOf(...on));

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
  /** The landscape of the map, where it is known (see foeLandOf). */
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
