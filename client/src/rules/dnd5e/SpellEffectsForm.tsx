import { adoptEffects, describeEffects, effects5e, releaseEffects, type RiderStep, type SpellDef, type SpellEffects5e } from '@rpg/shared';
import type { SpellEffectsProps } from '..';

type Fx = SpellEffects5e;
const TEXT_NOTE = 'A motor ezeket most a leírás angol szövegéből olvassa ki, ezért a leírás átírása a hatást is módosíthatja.';

/** The 5e rules a spell's description tells (a mark, a buff, darts, target counts ...): shown as the game reads them now, and editable once they are written down. */
export function SpellEffectsForm({ spell, patch }: SpellEffectsProps) {
  const fx = effects5e(spell);
  const set = (p: Partial<Fx>) => {
    const next: Fx = { ...fx, ...p };
    for (const k of Object.keys(next) as (keyof Fx)[]) if (next[k] === undefined) delete next[k];
    patch({ effects: { ...spell.effects, '5e': next } });
  };
  const adopt = () => {
    const a: SpellDef = adoptEffects(spell as SpellDef);
    patch({ effects: a.effects, save: a.save });
  };
  const release = () => patch({ effects: releaseEffects(spell as SpellDef).effects });

  return (
    <section className="spell-effects">
      <h4>Hatások (D&amp;D 5e)</h4>
      <div className="panel">
        <b>A játék ezt fogja csinálni</b>
        <ul className="small">
          {describeEffects(spell as SpellDef).map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
      {!fx ? (
        <div className="btn-row">
          <button
            onClick={adopt}
            title="Leírja a hatásokat úgy, ahogy a motor most olvassa: a játékban semmi sem változik, de utána a leírás átírása nem érinti őket."
          >
            Rögzítem a hatásokat
          </button>
          <span className="muted small">{TEXT_NOTE}</span>
        </div>
      ) : (
        <>
          <div className="btn-row">
            <span className="chip">rögzített hatások</span>
            <span className="muted small">A leírás átírása nem érinti őket.</span>
            <button onClick={release} title="A hatásokat újra a leírás szövegéből olvassa ki a motor.">
              Vissza a leírás olvasására
            </button>
          </div>
          <EffectRows fx={fx} set={set} />
        </>
      )}
    </section>
  );
}

const Num = ({
  label,
  value,
  onChange,
  min = 0,
  max = 99,
}: {
  label: string;
  value: number | undefined;
  onChange: (n: number | undefined) => void;
  min?: number;
  max?: number;
}) => (
  <label>
    {label}
    <input
      type="number"
      style={{ width: 70 }}
      min={min}
      max={max}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
    />
  </label>
);

const Check = ({ label, value, onChange }: { label: string; value: boolean; onChange: (b: boolean) => void }) => (
  <label>
    <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /> {label}
  </label>
);

function EffectRows({ fx, set }: { fx: Fx; set: (p: Partial<Fx>) => void }) {
  const rider = fx.rider;
  const steps: RiderStep[] = fx.riderSteps ?? [];
  const setStep = (i: number, p: Partial<RiderStep>) => set({ riderSteps: steps.map((s, k) => (k === i ? { ...s, ...p } : s)) });
  return (
    <div className="effect-rows">
      <div className="row">
        <Check label="Jelölés" value={!!fx.mark} onChange={(on) => set({ mark: on ? { dice: '1d6', type: 'force', weaponOnly: false } : undefined })} />
        {fx.mark && (
          <>
            <label>
              Plusz kocka
              <input style={{ width: 70 }} value={fx.mark.dice} onChange={(e) => set({ mark: { ...fx.mark!, dice: e.target.value } })} />
            </label>
            <label>
              Típus
              <input style={{ width: 90 }} value={fx.mark.type} onChange={(e) => set({ mark: { ...fx.mark!, type: e.target.value } })} />
            </label>
            <Check label="csak fegyveres találat" value={fx.mark.weaponOnly} onChange={(b) => set({ mark: { ...fx.mark!, weaponOnly: b } })} />
          </>
        )}
      </div>

      <div className="row">
        <Check
          label="Buff (erősebb találatok)"
          value={!!rider}
          onChange={(on) =>
            set({ rider: on ? { dice: '1d4', type: 'radiant', weaponOnly: true, meleeOnly: false, holder: 'self' } : undefined, riderSteps: undefined })
          }
        />
        {rider && (
          <>
            <label>
              Plusz kocka
              <input style={{ width: 70 }} value={rider.dice} onChange={(e) => set({ rider: { ...rider, dice: e.target.value } })} />
            </label>
            <label>
              Típus
              <input style={{ width: 90 }} value={rider.type} onChange={(e) => set({ rider: { ...rider, type: e.target.value } })} />
            </label>
            <label>
              Kié
              <select value={rider.holder} onChange={(e) => set({ rider: { ...rider, holder: e.target.value as 'self' | 'target' } })}>
                <option value="self">a kasztolóé</option>
                <option value="target">a célpontoké</option>
              </select>
            </label>
            <Num label="+támadás" value={rider.attackBonus} max={10} onChange={(n) => set({ rider: { ...rider, attackBonus: n || undefined } })} />
            <Num label="+sebzés" value={rider.flat} min={-20} max={20} onChange={(n) => set({ rider: { ...rider, flat: n || undefined } })} />
            <Num label="lábon belül" value={rider.within} min={5} max={120} onChange={(n) => set({ rider: { ...rider, within: n } })} />
            <Check label="csak fegyver" value={rider.weaponOnly} onChange={(b) => set({ rider: { ...rider, weaponOnly: b } })} />
            <Check label="csak közelharc" value={rider.meleeOnly} onChange={(b) => set({ rider: { ...rider, meleeOnly: b } })} />
            <Check
              label="a kasztoló következő köréig"
              value={!!rider.untilNextTurn}
              onChange={(b) => set({ rider: { ...rider, untilNextTurn: b || undefined } })}
            />
          </>
        )}
      </div>
      {rider && (
        <div className="row">
          <b>Magasabb hely</b>
          {steps.map((s, i) => (
            <span key={i} className="btn-row">
              <Num label="ettől a szinttől" value={s.from} min={1} max={9} onChange={(n) => setStep(i, { from: n ?? 1 })} />
              <Num label="+támadás lesz" value={s.attackBonus} max={10} onChange={(n) => setStep(i, { attackBonus: n })} />
              <label>
                kocka lesz
                <input style={{ width: 70 }} value={s.dice ?? ''} onChange={(e) => setStep(i, { dice: e.target.value || undefined })} />
              </label>
              <button onClick={() => set({ riderSteps: steps.filter((_, k) => k !== i) })} title="Lépcső törlése">
                ✕
              </button>
            </span>
          ))}
          <button onClick={() => set({ riderSteps: [...steps, { from: (rider ? 2 : 1) + steps.length * 2 }] })}>+ lépcső</button>
        </div>
      )}

      <div className="row">
        <Check label="Dartok (találnak, nincs dobás)" value={!!fx.darts} onChange={(on) => set({ darts: on ? { base: 3, perSlot: 1 } : undefined })} />
        {fx.darts && (
          <>
            <Num label="darab" value={fx.darts.base} min={1} max={20} onChange={(n) => set({ darts: { ...fx.darts!, base: n ?? 1 } })} />
            <Num label="+ szintenként" value={fx.darts.perSlot} max={5} onChange={(n) => set({ darts: { ...fx.darts!, perSlot: n ?? 0 } })} />
          </>
        )}
      </div>
      <div className="row">
        <Check
          label="Célpontok száma (lényenként választva)"
          value={!!fx.targets}
          onChange={(on) => set({ targets: on ? { base: 1, perSlot: 0 } : undefined })}
        />
        {fx.targets && (
          <>
            <Num label="legfeljebb" value={fx.targets.base} min={1} max={20} onChange={(n) => set({ targets: { ...fx.targets!, base: n ?? 1 } })} />
            <Num label="+ szintenként" value={fx.targets.perSlot} max={5} onChange={(n) => set({ targets: { ...fx.targets!, perSlot: n ?? 0 } })} />
          </>
        )}
      </div>
      <div className="row">
        <Check label="Bless (+1d4 a támadásra és a mentőre)" value={!!fx.bless} onChange={(on) => set({ bless: on || undefined })} />
        <Check
          label="Heroism (rémület elleni védelem, ideiglenes életerő)"
          value={!!fx.heroism}
          onChange={(on) => set({ heroism: on ? { drop: false } : undefined })}
        />
        {fx.heroism && <Check label="a megmaradt életerő elvész a végén" value={fx.heroism.drop} onChange={(b) => set({ heroism: { drop: b } })} />}
      </div>
      <div className="row">
        <Check
          label="Sújtás (fegyveres találattal megy)"
          value={!!fx.smite}
          onChange={(on) => set({ smite: on ? { waits: false, ranged: false } : undefined })}
        />
        {fx.smite && (
          <>
            <Check label="előre elmondandó (a következő találat viszi)" value={fx.smite.waits} onChange={(b) => set({ smite: { ...fx.smite!, waits: b } })} />
            <Check label="távolsági találat is" value={fx.smite.ranged} onChange={(b) => set({ smite: { ...fx.smite!, ranged: b } })} />
            <Check
              label="hátralöki"
              value={!!fx.smite.push}
              onChange={(on) => set({ smite: { ...fx.smite!, push: on ? { ft: 10, prone: false } : undefined } })}
            />
            {fx.smite.push && (
              <>
                <Num
                  label="láb"
                  value={fx.smite.push.ft}
                  min={5}
                  max={120}
                  onChange={(n) => set({ smite: { ...fx.smite!, push: { ...fx.smite!.push!, ft: n ?? 10 } } })}
                />
                <Check label="fellöki" value={fx.smite.push.prone} onChange={(b) => set({ smite: { ...fx.smite!, push: { ...fx.smite!.push!, prone: b } } })} />
              </>
            )}
          </>
        )}
      </div>
      <label>
        Megjegyzés (csak szöveg, nem automatizált; a játékosok látják)
        <input value={fx.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
      </label>
    </div>
  );
}
