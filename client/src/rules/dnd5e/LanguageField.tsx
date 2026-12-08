import {
  isShadowed,
  FACTION_NAMES,
  LANGUAGE_PICKS,
  LANGUAGE_TYPE_NAMES,
  baseLanguageOf,
  factionOf,
  languageFits,
  languageOpen,
  sidedLanguages,
  type Catalog,
  type Character,
  type LanguageDef,
} from '@rpg/shared';

type Patch = (p: Partial<Character>) => void;

/**
 * The languages of the hero: the base language is given (Common; in a WoW world the side's: Common for the Alliance, Orcish for the
 * Horde, a choice for a people of no side), the player picks LANGUAGE_PICKS more from the world's books: the hero's people's own first,
 * then the general languages of their side, then the rare ones everybody may learn. No rule effect. A DM may set more. Nothing when the
 * books of the world bring no languages.
 */
export function LanguageField({ catalog, draft, onChange, dm }: { catalog: Catalog; draft: Character; onChange: Patch; dm?: boolean }) {
  const all = catalog.languages ?? [];
  if (!all.length) return null;
  const picked = draft.languages ?? [];
  const byId = (id: string) => all.find((l) => l.id === id);
  const raceDef = catalog.races.find((r) => r.id === draft.raceId);
  const sub = raceDef?.subraces?.find((s) => s.id === draft.subraceId);
  const race = sub?.name ?? raceDef?.name;
  const sided = sidedLanguages(all);
  const faction = sided ? factionOf(raceDef?.name, sub?.name) : undefined;
  const base = baseLanguageOf(draft, catalog);
  // one per name: a world of several books may carry the same language twice
  const spoken = new Set(picked.map((id) => byId(id)?.name.toLowerCase()));
  const seen = new Set<string>();
  const free = all
    .filter((l) => !isShadowed(l) && !spoken.has(l.name.toLowerCase()) && !seen.has(l.name.toLowerCase()) && seen.add(l.name.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  // a WoW Human or Orc has no language of their own besides the base one (Common, Orcish): the sign languages are general ones for them
  const ownGroup = !faction || !/^(human|orc)$/i.test(raceDef?.name ?? '');
  const fits = ownGroup ? free.filter((l) => languageFits(l, race) && languageOpen(l, faction, base, true)) : [];
  const rest = free.filter((l) => !fits.includes(l) && (dm || languageOpen(l, faction, base)));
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
  // a people of no side learns the general languages of the side of the base language they chose
  const mine = faction === 'neutral' ? (base === 'Orcish' ? 'horde' : 'alliance') : faction;
  const side = mine ? ` – ${FACTION_NAMES[mine]}` : '';
  return (
    <div className="languages">
      <span className="muted small">Nyelvek:</span>{' '}
      {faction === 'neutral' ? (
        <select
          value={draft.baseLanguage ?? 'common'}
          aria-label="Alapnyelv"
          title="Semleges nép: az alapnyelvet te választod (Szövetség: Common, Horda: Orcish)"
          onChange={(e) => onChange({ baseLanguage: e.target.value as Character['baseLanguage'] })}
        >
          <option value="common">Common (Szövetség)</option>
          <option value="orcish">Orcish (Horda)</option>
        </select>
      ) : (
        <span className="chip" title={faction ? `Alapnyelv (${FACTION_NAMES[faction]})` : 'Alapnyelv'}>
          {base}
        </span>
      )}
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
            `Általános${side}`,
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
