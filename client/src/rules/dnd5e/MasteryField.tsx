import { MASTERY_MAX, masteryCount, masteryKinds, weaponKind, type Character, type Derived, type ItemDef } from '@rpg/shared';

type Patch = (p: Partial<Character>) => void;

/**
 * Weapon Mastery (2024): the kinds of weapons whose mastery property the hero uses, as many as the class gives at its level (a DM may set
 * more). Nothing for a hero without Weapon Mastery. While none is chosen, every weapon's mastery counts (a hero made before this choice).
 */
export function MasteryField({ draft, d, items, onChange, dm }: { draft: Character; d: Derived; items: ItemDef[]; onChange: Patch; dm?: boolean }) {
  const count = masteryCount(d.features, draft.classId, d.cls?.name ?? '', draft.level);
  const picked = draft.masteries ?? [];
  if (!count && !picked.length) return null;
  const kinds = masteryKinds(items);
  const chosen = new Set(picked.map(weaponKind));
  const free = kinds.filter((k) => !chosen.has(weaponKind(k.name)));
  const mastery = (name: string) => kinds.find((k) => weaponKind(k.name) === weaponKind(name))?.mastery;
  const canAdd = (dm ? MASTERY_MAX : count) > picked.length;
  return (
    <div className="languages">
      <span className="muted small" title="A Weapon Mastery csak ezeknek a fegyverfajtáknak a mesterségét adja">
        Fegyver-mesterség ({picked.length}/{count}):
      </span>{' '}
      {!picked.length && <span className="muted small">még nincs választva, addig minden fegyveré hat </span>}
      {picked.map((name) => (
        <span key={name} className="chip" title={mastery(name) ? `Mesterség: ${mastery(name)}` : undefined}>
          {name}
          {mastery(name) ? ` (${mastery(name)})` : ''}{' '}
          <button className="chip-x" aria-label={`${name} törlése`} onClick={() => onChange({ masteries: picked.filter((x) => x !== name) })}>
            ✕
          </button>
        </span>
      ))}
      {canAdd && free.length > 0 && (
        <select value="" aria-label="Fegyverfajta felvétele" onChange={(e) => e.target.value && onChange({ masteries: [...picked, e.target.value] })}>
          <option value="">+ Fegyverfajta… ({Math.max(0, count - picked.length)} választható)</option>
          {free.map((k) => (
            <option key={k.name} value={k.name}>
              {k.name} – {k.mastery}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
