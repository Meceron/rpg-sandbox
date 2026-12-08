import { describe, expect, it } from 'vitest';
import type { Catalog, Character } from '@rpg/shared';
import { skillSource } from '../src/rules/dnd5e/CharacterSheet';

const catalog = {
  backgrounds: [{ id: 'sage', name: 'Sage', source: 'XPHB', abilities: [], skills: ['arcana', 'history'], text: '' }],
  feats: [{ id: 'skilled', name: 'Skilled', source: 'XPHB', category: 'origin', text: '' }],
} as unknown as Catalog;
const hero = { backgroundId: 'sage', featChoices: { skilled: { skills: ['stealth', 'tool:Thieves’ Tools'] } }, skillProf: [] } as unknown as Character;

describe('skillSource', () => {
  it('names where an unticked skill comes from: the background (fixed) or the feat (changed at the feat)', () => {
    expect(skillSource(hero, catalog, 'arcana')).toEqual({ name: 'Sage', feat: false });
    expect(skillSource(hero, catalog, 'stealth')).toEqual({ name: 'Skilled', feat: true });
    expect(skillSource(hero, catalog, 'athletics')).toBeUndefined();
  });
});
