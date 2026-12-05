import type { ClassDef, GearEntry } from '@rpg/shared';

/** The chosen option of each question, and the pieces inside them that have to be named ("any martial weapon"). */
export type ClassPicks = { options: Record<number, string>; entries: Record<string, string> };

/** What the answers so far bring, and whether everything is answered. */
export function chosenClassGear(cls: ClassDef | undefined, picks: ClassPicks): { entries: [GearEntry, string][]; gp: number; complete: boolean } {
  const entries: [GearEntry, string][] = [];
  let gp = 0;
  let complete = true;
  for (const [g, group] of (cls?.startingEquipment ?? []).entries()) {
    const option = group.length === 1 ? group[0] : group.find((o) => o.key === picks.options[g]);
    if (!option) {
      complete = false;
      continue;
    }
    gp += option.gp;
    for (const [at, entry] of option.items.entries()) {
      const picked = entry.choices ? picks.entries[`${g}-${option.key}-${at}`] : entry.name;
      if (picked) entries.push([entry, picked]);
      else complete = false;
    }
  }
  return { entries, gp, complete };
}

/** The class's starting equipment, question by question. */
export function ClassGearFields({ cls, picks, onChange }: { cls: ClassDef; picks: ClassPicks; onChange: (p: ClassPicks) => void }) {
  if (!cls.startingEquipment?.length) return null;
  return (
    <div>
      <h4>Az osztály kezdő felszerelése ({cls.name})</h4>
      {cls.startingEquipment.map((group, g) => {
        const option = group.length === 1 ? group[0] : group.find((o) => o.key === picks.options[g]);
        return (
          <fieldset key={g} className="gear-group">
            {group.length > 1 ? (
              group.map((o) => (
                <label key={o.key} className="inline">
                  <input
                    type="radio"
                    name={`class-gear-${g}`}
                    checked={picks.options[g] === o.key}
                    onChange={() => onChange({ ...picks, options: { ...picks.options, [g]: o.key } })}
                  />{' '}
                  <b>{o.key}:</b> {o.text}
                </label>
              ))
            ) : (
              <p className="small">{group[0].text}</p>
            )}
            {option?.items.map((entry, at) => {
              const key = `${g}-${option.key}-${at}`;
              return (
                entry.choices && (
                  <label key={key}>
                    {entry.name}
                    <select value={picks.entries[key] ?? ''} onChange={(e) => onChange({ ...picks, entries: { ...picks.entries, [key]: e.target.value } })}>
                      <option value="">– válassz –</option>
                      {entry.choices.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                )
              );
            })}
          </fieldset>
        );
      })}
    </div>
  );
}
