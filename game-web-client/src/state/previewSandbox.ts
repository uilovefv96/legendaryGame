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

// 仅计算离线预览坐标；在线移动仍由服务端裁决。
export function stepPreviewMovement(
  player: PlayerEntity,
  dirX: number,
  dirY: number,
  dtSec: number,
  flying: boolean,
  target: Point | null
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
  const point = arrived && target
    ? clampPreviewPoint(target.x, target.y)
    : clampPreviewPoint(player.x + vx * step, player.y + vy * step);
  return { player: { ...player, ...point, facing }, target };
}

export function stepPreviewMonsters(
  monsters: Record<string, MonsterEntity>,
  player: Point | undefined,
  timeSec: number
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
    next[key] = d > 0.04 ? { ...m, x: m.x + (dx / d) * step, y: m.y + (dy / d) * step } : m;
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
