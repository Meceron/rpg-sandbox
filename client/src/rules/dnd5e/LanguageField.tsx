import { LANGUAGE_PICKS, LANGUAGE_TYPE_NAMES, isCommon, languageFits, type Catalog, type Character, type LanguageDef } from '@rpg/shared';

type Patch = (p: Partial<Character>) => void;

/**
 * The languages of the hero: Common is everybody's, the player picks LANGUAGE_PICKS more from the world's books (the ones of the hero's
 * people first). No rule effect. A DM may set more. Nothing when the books of the world bring no languages.
 */
export function LanguageField({ catalog, draft, onChange, dm }: { catalog: Catalog; draft: Character; onChange: Patch; dm?: boolean }) {
  const all = catalog.languages ?? [];
  if (!all.length) return null;
  const picked = draft.languages ?? [];
  const byId = (id: string) => all.find((l) => l.id === id);
  const race = catalog.races.find((r) => r.id === draft.raceId)?.name;
  // one per name: a world of several books may carry the same language twice
  const spoken = new Set(picked.map((id) => byId(id)?.name.toLowerCase()));
  const seen = new Set<string>();
  const free = all
    .filter((l) => !isCommon(l) && !spoken.has(l.name.toLowerCase()) && !seen.has(l.name.toLowerCase()) && seen.add(l.name.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const fits = free.filter((l) => languageFits(l, race));
  const rest = free.filter((l) => !fits.includes(l));
  const group = (label: string, list: LanguageDef[]) =>
    list.length > 0 && (
      <optgroup key={label} label={label}>
        {list.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
            {l.origin ? ` – ${l.origin}` : ''}
          </option>
        ))}
      </optgroup>
    );
  const canAdd = dm || picked.length < LANGUAGE_PICKS;
  return (
    <div className="languages">
      <span className="muted small">Nyelvek:</span> <span className="chip">Common</span>
      {picked.map((id) => (
        <span key={id} className="chip" title={byId(id)?.origin ? `Beszélői: ${byId(id)!.origin}` : undefined}>
          {byId(id)?.name ?? id}{' '}
          <button className="chip-x" aria-label={`${byId(id)?.name ?? id} törlése`} onClick={() => onChange({ languages: picked.filter((x) => x !== id) })}>
            ✕
          </button>
        </span>
      ))}
      {canAdd && (
        <select value="" aria-label="Nyelv felvétele" onChange={(e) => e.target.value && onChange({ languages: [...picked, e.target.value] })}>
          <option value="">+ Nyelv… ({Math.max(0, LANGUAGE_PICKS - picked.length)} választható)</option>
          {group(race ? `A fajodé (${race})` : 'A fajodé', fits)}
          {group(
            'Általános',
            rest.filter((l) => l.type === 'standard'),
          )}
          {(['rare', 'exotic', 'secret'] as const).map((t) =>
            group(
              LANGUAGE_TYPE_NAMES[t][0].toUpperCase() + LANGUAGE_TYPE_NAMES[t].slice(1),
              rest.filter((l) => l.type === t),
            ),
          )}
        </select>
      )}
    </div>
  );
}
