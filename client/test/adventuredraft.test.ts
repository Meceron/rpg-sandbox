import { emptyAdventure, emptyScene, type Adventure } from '@rpg/shared';
import { describe, expect, test } from 'vitest';
import { followServer, toSave } from '../src/adventureDraft';

const base = (): Adventure => ({
  ...emptyAdventure(),
  title: 'Kaland',
  scenes: [
    { ...emptyScene('a'), title: 'Első', hints: [{ id: 'h', text: 'nyom', revealed: false }] },
    { ...emptyScene('b'), title: 'Második' },
  ],
});

describe('the adventure window follows the server', () => {
  test('a text in the making stays, with the space the server trimmed off', () => {
    const was = base();
    const draft = structuredClone(was);
    draft.scenes[0].story = 'Egy szó ';
    const saved = structuredClone(was);
    saved.scenes[0].story = 'Egy szó';
    const next = followServer(draft, saved, was);
    expect(next.scenes[0].story).toBe('Egy szó ');
    expect(followServer(next, structuredClone(saved), saved).scenes[0].story).toBe('Egy szó ');
  });

  test('what happens elsewhere comes in beside it', () => {
    const was = base();
    const draft = structuredClone(was);
    draft.scenes[0].hints[0].text = 'jobb nyom';
    const server = structuredClone(was);
    server.backstory = 'Beolvasott előtörténet';
    server.scenes[0].hints[0].revealed = true;
    server.scenes[0].title = 'Átnevezve az asztalon';
    server.scenes.push({ ...emptyScene('c'), title: 'Új' });
    server.currentSceneId = 'c';
    const next = followServer(draft, server, was);
    expect(next.scenes[0]).toMatchObject({ title: 'Átnevezve az asztalon', hints: [{ text: 'jobb nyom', revealed: true }] });
    expect(next.scenes.map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(next).toMatchObject({ currentSceneId: 'c', backstory: 'Beolvasott előtörténet' });
  });

  test('a scene deleted there goes, one deleted here does not come back, one made here stays', () => {
    const was = base();
    const draft = structuredClone(was);
    draft.scenes = [draft.scenes[1], emptyScene('mine')];
    const server = structuredClone(was);
    server.scenes = server.scenes.filter((s) => s.id !== 'b');
    expect(followServer(draft, server, was).scenes.map((s) => s.id)).toEqual(['mine']);
  });

  test('the map of a scene is the server’s: it comes in, and it is not sent back', () => {
    const was = base();
    const server = structuredClone(was);
    server.scenes[0].battle = { mapId: 'm', cols: 5, rows: 5 } as never;
    const next = followServer(structuredClone(was), server, was);
    expect(next.scenes[0].battle?.mapId).toBe('m');
    expect('battle' in toSave(next).scenes[0]).toBe(false);
    expect(followServer(next, was, server).scenes[0].battle).toBeUndefined();
  });
});
