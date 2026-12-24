import { describe, expect, it } from 'vitest';
import { Direction } from '../protocol/protoMessages';
import { createIsoProjection, directionToIsoAngle, gridToMap, mapToGrid } from '../renderer/isoMath';

describe('isoMath', () => {
  it('converts between grid coordinates and isometric map coordinates inversely', () => {
    const proj = createIsoProjection(1920, 1080);
    for (const [gx, gy] of [
      [0, 0],
      [3, 1],
      [8, 8],
      [1, 6],
    ]) {
      const { mx, my } = gridToMap(gx, gy, proj);
      expect(mapToGrid(mx, my, proj)).toEqual({ gx, gy });
    }
  });

  it('maps opposite directions to opposite iso angles', () => {
    const right = directionToIsoAngle(Direction.RIGHT);
    const left = directionToIsoAngle(Direction.LEFT);
    expect(Math.abs(Math.abs(right - left) - Math.PI)).toBeLessThan(1e-6);
  });
});
