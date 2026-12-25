import { getZoneConfig, type ZoneConfig } from '../data/gameData';
import { Direction } from '../protocol/protoMessages';
import type { MonsterEntity, PlayerEntity } from './gameTypes';

interface Point {
  x: number;
  y: number;
}

const MONSTER_HOMES: Record<string, Point & { phase: number }> = {
  'monster-001': { x: 2, y: 0, phase: 0.4 },
  'monster-002': { x: 5, y: 1, phase: 1.9 },
  'monster-003': { x: 1, y: 5, phase: 3.5 },
};

export function clampPreviewPoint(x: number, y: number): Point {
  return { x: Math.max(-4.6, Math.min(9.2, x)), y: Math.max(-3.6, Math.min(8.6, y)) };
}

export const PREVIEW_WALK_SPEED = 1.75;
export const PREVIEW_FLIGHT_SPEED = 3.1;

export interface BlockedZoneRect {
  label: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * 青瓦雪桥镇河道禁行区（按 isoMath.ts 等距投影精确反算自 world-wuxia-dark.jpg）：
 * - 石桥沿 x 轴横跨河面（y ∈ [-0.85, 0.85] 为石桥桥面通道）
 * - 河流沿 y 轴贯穿全图（x ∈ [-2.1, 1.55]），石桥左上 (y > 0.85) 与石桥右下 (y < -0.85) 全为水面
 * 平时步行不可涉水，仅开启「4 御剑穿云」时可凌空飞跃河面。
 */
const SNOW_TOWN_BLOCKED_ZONES: BlockedZoneRect[] = [
  { label: '石桥左上整段溪河', minX: -2.15, maxX: 1.45, minY: 0.85, maxY: 8.6 },
  { label: '石桥右下整段深水溪河', minX: -1.45, maxX: 2.35, minY: -3.6, maxY: -0.85 },
  { label: '桥北溪水延伸湾', minX: 1.45, maxX: 3.2, minY: 1.85, maxY: 3.15 },
];

export function isPreviewWalkable(x: number, y: number, zoneId = 'snow-town'): boolean {
  if (x < -4.6 || x > 9.2 || y < -3.6 || y > 8.6) return false;
  if (zoneId !== 'snow-town') return true;
  for (const r of SNOW_TOWN_BLOCKED_ZONES) {
    if (x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY) {
      return false;
    }
  }
  return true;
}

// 仅计算离线预览坐标；在线移动仍由服务端裁决。
export function stepPreviewMovement(
  player: PlayerEntity,
  dirX: number,
  dirY: number,
  dtSec: number,
  flying: boolean,
  target: Point | null,
  zoneId = 'snow-town'
): { player: PlayerEntity; target: Point | null } {
  const speed = flying ? PREVIEW_FLIGHT_SPEED : PREVIEW_WALK_SPEED;
  const step = speed * dtSec;
  let vx = dirX;
  let vy = dirY;
  let arrived = false;
  if (vx !== 0 || vy !== 0) {
    target = null;
    const len = Math.hypot(vx, vy);
    vx /= len;
    vy /= len;
  } else if (target) {
    const dx = target.x - player.x;
    const dy = target.y - player.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.08) return { player, target: null };
    vx = dx / dist;
    vy = dy / dist;
    // 步长最多等于剩余距离，避免低帧率下跨过点击目标后反复折返。
    arrived = step >= dist;
  } else {
    return { player, target: null };
  }

  const facing = Math.abs(vx) >= Math.abs(vy)
    ? (vx >= 0 ? Direction.RIGHT : Direction.LEFT)
    : (vy >= 0 ? Direction.UP : Direction.DOWN);
  const desired = arrived && target
    ? clampPreviewPoint(target.x, target.y)
    : clampPreviewPoint(player.x + vx * step, player.y + vy * step);

  if (flying || isPreviewWalkable(desired.x, desired.y, zoneId)) {
    return { player: { ...player, ...desired, facing }, target };
  }

  // 碰撞轴向滑动：撞到河岸时顺着可行走方向滑行，不卡死也不踩水
  const slideX = clampPreviewPoint(desired.x, player.y);
  if (Math.abs(slideX.x - player.x) > 0.002 && isPreviewWalkable(slideX.x, slideX.y, zoneId)) {
    return { player: { ...player, ...slideX, facing }, target: arrived ? null : target };
  }
  const slideY = clampPreviewPoint(player.x, desired.y);
  if (Math.abs(slideY.y - player.y) > 0.002 && isPreviewWalkable(slideY.x, slideY.y, zoneId)) {
    return { player: { ...player, ...slideY, facing }, target: arrived ? null : target };
  }

  return { player: { ...player, facing }, target: null };
}

