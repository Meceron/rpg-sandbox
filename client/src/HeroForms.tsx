// The world editor's forms for what a hero is made of: a race, a background, a feat.
import {
  ABILITIES,
  ABILITY_NAMES,
  SIZE_NAMES,
  SKILLS,
  type Ability,
  type BackgroundDef,
  type FeatDef,
  type GrantedSpells,
  type RaceDef,
  type SubraceDef,
} from '@rpg/shared';
import { ListField, NumField, TraitEditor } from './FormFields';

type Patch = (p: Record<string, unknown>) => void;

export const blankRace = (): RaceDef => ({ id: '', name: '', source: 'WoW', speed: 30, size: 'M', abilityBonus: {}, traits: [] });
export const blankBackground = (): BackgroundDef => ({ id: '', name: '', source: 'WoW', abilities: [], skills: [], text: '' });
export const blankFeat = (): FeatDef => ({ id: '', name: '', source: 'WoW', text: '' });

const FEAT_KINDS: [NonNullable<FeatDef['category']>, string][] = [
  ['general', 'általános'],
  ['origin', 'származási (origin)'],
  ['fighting-style', 'harcstílus'],
  ['epic', 'epikus áldás'],
  ['invocation', 'boszorkánymester-invokáció'],
  ['metamagic', 'metamágia'],
];

type Bonus = RaceDef['abilityBonus'];
function BonusFields({ value, onChange }: { value: Bonus; onChange: (b: Bonus) => void }) {
  return (
    <div className="row">
      {ABILITIES.map((a) => (
        <NumField key={a} label={ABILITY_NAMES[a]} value={value[a]} min={-5} max={5} width={64} onChange={(n) => onChange({ ...value, [a]: n })} />
      ))}
    </div>
  );
}

/** The spells a race gives by character level: a row a level, the names with commas. */
function GrantedFields({ value, onChange }: { value: GrantedSpells[]; onChange: (g: GrantedSpells[]) => void }) {
  return (
    <div className="trait-editor">
      <div className="btn-row">
        <b>Varázslatok, amiket ad</b>
        <button onClick={() => onChange([...value, { level: 1, names: [] }])}>+ varázslat-sor</button>
      </div>
      {value.map((g, i) => {
        const set = (p: Partial<GrantedSpells>) => onChange(value.map((x, j) => (j === i ? { ...x, ...p } : x)));
        return (
          <div key={i} className="row">
            <NumField label="Szinttől" value={g.level} min={1} max={20} width={70} onChange={(n) => set({ level: n ?? 1 })} />
            <div className="grow">
              <ListField label="Nevük, ahogy a katalógusban áll (vesszővel)" value={g.names} onChange={(names) => set({ names })} />
            </div>
            <button className="danger" aria-label="A varázslat-sor törlése" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              ✕
            </button>
          </div>
        );
      })}
    </div>
  );
}

const TEXT_HINT =
  'A lap és a motor az angol könyvek mondatait ismeri fel a szövegben (pl. „You have resistance to fire damage.”); amit nem ismer fel, az olvasható leírás marad.';

