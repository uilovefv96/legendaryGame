import { expect, it } from 'vitest';
import map from '../data/a01.json';
import { point } from './streetNavigation';
import { advance, allowed, clearPath, project, route, unproject } from './courtNavigation';

it('所有地标双向可达，经过门洞，路径不穿石狮或墙体', () => {
  for (const a of map.landmarks) for (const b of map.landmarks) {
    let pos = point(a.at);
    const dest = point(b.at);
    const path = route(pos,dest);
    for (let i=0; path.length && i<400; i++) {
      const next=advance(pos,path,0,0,.05);
      if (!allowed(next) || !clearPath(pos,next)) throw Error(`${a.name} → ${b.name} 越界`);
      pos=next;
    }
    expect(pos,`${a.name} → ${b.name}`).toEqual(dest);
  }
  expect(clearPath({x:-1.35,y:3},{x:-1.35,y:5})).toBe(false);
  expect(route({x:0,y:0},{x:0,y:7})).toEqual([]);
  expect(clearPath({x:2.35,y:5},{x:2.35,y:12})).toBe(true);
});
it('正交相机门口标定和点地反投影一致，手动输入打断寻路',()=>{
  const p={x:2.35,y:6.15};
  const pixel=project(p);
  expect(pixel.x).toBeCloseTo(1066.2,0);
  expect(pixel.y).toBeCloseTo(283.14,0);
  const result=unproject(pixel.x,pixel.y);
  expect(result.x).toBeCloseTo(p.x);
  expect(result.y).toBeCloseTo(p.y);
  const path=[p];
  advance({x:0,y:0},path,1,0,.03);
  expect(path).toHaveLength(0);
});
