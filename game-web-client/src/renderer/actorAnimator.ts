import type { DirectionCode } from '../protocol/protoMessages';
import { directionToIsoAngle } from './isoMath';

export interface ActorPoseInput {
  timeSec: number;
  phaseOffset: number;
  isMoving: boolean;
  isFlying: boolean;
  facingLeft: boolean;
  attackAgeMs: number | null;
  attackDirection?: DirectionCode;
  hitFlashRemainingMs: number;
}

export interface ActorPoseTransform {
  offsetX: number;
  offsetY: number;
  scaleXFactor: number;
  scaleYFactor: number;
  rotation: number;
}

/**
 * 物理感角色姿态驱动引擎（纯 TS，可无头单测，兼容后续 Sprite Sheet 帧状态切换）。
 *
 * <p>通过奔跑前倾 + 落地压缩拉伸（Squash & Stretch）+ 挥剑三段式（蓄力 -> 劈砍前冲 -> 收剑回弹）
 * + 受击后仰震颤 + 御剑破风倾角，消除静态贴图垂直弹跳的纸片感。</p>
 */
export function computeActorPose(input: ActorPoseInput): ActorPoseTransform {
  const {
    timeSec: t,
    phaseOffset,
    isMoving,
    isFlying,
    facingLeft,
    attackAgeMs,
    attackDirection,
    hitFlashRemainingMs,
  } = input;

  const dirSign = facingLeft ? -1 : 1;
  let offsetX = 0;
  let offsetY = 0;
  let scaleXFactor = 1;
  let scaleYFactor = 1;
  let rotation = 0;

  if (isFlying) {
    // 御剑凌空：高悬浮 + 柔和气浪起伏 + 向前破风微倾
    offsetY = -(38 + Math.sin(t * 5.2 + phaseOffset) * 5.5);
    rotation = dirSign * (isMoving ? 0.14 : 0.05);
    scaleYFactor = 1.02 + Math.sin(t * 4.5) * 0.015;
    scaleXFactor = 1 / Math.sqrt(scaleYFactor);
  } else if (isMoving) {
    // 奔跑：舒缓沉稳的武侠步态起伏 + 落地轻度压缩拉伸 + 前倾角
    const stride = t * 9.0 + phaseOffset;
    const bounce = Math.abs(Math.sin(stride));
    offsetY = -bounce * 4.2;
    scaleYFactor = 0.96 + bounce * 0.07;
    scaleXFactor = 1.03 - bounce * 0.05;
    rotation = dirSign * (0.075 + Math.sin(stride) * 0.035);
  } else {
    // 待机：柔和丹田呼吸伸缩，告别死板静止
    const breath = Math.sin(t * 2.6 + phaseOffset);
    offsetY = -breath * 1.1;
    scaleYFactor = 1 + breath * 0.022;
    scaleXFactor = 1 - breath * 0.012;
    rotation = breath * 0.012;
  }

  // 三段式挥剑动作（0~45ms 后撤蓄力，45~120ms 爆发前冲劈砍，120~210ms 惯性回弹）
  if (attackAgeMs !== null && attackAgeMs >= 0 && attackAgeMs < 210) {
    const ang = attackDirection !== undefined ? directionToIsoAngle(attackDirection) : 0;
    if (attackAgeMs < 45) {
      const p = attackAgeMs / 45;
      offsetX -= Math.cos(ang) * 5 * p;
      offsetY -= Math.sin(ang) * 3 * p;
      rotation -= dirSign * 0.14 * p;
      scaleXFactor *= 1 - 0.06 * p;
      scaleYFactor *= 1 + 0.06 * p;
    } else if (attackAgeMs < 120) {
      const p = (attackAgeMs - 45) / 75;
      const burst = Math.sin(p * Math.PI * 0.5);
      offsetX += Math.cos(ang) * 16 * burst;
      offsetY += Math.sin(ang) * 10 * burst;
      rotation += dirSign * 0.22 * burst;
      scaleXFactor *= 1 + 0.1 * burst;
      scaleYFactor *= 1 - 0.07 * burst;
    } else {
      const p = 1 - (attackAgeMs - 120) / 90;
      offsetX += Math.cos(ang) * 16 * p * 0.65;
      offsetY += Math.sin(ang) * 10 * p * 0.65;
      rotation += dirSign * 0.16 * p;
    }
  }

  // 受击后仰微颤
  if (hitFlashRemainingMs > 0) {
    const ratio = Math.min(1, hitFlashRemainingMs / 180);
    offsetX += Math.sin(t * 95) * 5.5 * ratio;
    rotation -= dirSign * 0.15 * ratio;
    scaleXFactor *= 1 + 0.08 * ratio;
    scaleYFactor *= 1 - 0.08 * ratio;
  }

  return { offsetX, offsetY, scaleXFactor, scaleYFactor, rotation };
}