export function stepPreviewMonsters(
  monsters: Record<string, MonsterEntity>,
  player: Point | undefined,
  timeSec: number,
  zoneId = 'snow-town'
): Record<string, MonsterEntity> {
  const entries = Object.entries(monsters);
  if (entries.length === 0) return monsters;
  const next: Record<string, MonsterEntity> = {};
  for (const [key, m] of entries) {
    const home = MONSTER_HOMES[m.monsterId] ?? { x: m.x, y: m.y, phase: m.x * 1.1 + m.y * 0.7 };
    let tx = home.x + Math.cos(timeSec * 0.55 + home.phase) * 0.9;
    let ty = home.y + Math.sin(timeSec * 0.45 + home.phase) * 0.7;
    if (player) {
      const distToHero = Math.hypot(player.x - m.x, player.y - m.y);
      if (distToHero < 2.6 && distToHero > 0.75) {
        tx = player.x;
        ty = player.y;
      }
    }
    const dx = tx - m.x;
    const dy = ty - m.y;
    const d = Math.hypot(dx, dy);
    const step = Math.min(d, 0.075);
    if (d > 0.04) {
      const nx = m.x + (dx / d) * step;
      const ny = m.y + (dy / d) * step;
      next[key] = isPreviewWalkable(nx, ny, zoneId) ? { ...m, x: nx, y: ny } : m;
    } else {
      next[key] = m;
    }
  }
  return next;
}

// 方形范围内按曼哈顿距离选最近目标；平局沿用场上怪物顺序。
export function findAttackTarget(
  player: Point,
  monsters: Record<string, MonsterEntity>,
  rangeTiles: number
): MonsterEntity | undefined {
  const distance = (m: MonsterEntity) => Math.abs(m.x - player.x) + Math.abs(m.y - player.y);
  return Object.values(monsters)
    .filter((m) => Math.max(Math.abs(m.x - player.x), Math.abs(m.y - player.y)) <= rangeTiles)
    .sort((a, b) => distance(a) - distance(b))[0];
}

export function resolvePreviewAttack(
  player: Point,
  monsters: Record<string, MonsterEntity>,
  rangeTiles: number,
  damage: number
) {
  const target = findAttackTarget(player, monsters, rangeTiles);
  if (!target) return null;
  const nextHealth = Math.max(0, target.health - damage);
  return { target, nextHealth, heavy: damage >= 15, killed: nextHealth === 0 };
}

/** 按区域配置生成离线预览怪物表（保留唯一 key，支持同模板多只怪物）。 */
export function createZoneMonsters(zoneId: string): {
  zone: ZoneConfig;
  monsters: Record<string, MonsterEntity>;
} {
  const zone = getZoneConfig(zoneId);
  const monsters: Record<string, MonsterEntity> = {};
  zone.monsters.forEach((spawn, idx) => {
    const key = idx === 0 && spawn.monsterId === 'boss-xuanshuang'
      ? 'boss-xuanshuang'
      : monsters[spawn.monsterId]
        ? `${spawn.monsterId}#${idx + 1}`
        : spawn.monsterId;
    monsters[key] = {
      monsterId: spawn.monsterId,
      x: spawn.x,
      y: spawn.y,
      health: spawn.health,
      maxHealth: spawn.health,
    };
  });
  return { zone, monsters };
}

/** 查找距离玩家进入反击半径（默认 1.15 格）内的最近存活怪物。 */
export function findRetaliatingMonster(
  player: Point | undefined,
  monsters: Record<string, MonsterEntity>,
  radius = 1.15
): MonsterEntity | null {
  if (!player) return null;
  let best: MonsterEntity | null = null;
  let bestDist = Infinity;
  for (const m of Object.values(monsters)) {
    const d = Math.hypot(m.x - player.x, m.y - player.y);
    if (d <= radius && d < bestDist) {
      bestDist = d;
      best = m;
    }
  }
  return best;
}

/** 为玄霜剑魔生成地面红圈预警 AoE（玩家需在蓄力结束前走位/踏雪/御剑闪避）。 */
export function createBossTelegraph(
  id: number,
  boss: MonsterEntity,
  target: Point,
  now: number,
  variant: 'slash' | 'nova' = 'slash'
) {
  const isNova = variant === 'nova';
  return {
    id,
    casterId: boss.monsterId,
    x: isNova ? boss.x : target.x,
    y: isNova ? boss.y : target.y,
    radiusTiles: isNova ? 2.05 : 1.65,
    startedAt: now,
    durationMs: isNova ? 1750 : 1550,
    damage: isNova ? 42 : 34,
    label: isNova ? '九渊剑狱' : '玄霜裂空斩',
    resolved: false,
  };
}

/** 判断坐标是否处于红圈预警半径内。 */
export function isPointInTelegraph(
  point: Point,
  telegraph: { x: number; y: number; radiusTiles: number }
): boolean {
  return Math.hypot(point.x - telegraph.x, point.y - telegraph.y) <= telegraph.radiusTiles;
}
