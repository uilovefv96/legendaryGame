import type { Texture } from 'pixi.js';

export type ActorAnimState = 'idle' | 'run' | 'attack';

export type ActorSpriteSheet = Record<ActorAnimState, Texture[]>;

export interface AnimStateInput {
  isMoving: boolean;
  isFlying: boolean;
  attackAgeMs: number | null;
}

/**
 * 角色多帧序列帧状态机（纯 TS，可无头单测）。
 * 优先级：挥剑攻击（0~210ms） > 奔跑/御剑 > 待机呼吸。
 */
export function resolveActorAnimState(input: AnimStateInput): ActorAnimState {
  if (input.attackAgeMs !== null && input.attackAgeMs >= 0 && input.attackAgeMs < 210) {
    return 'attack';
  }
  if (input.isMoving || input.isFlying) {
    return 'run';
  }
  return 'idle';
}

/**
 * 计算当前状态对应的序列帧索引（支持任意帧数）。
 * - attack：按 0~210ms 攻击生命周期精确映射到 4 个关键帧（蓄力 -> 劈斩 -> 残影 -> 收势）
 * - run：8 FPS 流畅循环
 * - idle：3.2 FPS 柔和呼吸循环
 */
export function pickAnimFrameIndex(
  state: ActorAnimState,
  timeSec: number,
  attackAgeMs: number | null,
  frameCount: number
): number {
  if (frameCount <= 1) return 0;
  if (state === 'attack') {
    const progress = Math.max(0, Math.min(0.999, (attackAgeMs ?? 0) / 210));
    return Math.min(frameCount - 1, Math.floor(progress * frameCount));
  }
  const fps = state === 'run' ? 8.2 : 3.2;
  return Math.floor(Math.max(0, timeSec) * fps) % frameCount;
}
