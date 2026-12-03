import { historyLine, type HistoryEntry } from '@rpg/shared';

/** What has happened to the money, XP and ability scores of a character; the newest first. */
export function History({ entries }: { entries: HistoryEntry[] | undefined }) {
  if (!entries?.length) return null;
  return (
    <details>
      <summary className="muted small">🕓 Változások naplója ({entries.length})</summary>
      <ul className="small">
        {[...entries].reverse().map((e, i) => (
          <li key={i}>{historyLine(e)}</li>
        ))}
      </ul>
    </details>
  );
}
