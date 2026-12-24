import { TOWN_MAP_CONFIG, type TownMapConfig } from '../data/gameData';
import { Direction, type DirectionCode } from '../protocol/protoMessages';

const CARDINAL_DIRS: Array<{ dx: number; dy: number; dir: DirectionCode }> = [
  { dx: 1, dy: 0, dir: Direction.RIGHT },
  { dx: -1, dy: 0, dir: Direction.LEFT },
  { dx: 0, dy: 1, dir: Direction.UP },
  { dx: 0, dy: -1, dir: Direction.DOWN },
];

/**
 * 判断逻辑网格坐标在客户端表现层是否可走（用于点击自动寻路参考；
 * 最终越界与碰撞裁决仍严格由 Java 服务端完成）。
 */
export function isTownWalkable(
  x: number,
  y: number,
  map: TownMapConfig = TOWN_MAP_CONFIG
): boolean {
  const { minX, maxX, minY, maxY } = map.bounds;
  if (x < minX || y < minY || x > maxX || y > maxY) {
    return false;
  }
  for (const rect of map.blockedRects) {
    if (x >= rect.minX && x <= rect.maxX && y >= rect.minY && y <= rect.maxY) {
      return false;
    }
  }
  return true;
}

/**
 * 使用广度优先搜索（BFS）计算起点到目标格子的最短四向步进序列。
 * 目标在阻挡区或与起点相同时返回空数组。
 */
export function findPathDirections(
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
  map: TownMapConfig = TOWN_MAP_CONFIG
): DirectionCode[] {
  if (startX === goalX && startY === goalY) {
    return [];
  }
  const { minX, maxX, minY, maxY } = map.bounds;
  const clampedX = Math.max(minX, Math.min(maxX, goalX));
  const clampedY = Math.max(minY, Math.min(maxY, goalY));
  if (!isTownWalkable(clampedX, clampedY, map)) {
    return [];
  }

  const key = (x: number, y: number) => `${x},${y}`;
  const queue: Array<{ x: number; y: number }> = [{ x: startX, y: startY }];
  const visited = new Set<string>([key(startX, startY)]);
  const parent = new Map<string, { px: number; py: number; dir: DirectionCode }>();

  let found = false;
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.x === clampedX && cur.y === clampedY) {
      found = true;
      break;
    }
    for (const d of CARDINAL_DIRS) {
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      const k = key(nx, ny);
      if (visited.has(k) || !isTownWalkable(nx, ny, map)) {
        continue;
      }
      visited.add(k);
      parent.set(k, { px: cur.x, py: cur.y, dir: d.dir });
      queue.push({ x: nx, y: ny });
    }
  }

  if (!found) {
    return [];
  }

  const steps: DirectionCode[] = [];
  let cx = clampedX;
  let cy = clampedY;
  while (cx !== startX || cy !== startY) {
    const p = parent.get(key(cx, cy));
    if (!p) break;
    steps.push(p.dir);
    cx = p.px;
    cy = p.py;
  }
  steps.reverse();
  return steps;
}
