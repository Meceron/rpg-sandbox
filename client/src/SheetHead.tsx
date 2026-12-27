import { raceLabel, type Catalog, type Character } from '@rpg/shared';
import { Avatar } from './Portrait';

/** The top of the sheet's window: whose sheet it is; with nobody chosen, the window's own title. */
export function SheetHead({
  character: c,
  catalog,
  title,
  book,
  onClose,
}: {
  character: Character | null;
  catalog: Catalog | null;
  title: string;
  /** The rule book (and world) the hero belongs to. */
  book?: string | null;
  onClose: () => void;
}) {
  const kind = c && catalog && [raceLabel(c, catalog), catalog.classes.find((k) => k.id === c.classId)?.name].filter(Boolean).join(' ');
  return (
    <div className="modal-head">
      {c ? (
        <div className="cs-who">
          <span className="cs-face">
            <Avatar file={c.portrait} name={c.name} size={60} />
            <b aria-hidden>{c.level}</b>
          </span>
          <div>
            <h2>{c.name}</h2>
            <span>{[kind, `${c.level}. szint`, `${c.xp} XP`, book].filter(Boolean).join(', ')}</span>
          </div>
        </div>
      ) : (
        <h2>{title}</h2>
      )}
      <button onClick={onClose}>✕ Bezár</button>
    </div>
  );
}
