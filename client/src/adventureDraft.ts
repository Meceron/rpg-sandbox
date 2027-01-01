// The adventure as the DM is writing it. The window keeps its own copy while it is open: what the server sends back never overwrites a
// text in the making (it also trims what it stores), only what happens elsewhere is taken over from it.
import type { Adventure } from '@rpg/shared';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The draft with the changes that did not come from this window: something was given out or told, a scene was built, added or deleted. */
export function followServer(draft: Adventure, server: Adventure, before: Adventure): Adventure {
  const now = new Map(server.scenes.map((s) => [s.id, s]));
  const old = new Set(before.scenes.map((s) => s.id));
  const mine = new Set(draft.scenes.map((s) => s.id));
  const scenes = draft.scenes
    .filter((s) => now.has(s.id) || !old.has(s.id)) // (one the server has not heard of yet stays)
    .map((s) => {
      const { battle, ...rest } = s;
      const there = now.get(s.id);
      if (!there) return s;
      const was = before.scenes.find((x) => x.id === s.id);
      // the scene can change while it is built or a file is read in: what this window did not touch follows
      const pick = <K extends 'title' | 'story' | 'readAloud' | 'atlasMapId' | 'encounters' | 'hints' | 'loot'>(k: K) =>
        was && same(s[k], was[k]) ? there[k] : s[k];
      return {
        ...rest,
        title: pick('title'),
        story: pick('story'),
        readAloud: pick('readAloud'),
        atlasMapId: pick('atlasMapId'),
        encounters: pick('encounters'),
        ...(there.battle ? { battle: there.battle } : {}),
        hints: pick('hints').map((h) => (!h.revealed && there.hints.some((x) => x.id === h.id && x.revealed) ? { ...h, revealed: true } : h)),
        loot: pick('loot').map((l) => ({ ...l, awardedTo: l.awardedTo ?? there.loot.find((x) => x.id === l.id)?.awardedTo ?? null })),
      };
    });
  scenes.push(...server.scenes.filter((s) => !mine.has(s.id) && !old.has(s.id)));
  const kept = <K extends 'title' | 'backstory' | 'currentSceneId'>(k: K) => (draft[k] === before[k] ? server[k] : draft[k]);
  return { ...draft, title: kept('title'), backstory: kept('backstory'), currentSceneId: kept('currentSceneId'), scenes };
}

/** What is sent to be saved: the scenes' maps stay out, they are the server's (and big), and so do the passages (they have messages of their own). */
export const toSave = ({ passages: _, ...draft }: Adventure): Adventure => ({ ...draft, scenes: draft.scenes.map(({ battle: _, ...s }) => s) });
