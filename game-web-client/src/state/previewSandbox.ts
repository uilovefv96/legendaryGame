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

// 仅计算离线预览坐标；在线移动仍由服务端裁决。
export function stepPreviewMovement(
  player: PlayerEntity,
  dirX: number,
  dirY: number,
  dtSec: number,
  flying: boolean,
  target: Point | null
): { player: PlayerEntity; target: Point | null } {
  const speed = flying ? 6.6 : 3.4;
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
  const entries = Object.values(monsters);
  if (entries.length === 0) return monsters;
  const next: Record<string, MonsterEntity> = {};
  for (const m of entries) {
    const home = MONSTER_HOMES[m.monsterId] ?? { x: m.x, y: m.y, phase: 0 };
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
    const step = Math.min(d, 0.14);
    next[m.monsterId] = d > 0.04 ? { ...m, x: m.x + (dx / d) * step, y: m.y + (dy / d) * step } : m;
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
