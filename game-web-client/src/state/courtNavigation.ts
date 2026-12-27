import map from '../data/a01.json';
import { buildRoutes, distance, point, type StreetPoint } from './streetNavigation';

// 世界 XY 以米计，固定相机在 (+X,-Y) 方向，正交俯角 45°。此处只用于 S1 离线验证。
export const pixels = map.width / map.worldWidth;
const originY = map.height/2 + map.aimHeight*pixels/Math.SQRT2;
export function project({x,y}: StreetPoint) {
  return { x: map.width/2+(x+y)*pixels/Math.SQRT2, y: originY+(x-y)*pixels/2 };
}
export function unproject(mx: number, my: number) {
  const sum = (mx-map.width/2)/pixels/Math.SQRT2;
  const diff = (my-originY)/pixels;
  return { x:sum+diff, y:sum-diff };
}
export function allowed(p: StreetPoint) {
  const [l,t,r,b] = map.bounds;
  const screen = project(p);
  return p.x>=l && p.x<=r && p.y>=t && p.y<=b && screen.y>=map.heroHeight+8 && screen.y<map.height-24 &&
    screen.x>=24 && screen.x<=map.width-24 && clearPath(p,p);
}
// 障碍已预留脚点半径。求线段分别落在两轴范围内的参数交集，禁止穿角抄近路。
export function clearPath(a: StreetPoint, b: StreetPoint) {
  return !map.blocks.some(([left,top,right,bottom]) => {
    let enter=0, exit=1;
    for (const [v,d,lo,hi] of [[a.x,b.x-a.x,left,right],[a.y,b.y-a.y,top,bottom]]) {
      if (d===0) {
        if (v<lo || v>hi) return false;
        continue;
      }
      const t1=(lo-v)/d, t2=(hi-v)/d;
      enter=Math.max(enter,Math.min(t1,t2));
      exit=Math.min(exit,Math.max(t1,t2));
    }
    return enter<=exit;
  });
}
export const route = buildRoutes(map.junctions.map(point).filter(allowed),allowed,clearPath);
export function advance(p:StreetPoint, path:StreetPoint[], right:number, up:number, dt:number, speed=map.speed) {
  const step = speed * Math.min(dt,.05);
  if (right || up) {
    path.length=0;
    const k=step/Math.hypot(right,up)/Math.SQRT2;
    const x=p.x+(right-up)*k, y=p.y+(right+up)*k;
    return [{x,y},{x,y:p.y},{x:p.x,y}].find(q=>allowed(q)&&clearPath(p,q)) ?? p;
  }
  if (!path.length) return p;
  const q=path[0], d=distance(p,q);
  if (d<=step) return path.shift()!;
  return { x:p.x+(q.x-p.x)*step/d, y:p.y+(q.y-p.y)*step/d };
}
