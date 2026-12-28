export interface StreetPoint { x: number; y: number }
export const point = ([x, y]: number[]): StreetPoint => ({ x, y });
export const distance = (a: StreetPoint, b: StreetPoint) => Math.hypot(a.x - b.x, a.y - b.y);

// 预计算道路拐点间的可视连线。点击只临时加入起终点，沿最短可见路径绕过障碍物。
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
