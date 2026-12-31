// Small parts of the rules editor: a list whose rows can be moved and deleted, texts that are taken over when the box is left, dice.
import { useEffect, useState, type ReactNode } from 'react';
import { readDice } from '@rpg/shared';

/** What can be done with a list of the description. */
export function listOps<T>(list: T[], set: (list: T[]) => void) {
  return {
    patch: (i: number, p: Partial<T>) => set(list.map((x, k) => (k === i ? { ...x, ...p } : x))),
    remove: (i: number) => set(list.filter((_, k) => k !== i)),
    add: (x: T) => set([...list, x]),
    swap: (i: number, k: number) => {
      const next = [...list];
      [next[i], next[k]] = [next[k], next[i]];
      set(next);
    },
  };
}

/** Up, down, delete. `up` / `down` missing: it is the first or the last. */
export function RowTools({ name, up, down, remove, why }: { name: string; up?: () => void; down?: () => void; remove?: () => void; why?: string }) {
  return (
    <span className="row-tools">
      <button type="button" className="btn-mini" aria-label={`${name}: feljebb`} title="Feljebb" disabled={!up} onClick={up}>
        ↑
      </button>
      <button type="button" className="btn-mini" aria-label={`${name}: lejjebb`} title="Lejjebb" disabled={!down} onClick={down}>
        ↓
      </button>
      <button type="button" className="btn-mini danger" aria-label={`${name}: törlés`} title={why ?? 'Törlés'} disabled={!remove} onClick={remove}>
        ✕
      </button>
    </span>
  );
}

export function Text({
  label,
  value,
  onChange,
  max = 60,
  hidden = false,
  width,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  max?: number;
  /** The label is only for the screen readers (the head of the table says it). */
  hidden?: boolean;
  width?: number;
}) {
  const box = (
    <input
      className={value.trim() ? '' : 'wrong'}
      aria-label={hidden ? label : undefined}
      value={value}
      maxLength={max}
      style={width ? { width } : undefined}
      onChange={(e) => onChange(e.target.value)}
    />
  );
  return hidden ? (
    box
  ) : (
    <label>
      {label}
      {box}
    </label>
  );
}

/** A text that counts only when the box is left: a half typed group name would join two groups. */
export function LateText({ label, value, onCommit, max = 60 }: { label: string; value: string; onCommit: (v: string) => void; max?: number }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      aria-label={label}
      value={text}
      maxLength={max}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => (text.trim() && text.trim() !== value ? onCommit(text.trim()) : setText(value))}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

export function Dice({ label, value, onChange, hidden = false }: { label: string; value: string; onChange: (v: string) => void; hidden?: boolean }) {
  const box = (
    <input
      className={readDice(value) ? '' : 'wrong'}
      aria-label={hidden ? label : undefined}
      style={{ width: 90 }}
      value={value}
      maxLength={12}
      placeholder="1d20"
      title="Kocka: darab, d, oldalszám (4, 6, 8, 10, 12, 20, 100), és ha kell, +szám. Például 2d6+1"
      onChange={(e) => onChange(e.target.value)}
    />
  );
  return hidden ? (
    box
  ) : (
    <label>
      {label}
      {box}
    </label>
  );
}

/** A part of a page with a title and a sentence on what it is for. */
export function Part({ title, about, children }: { title: string; about?: ReactNode; children: ReactNode }) {
  return (
    <section className="sysed-part" aria-label={title}>
      <h3>{title}</h3>
      {about && <p className="muted small">{about}</p>}
      {children}
    </section>
  );
}
