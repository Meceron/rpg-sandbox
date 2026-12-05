import { subclassDue, type Catalog, type Character } from '@rpg/shared';

/** The subclass on the sheet: shown from the level the class chooses at. Once chosen, a player does not swap it. */
export function SubclassField({
  draft,
  catalog,
  locked,
  onChange,
}: {
  draft: Character;
  catalog: Catalog;
  locked: boolean;
  onChange: (subclassId: string | undefined) => void;
}) {
  const cls = catalog.classes.find((k) => k.id === draft.classId);
  if (!cls?.subclasses?.length || (!draft.subclassId && !subclassDue(cls, draft.level))) return null;
  return (
    <label>
      Alosztály
      <select value={draft.subclassId ?? ''} disabled={locked && !!draft.subclassId} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">– válassz –</option>
        {cls.subclasses.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name} ({s.source})
          </option>
        ))}
      </select>
    </label>
  );
}
