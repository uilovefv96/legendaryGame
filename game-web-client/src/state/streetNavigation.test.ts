import { expect, it } from 'vitest';
import map from '../data/linchuan.json';
import { onStreet, point, streetPath, walkStreet } from './streetNavigation';

it('市集到郊外各地标双向可达，途经门洞和桥面，全程不涉水', () => {
  for (const a of map.destinations) for (const b of map.destinations) {
    let pos = point(a);
    const path = streetPath(pos, point(b));
    for (let i = 0; i < 500 && path.length; i++) {
      pos = walkStreet(pos, path, 0, 0, 0.05);
      if (!onStreet(pos)) throw new Error(`走出道路 ${JSON.stringify(pos)}`);
    }
    expect(pos).toEqual(point(b));
  }
  expect(streetPath(point(map.destinations[0]), { x: 1360, y: 610 })).toEqual([]);
});
