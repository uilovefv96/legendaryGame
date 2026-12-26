import map from '../data/linchuan.json';

export interface StreetPoint { x: number; y: number }
export const point = ([x, y]: number[]): StreetPoint => ({ x, y });
export const distance = (a: StreetPoint, b: StreetPoint) => Math.hypot(a.x - b.x, a.y - b.y);

// 按底图像素标定脚点；边界采用射线奇偶法，多个可行走区域允许相交。
export function onStreet({ x, y }: StreetPoint): boolean {
  return map.walkable.some(poly => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[j];
      if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) inside = !inside;
    }
    return inside;
  });
}

function clear(a: StreetPoint, b: StreetPoint): boolean {
  const count = Math.ceil(distance(a, b) / 2);
  for (let i = 1; i < count; i++) {
    const t = i / count;
    if (!onStreet({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })) return false;
  }
  return true;
}

// 预计算道路拐点间的可视连线。点击只临时加入起终点，沿最短可见路径绕过桥栏、河湾。
export function buildRoutes(nodes: StreetPoint[], allowed: (p: StreetPoint) => boolean,
  clear: (a: StreetPoint, b: StreetPoint) => boolean) {
  const links = nodes.map(a => nodes.map(b => clear(a, b) ? distance(a, b) : Infinity));
  return function findPath(start: StreetPoint, end: StreetPoint): StreetPoint[] {
    if (!allowed(start) || !allowed(end)) return [];
    if (clear(start, end)) return [end];
    const all = [...nodes, end];
    const cost = all.map(p => clear(start, p) ? distance(start, p) : Infinity);
    const parent = all.map(() => -1);
    const visited = new Set<number>();
    while (visited.size < all.length) {
      let at = -1;
      for (let i = 0; i < all.length; i++) {
        if (!visited.has(i) && cost[i] < (at < 0 ? Infinity : cost[at])) at = i;
      }
      if (at < 0) break;
      if (at === nodes.length) {
        const path: StreetPoint[] = [];
        for (; at >= 0; at = parent[at]) path.unshift(all[at]);
        return path;
      }
      visited.add(at);
      all.forEach((p, i) => {
        const edge = links[at][i] ?? (clear(all[at], p) ? distance(all[at], p) : Infinity);
        if (cost[at] + edge < cost[i]) {
          cost[i] = cost[at] + edge;
          parent[i] = at;
        }
      });
    }
    return [];
  };
}

export const streetPath = buildRoutes(map.junctions.map(point), onStreet, clear);

export function walkStreet(pos: StreetPoint, path: StreetPoint[], dx: number, dy: number, dt: number) {
  const step = map.speed * Math.min(dt, 0.05);
  const len = Math.hypot(dx, dy);
  if (len) {
    path.length = 0;
    const x = pos.x + dx * step / len, y = pos.y - dy * step / len;
    return [{ x, y }, { x, y: pos.y }, { x: pos.x, y }].find(onStreet) ?? pos;
  }
  const next = path[0];
  if (!next) return pos;
  const d = distance(pos, next);
  if (d <= step) return path.shift()!;
  return { x: pos.x + (next.x - pos.x) * step / d, y: pos.y + (next.y - pos.y) * step / d };
}
