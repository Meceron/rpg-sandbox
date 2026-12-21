import { describe, expect, it } from 'vitest';
import type { Derived } from '@rpg/shared';
import { rollEdge } from '../src/rules/dnd5e/diceChecks';

const hero = (extra: Partial<Derived> = {}) => ({ defense: { resist: [], immune: [], saveAdv: [] }, ...extra }) as unknown as Derived;
const tok = (exhaustion?: { level: number; rule: '2014' | '2024' }, conditions: string[] = []) => ({ exhaustion, conditions });

describe('rollEdge: the advantage and disadvantage of a roll of the dice tray', () => {
  it('2014 exhaustion: checks from level 1, saves and attacks from level 3; 2024: none (it is a minus)', () => {
    expect(rollEdge(hero(), tok({ level: 1, rule: '2014' }), 'check', 'wis')).toEqual({ mode: 'dis', why: 'kimerültség' });
    expect(rollEdge(hero(), tok({ level: 1, rule: '2014' }), 'save', 'wis')).toBeUndefined();
    expect(rollEdge(hero(), tok({ level: 3, rule: '2014' }), 'attack', 'str')?.mode).toBe('dis');
    expect(rollEdge(hero(), tok({ level: 3, rule: '2024' }), 'check', 'wis')).toBeUndefined();
  });
  it('armor without training: Strength and Dexterity rolls; a save the features always favour cancels it out', () => {
    expect(rollEdge(hero({ untrainedArmor: 'Plate' }), tok(), 'check', 'dex')).toEqual({ mode: 'dis', why: 'páncél jártasság nélkül' });
    expect(rollEdge(hero({ untrainedArmor: 'Plate' }), tok(), 'check', 'int')).toBeUndefined();
    const danger = hero({
      untrainedArmor: 'Plate',
      defense: { resist: [], immune: [], saveAdv: [{ source: 'Danger Sense', abilities: ['dex'], senses: true }] },
    });
    expect(rollEdge(danger, tok(), 'save', 'dex')).toBeUndefined();
    const gnome = hero({ defense: { resist: [], immune: [], saveAdv: [{ source: 'Gnomish Cunning', abilities: ['int', 'wis', 'cha'] }] } });
    expect(rollEdge(gnome, tok(), 'save', 'wis')).toEqual({ mode: 'adv', why: 'Gnomish Cunning' });
    expect(rollEdge(gnome, tok(), 'check', 'wis')).toBeUndefined();
  });
});
