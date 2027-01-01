import { describe, expect, it } from 'vitest';
import { seeded } from '@/fun/random';
import { randomTransitions, TRANSITIONS } from '@/workshop/transitions';

const effects = TRANSITIONS.length - 1;

describe('random transitions', () => {
  it('gives every slide an effect, never the same twice in a row, all used evenly', () => {
    for (let seed = 0; seed < 200; seed += 1) {
      const kinds = randomTransitions(40, seeded(String(seed)));
      expect(kinds).toHaveLength(40);
      expect(kinds).not.toContain('none');
      kinds.slice(1).forEach((kind, index) => expect(kind).not.toBe(kinds[index]));
      expect(new Set(kinds.slice(0, effects)).size).toBe(effects);
    }
  });

  it('has nothing to give a board with no frames', () => {
    expect(randomTransitions(0)).toEqual([]);
  });
});
