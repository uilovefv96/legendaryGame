import { describe, expect, it } from 'vitest';
import { Direction } from '../protocol/protoMessages';
import { findPathDirections, isTownWalkable } from '../state/pathfinding';

describe('pathfinding', () => {
  it('respects town bounds and blocked creek area', () => {
    expect(isTownWalkable(0, 0)).toBe(true);
    expect(isTownWalkable(1, 2)).toBe(true);
    expect(isTownWalkable(3, 2)).toBe(false);
    expect(isTownWalkable(-1, 0)).toBe(false);
    expect(isTownWalkable(9, 0)).toBe(false);
  });

  it('returns empty path when goal equals start or lies inside blocked water', () => {
    expect(findPathDirections(1, 1, 1, 1)).toEqual([]);
    expect(findPathDirections(1, 1, 3, 2)).toEqual([]);
  });

  it('finds shortest walkable path detouring around blocked creek', () => {
    const steps = findPathDirections(1, 2, 5, 2);
    expect(steps.length).toBeGreaterThan(4);

    let x = 1;
    let y = 2;
    for (const dir of steps) {
      if (dir === Direction.RIGHT) x += 1;
      else if (dir === Direction.LEFT) x -= 1;
      else if (dir === Direction.UP) y += 1;
      else if (dir === Direction.DOWN) y -= 1;
      expect(isTownWalkable(x, y)).toBe(true);
    }
    expect({ x, y }).toEqual({ x: 5, y: 2 });
  });
});