export function RaceForm({ d, patch }: { d: RaceDef; patch: Patch }) {
  const subs = d.subraces ?? [];
  const setSub = (i: number, p: Partial<SubraceDef>) => patch({ subraces: subs.map((s, j) => (j === i ? { ...s, ...p } : s)) });
  return (
    <>
      <div className="row">
        <NumField label="Sebesség (láb)" value={d.speed} min={0} max={120} onChange={(n) => patch({ speed: n ?? 30 })} />
        <label>
          Méret
          <select value={d.size ?? 'M'} onChange={(e) => patch({ size: e.target.value })}>
            {d.size && !(d.size in SIZE_NAMES) && <option>{d.size}</option>}
            {Object.entries(SIZE_NAMES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <b>Képességbónusz (a 2024-es fajoknál üres: ott a háttér adja)</b>
      <BonusFields value={d.abilityBonus} onChange={(abilityBonus) => patch({ abilityBonus })} />
      <TraitEditor label="Faji tulajdonságok" value={d.traits} onChange={(traits) => patch({ traits })} />
      <p className="muted small">{TEXT_HINT}</p>
      <GrantedFields value={d.spells ?? []} onChange={(spells) => patch({ spells })} />
      <div className="trait-editor">
        <div className="btn-row">
          <b>Alfajok, származások</b>
          <button onClick={() => patch({ subraces: [...subs, { id: '', name: '', source: '', abilityBonus: {}, traits: [] }] })}>+ alfaj</button>
        </div>
        {subs.map((s, i) => (
          <div key={i} className="panel trait-row">
            <div className="row">
              <input className="grow" aria-label="Alfaj neve" placeholder="Alfaj neve" value={s.name} onChange={(e) => setSub(i, { name: e.target.value })} />
              <button className="danger" aria-label="Az alfaj törlése" onClick={() => patch({ subraces: subs.filter((_, j) => j !== i) })}>
                ✕
              </button>
            </div>
            <BonusFields value={s.abilityBonus} onChange={(abilityBonus) => setSub(i, { abilityBonus })} />
            <TraitEditor label="Az alfaj tulajdonságai" value={s.traits} onChange={(traits) => setSub(i, { traits })} />
          </div>
        ))}
      </div>
    </>
  );
}

/** A row of toggles for a list of ids. */
function Picks({
  label,
  options,
  value,
  max,
  onChange,
}: {
  label: string;
  options: [string, string][];
  value: string[];
  max: number;
  onChange: (v: string[]) => void;
}) {
  return (
    <div>
      <b>
        {label} ({value.length}/{max})
      </b>
      <div className="chips">
        {options.map(([id, name]) => {
          const on = value.includes(id);
          return (
            <button
              key={id}
              className={`chip ${on ? 'on' : ''}`}
              aria-pressed={on}
              disabled={!on && value.length >= max}
              onClick={() => onChange(on ? value.filter((x) => x !== id) : [...value, id])}
            >
              {name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function BackgroundForm({ d, patch }: { d: BackgroundDef; patch: Patch }) {
  return (
    <>
      <Picks label="Képzettségek" options={SKILLS.map((s) => [s.id, s.name])} value={d.skills} max={6} onChange={(skills) => patch({ skills })} />
      <Picks
        label="2024: ezek közül emelhet képességet (+2 és +1, vagy három +1)"
        options={ABILITIES.map((a): [Ability, string] => [a, ABILITY_NAMES[a]])}
        value={d.abilities}
        max={6}
        onChange={(abilities) => patch({ abilities })}
      />
      <div className="row">
        <label className="grow">
          Eszköz-jártasság
          <input value={d.tool ?? ''} placeholder="Thieves' Tools" onChange={(e) => patch({ tool: e.target.value })} />
        </label>
        <label className="grow">
          2024: a feat neve, amit ad
          <input value={d.feat ?? ''} placeholder="Alert" onChange={(e) => patch({ feat: e.target.value })} />
        </label>
      </div>
      <label>
        Leírás
        <textarea rows={10} value={d.text} onChange={(e) => patch({ text: e.target.value })} />
      </label>
      <p className="muted small">
        A kezdő felszerelést a karakterkészítő egy ilyen sorból olvassa ki: „Equipment: Choose A or B: (A) Dagger, Rope, 10 GP; or (B) 50 GP”.
      </p>
    </>
  );
}

export function FeatForm({ d, patch }: { d: FeatDef; patch: Patch }) {
  return (
    <>
      <div className="row">
        <label>
          Fajta
          <select value={d.category ?? 'general'} onChange={(e) => patch({ category: e.target.value })}>
            {FEAT_KINDS.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="grow">
          Előfeltétel
          <input value={d.prerequisite ?? ''} placeholder="Level 4+, Strength 13+" onChange={(e) => patch({ prerequisite: e.target.value })} />
        </label>
      </div>
      <label>
        Leírás
        <textarea rows={10} value={d.text} onChange={(e) => patch({ text: e.target.value })} />
      </label>
      <p className="muted small">{TEXT_HINT} Képességemelés: „Increase your Strength or Dexterity score by 1”.</p>
    </>
  );
}
