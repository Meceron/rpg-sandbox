import { NumInput } from './Panels';

/** How many heroes of what level, where the heroes are not known yet. */
export function PartySize({ value, onChange }: { value: { heroes: number; level: number }; onChange: (v: { heroes: number; level: number }) => void }) {
  const within = (n: number, max: number) => Math.min(max, Math.max(1, Math.floor(n) || 1));
  return (
    <div className="btn-row party-size">
      <label className="inline">
        Hősök száma <NumInput width={50} value={value.heroes} min={1} max={10} onCommit={(n) => onChange({ ...value, heroes: within(n, 10) })} />
      </label>
      <label className="inline">
        Szintjük <NumInput width={50} value={value.level} min={1} max={20} onCommit={(n) => onChange({ ...value, level: within(n, 20) })} />
      </label>
    </div>
  );
}
